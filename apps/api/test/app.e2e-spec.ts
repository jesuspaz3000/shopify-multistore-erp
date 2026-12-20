import { StandardSchemaValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, type TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { eq } from 'drizzle-orm';
import { AppModule } from './../src/app.module.js';
import { auditLogs } from './../src/modules/audit/audit.schema.js';
import { shops } from './../src/modules/shops/shops.schema.js';
import { ShopifyConnectionService } from './../src/modules/shopify/index.js';
import { ShopifyPollService } from './../src/modules/shopify/poll/shopify-poll.service.js';
import { ShopifyCollectionPushService } from '../src/modules/shopify/collections/shopify-collection-push.service.js';
import { ShopifyCustomerPushService } from '../src/modules/shopify/customers/shopify-customer-push.service.js';
import { ShopifyCompanyPushService } from '../src/modules/shopify/companies/shopify-company-push.service.js';
import { ShopifySegmentPushService } from '../src/modules/shopify/segments/shopify-segment-push.service.js';
import { ShopifyProductPushService } from './../src/modules/shopify/product-push/shopify-product-push.service.js';
import { ShopifyStockPushService } from './../src/modules/shopify/stock-push/shopify-stock-push.service.js';
import { shopifyStockPushes } from './../src/modules/sync/infrastructure/persistence/sync.schema.js';
import { parseTaxonomy } from './../src/modules/catalog/taxonomy/taxonomy-parser.js';
import { TaxonomyRepository } from './../src/modules/catalog/taxonomy/taxonomy.repository.js';
import { tenants, tenantUsers, users } from './../src/modules/identity/identity.schema.js';
import { DB, type Database } from './../src/shared/database/database.module.js';
import { AUTH_LIMITS } from './../src/shared/http/rate-limit.js';

// Requiere PostgreSQL en marcha (npm run db:up) con las migraciones aplicadas.

// Cada registro simula una IP distinta (como detrás de un proxy): el límite de registro
// por IP (5/hora) no debe frenar a la suite. El límite en sí se prueba en el test de login.
let ipCounter = 0;
const nextIp = () => `198.51.100.${(++ipCounter % 250) + 1}`;

describe('API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    (app as unknown as NestExpressApplication).set('trust proxy', true);
    app.use(cookieParser());
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    // Rama de snowboard de la taxonomía real de Shopify (una base nueva puede no tener cargada la
    // taxonomía). Solo se insertan las que faltan: no se pisa una taxonomía completa ya cargada.
    const { entries } = parseTaxonomy(
      [
        '# Shopify Product Taxonomy - Categories: 2026-11',
        'gid://shopify/TaxonomyCategory/sg : Equipamiento deportivo',
        'gid://shopify/TaxonomyCategory/sg-4 : Equipamiento deportivo > Actividades al aire libre',
        'gid://shopify/TaxonomyCategory/sg-4-17 : Equipamiento deportivo > Actividades al aire libre > Actividades y deportes de invierno',
        'gid://shopify/TaxonomyCategory/sg-4-17-2 : Equipamiento deportivo > Actividades al aire libre > Actividades y deportes de invierno > Esquí y snowboard',
        'gid://shopify/TaxonomyCategory/sg-4-17-2-17 : Equipamiento deportivo > Actividades al aire libre > Actividades y deportes de invierno > Esquí y snowboard > Tablas de snowboard',
      ].join('\n'),
    );
    const taxonomy = app.get(TaxonomyRepository);
    const existing = await taxonomy.findByIds(entries.map((e) => e.id));
    if (existing.size < entries.length) await taxonomy.upsertAll(entries.filter((e) => !existing.has(e.id)), '2026-11');
  });

  const createdEmails: string[] = [];

  afterAll(async () => {
    // Limpia lo creado por los tests (tenant y usuario; el resto cae en cascada).
    const db = app.get<Database>(DB);
    for (const email of createdEmails) {
      const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (!user) continue;
      const owned = await db
        .select({ tenantId: tenantUsers.tenantId })
        .from(tenantUsers)
        .where(eq(tenantUsers.userId, user.id));
      await db.delete(auditLogs).where(eq(auditLogs.userId, user.id));
      for (const { tenantId } of owned) await db.delete(tenants).where(eq(tenants.id, tenantId));
      await db.delete(users).where(eq(users.id, user.id));
    }
    await app.close();
  });

  it('GET /health responde sin sesión', () => {
    return request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('GET /ready confirma la base de datos', () => {
    return request(app.getHttpServer()).get('/ready').expect(200).expect({ status: 'ok', database: 'up' });
  });

  it('GET /auth/me sin sesión responde 401', () => {
    return request(app.getHttpServer()).get('/auth/me').expect(401);
  });

  it('POST /auth/login con body inválido responde 400', () => {
    return request(app.getHttpServer()).post('/auth/login').send({ email: 'no-es-email' }).expect(400);
  });

  it('GET /auth/config es público e informa el registro', () => {
    return request(app.getHttpServer())
      .get('/auth/config')
      .expect(200)
      .expect({ signupEnabled: true, googleEnabled: false });
  });

  it('registro -> me -> logout -> me (401)', async () => {
    const agent = request.agent(app.getHttpServer());
    const email = `e2e-${Date.now()}@example.com`;
    createdEmails.push(email);

    const registered = await agent
      .post('/auth/register').set('X-Forwarded-For', nextIp())
      .send({ companyName: 'Empresa E2E', firstName: 'Ana', lastName: 'Prueba', email, password: 'clave-segura-123' })
      .expect(201);
    expect(registered.body.memberships[0]).toMatchObject({ role: 'OWNER', companyName: 'Empresa E2E' });

    await agent.get('/auth/me').expect(200);
    await agent.post('/auth/logout').expect(204);
    await agent.get('/auth/me').expect(401);
  });

  it('mi perfil: editar datos, foto, contraseña y sesiones (solo la propia cuenta)', async () => {
    const email = `e2e-perfil-${Date.now()}@example.com`;
    createdEmails.push(email);
    const register = { companyName: 'Empresa Perfil', firstName: 'Ana', lastName: 'Prueba', email, password: 'clave-segura-123' };
    const a = request.agent(app.getHttpServer());
    await a.post('/auth/register').set('X-Forwarded-For', nextIp()).set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36').send(register).expect(201);
    // Segunda sesión del mismo usuario (otro navegador).
    const other = request.agent(app.getHttpServer());
    await other.post('/auth/login').set('X-Forwarded-For', nextIp()).set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Safari/604.1').send({ email, password: register.password }).expect(200);

    const profile = (await a.get('/account').expect(200)).body;
    expect(profile).toMatchObject({ email, firstName: 'Ana', lastName: 'Prueba', phone: null, jobTitle: null, avatarUrl: null, hasPassword: true, google: null });

    // Editar: textos vacíos quedan en null; nombre obligatorio.
    const edited = (await a.patch('/account').send({ firstName: ' Ana María ', lastName: 'Prueba', phone: '+51 999 888 777', jobTitle: 'Gerente' }).expect(200)).body;
    expect(edited).toMatchObject({ firstName: 'Ana María', phone: '+51 999 888 777', jobTitle: 'Gerente' });
    await a.patch('/account').send({ firstName: '', lastName: 'Prueba' }).expect(400);
    expect((await a.patch('/account').send({ firstName: 'Ana María', lastName: 'Prueba', phone: '' }).expect(200)).body).toMatchObject({ phone: null, jobTitle: null });
    expect((await a.get('/auth/me').expect(200)).body.user).toMatchObject({ firstName: 'Ana María', avatarUrl: null, jobTitle: null });

    // Foto: se verifica el tipo real; se sirve solo a su dueño y cambia de URL con cada foto.
    const png = Buffer.alloc(64);
    Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png);
    png.writeUInt32BE(200, 16);
    png.writeUInt32BE(200, 20);
    await a.put('/account/avatar').attach('file', Buffer.from('<svg/>'), 'x.svg').expect(415);
    const withPhoto = (await a.put('/account/avatar').attach('file', png, 'yo.png').expect(200)).body;
    expect(withPhoto.avatarUrl).toMatch(/^\/account\/avatar\?v=\d+$/);
    const served = await a.get(withPhoto.avatarUrl).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
    expect((await a.get('/auth/me').expect(200)).body.user.avatarUrl).toBe(withPhoto.avatarUrl);
    expect((await a.delete('/account/avatar').expect(200)).body.avatarUrl).toBeNull();
    await a.get('/account/avatar').expect(404);

    // Sesiones: la actual primero, con su navegador; cerrar otra.
    const sessions = (await a.get('/account/sessions').expect(200)).body;
    expect(sessions.map((x: { current: boolean; device: string }) => [x.current, x.device])).toEqual([
      [true, 'Chrome en Windows'],
      [false, 'Safari en iPhone'],
    ]);
    await a.delete(`/account/sessions/${sessions[0].id}`).expect(400); // la actual se cierra con "Cerrar sesión"
    await a.delete('/account/sessions/no-es-uuid').expect(400);
    await a.delete(`/account/sessions/${sessions[1].id}`).expect(204);
    await other.get('/auth/me').expect(401);
    await a.delete(`/account/sessions/${sessions[1].id}`).expect(404);

    // Contraseña: pide la actual, debe ser distinta y cierra las demás sesiones.
    const third = request.agent(app.getHttpServer());
    await third.post('/auth/login').set('X-Forwarded-For', nextIp()).send({ email, password: register.password }).expect(200);
    await a.put('/account/password').send({ newPassword: 'otra-clave-segura-1' }).expect(400);
    expect((await a.put('/account/password').send({ currentPassword: 'mala-clave-1234', newPassword: 'otra-clave-segura-1' }).expect(400)).body.message).toBe('La contraseña actual no es correcta');
    await a.put('/account/password').send({ currentPassword: register.password, newPassword: 'corta' }).expect(400);
    await a.put('/account/password').send({ currentPassword: register.password, newPassword: register.password }).expect(400);
    expect((await a.put('/account/password').send({ currentPassword: register.password, newPassword: 'otra-clave-segura-1' }).expect(200)).body).toEqual({ revoked: 1 });
    await third.get('/auth/me').expect(401);
    await a.get('/auth/me').expect(200); // la sesión que la cambió sigue abierta
    await request(app.getHttpServer()).post('/auth/login').set('X-Forwarded-For', nextIp()).send({ email, password: 'otra-clave-segura-1' }).expect(200);
    expect((await a.post('/account/sessions/revoke-others').expect(200)).body).toEqual({ revoked: 1 });

    const actions = (await app.get<Database>(DB).select().from(auditLogs).where(eq(auditLogs.entityId, profile.id)).orderBy(auditLogs.id))
      .filter((x) => x.entityType === 'User')
      .map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['PROFILE_UPDATE', 'AVATAR_UPDATE', 'AVATAR_REMOVE', 'SESSION_REVOKE', 'PASSWORD_CHANGE', 'SESSION_REVOKE_OTHERS']));
    // Sin sesión: 401.
    await request(app.getHttpServer()).get('/account').expect(401);
  });

  describe('tiendas (/tenants/:tenant/shops)', () => {
    async function registerCompany(companyName: string) {
      const agent = request.agent(app.getHttpServer());
      const email = `e2e-shops-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
      createdEmails.push(email);
      const res = await agent
        .post('/auth/register').set('X-Forwarded-For', nextIp())
        .send({ companyName, firstName: 'Ana', lastName: 'Prueba', email, password: 'clave-segura-123' })
        .expect(201);
      return { agent, slug: res.body.memberships[0].slug as string };
    }

    it('crea, lista, edita y elimina tiendas de la propia empresa', async () => {
      const { agent, slug } = await registerCompany('Empresa Tiendas E2E');
      const base = `/tenants/${slug}/shops`;

      const created = await agent
        .post(base)
        .send({ name: 'Tienda Lima', currencyCode: 'pen', countryCode: 'pe', ianaTimezone: 'America/Lima' })
        .expect(201);
      expect(created.body).toMatchObject({
        handle: 'tienda-lima',
        currencyCode: 'PEN',
        countryCode: 'PE',
        status: 'pending_connection',
      });

      // Mismo nombre -> handle distinto; "All" nunca puede ser un handle (es la vista consolidada).
      expect((await agent.post(base).send({ name: 'Tienda Lima', currencyCode: 'USD' }).expect(201)).body.handle).toBe(
        'tienda-lima-2',
      );
      expect((await agent.post(base).send({ name: 'All', currencyCode: 'USD' }).expect(201)).body.handle).toBe('all-2');

      expect((await agent.get(base).expect(200)).body).toMatchObject({ total: 3, page: 1, totalPages: 1 });

      // Paginación y búsqueda por query params
      const page2 = (await agent.get(`${base}?page=2&pageSize=2`).expect(200)).body;
      expect(page2).toMatchObject({ total: 3, page: 2, pageSize: 2, totalPages: 2 });
      expect(page2.items).toHaveLength(1);
      const found = (await agent.get(`${base}?q=lima`).expect(200)).body;
      expect(found.items.map((s: { handle: string }) => s.handle)).toEqual(['tienda-lima', 'tienda-lima-2']);
      expect((await agent.get(`${base}?q=100%25`).expect(200)).body.total).toBe(0); // % no es comodín
      // Valores inválidos en la URL no rompen la consulta: vuelven a los valores por defecto.
      expect((await agent.get(`${base}?page=abc&pageSize=9999`).expect(200)).body).toMatchObject({ page: 1, pageSize: 20 });
      expect((await agent.get(`${base}/options`).expect(200)).body).toHaveLength(3);

      // Renombrar no cambia el handle; '' en un campo opcional lo borra.
      const updated = await agent.patch(`${base}/${created.body.id}`).send({ name: 'Lima Centro', countryCode: '' }).expect(200);
      expect(updated.body).toMatchObject({ name: 'Lima Centro', handle: 'tienda-lima', countryCode: null });

      await agent.delete(`${base}/${created.body.id}`).expect(204);
      await agent.delete(`${base}/${created.body.id}`).expect(404);
    });

    it('valida el body y no deja ver ni tocar tiendas de otra empresa', async () => {
      const a = await registerCompany('Empresa A E2E');
      const b = await registerCompany('Empresa B E2E');
      const shop = (await a.agent.post(`/tenants/${a.slug}/shops`).send({ name: 'Tienda A', currencyCode: 'USD' }).expect(201))
        .body;

      await a.agent.post(`/tenants/${a.slug}/shops`).send({ name: 'X', currencyCode: 'dolar' }).expect(400);
      // B no pertenece a la empresa A: 404 (no se revela que exista).
      await b.agent.get(`/tenants/${a.slug}/shops`).expect(404);
      // B tampoco puede tocar una tienda de A a través de su propia empresa.
      await b.agent.patch(`/tenants/${b.slug}/shops/${shop.id}`).send({ name: 'Hackeada' }).expect(404);
      // Sin sesión: 401.
      await request(app.getHttpServer()).get(`/tenants/${a.slug}/shops`).expect(401);
    });

    it('shopify: conectar crea la tienda con los datos de Shopify, cifra secretos, renueva el token, reconecta y desconecta', async () => {
      const a = await registerCompany('Empresa Shopify E2E');
      const b = await registerCompany('Empresa Shopify B E2E');
      const base = `/tenants/${a.slug}/shops`;
      const domain = `e2e-${Date.now()}.myshopify.com`;

      // Shopify simulado: solo se interceptan las llamadas a *.myshopify.com.
      const realFetch = globalThis.fetch;
      const calls: string[] = [];
      let tokenCounter = 0;
      let shopName = 'Yisus Store';
      let grantedScopes = 'write_products,write_inventory,read_locations,write_files,write_publications,write_customers,read_store_credit_accounts,read_reports,write_marketing_events,write_discounts';
      vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.includes('.myshopify.com')) return realFetch(input, init);
        calls.push(url);
        const json = (status: number, body: unknown) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
        if (url.endsWith('/admin/oauth/access_token')) {
          const form = new URLSearchParams(init?.body as string);
          if (form.get('client_secret') !== 'shpss_correcto') return json(401, { error: 'invalid_client' });
          return json(200, { access_token: `shpat_token_${++tokenCounter}`, scope: grantedScopes, expires_in: 86399 });
        }
        return json(200, {
          data: {
            shop: {
              id: 'gid://shopify/Shop/987654321',
              name: shopName,
              email: 'owner@example.com',
              contactEmail: 'tienda@example.com',
              currencyCode: 'PEN',
              enabledPresentmentCurrencies: ['PEN', 'USD'],
              ianaTimezone: 'America/Lima',
              myshopifyDomain: domain,
              taxesIncluded: true,
              primaryDomain: { host: domain },
              plan: { publicDisplayName: 'Development' },
              shopAddress: { countryCodeV2: 'PE' },
              currencyFormats: { moneyFormat: 'S/ {{amount}}' },
            },
            currentAppInstallation: { accessScopes: grantedScopes.split(',').map((handle) => ({ handle })) },
          },
        });
      });

      try {
        const connectUrl = `${base}/connect`;
        const credentials = { myshopifyDomain: domain, clientId: 'cid', clientSecret: 'shpss_correcto' };
        // Dominio que no es de Shopify: 400 sin llamar a nadie (no hay SSRF).
        await a.agent.post(connectUrl).send({ ...credentials, myshopifyDomain: 'evil.com' }).expect(400);
        expect(calls).toHaveLength(0);
        // Secreto incorrecto: 400 con un mensaje útil y no se crea ninguna tienda.
        const wrong = await a.agent.post(connectUrl).send({ ...credentials, clientSecret: 'otro' }).expect(400);
        expect(wrong.body.message).toMatch(/credenciales/);
        expect((await a.agent.get(base).expect(200)).body.total).toBe(0);

        // Conectar crea la tienda con el nombre y los datos de Shopify.
        const connected = await a.agent
          .post(connectUrl)
          .send({ ...credentials, myshopifyDomain: `https://${domain}/admin` })
          .expect(201);
        const shop = connected.body;
        expect(shop).toMatchObject({
          name: 'Yisus Store',
          handle: 'yisus-store',
          status: 'installed',
          myshopifyDomain: domain,
          currencyCode: 'PEN',
          countryCode: 'PE',
          ianaTimezone: 'America/Lima',
          shopify: { clientId: 'cid', apiVersion: '2026-10', planName: 'Development', missingScopes: [] },
        });
        expect(JSON.stringify(shop)).not.toMatch(/shpss_|shpat_/);
        expect(calls.at(-1)).toBe(`https://${domain}/admin/api/2026-10/graphql.json`);
        // Sus datos vienen de Shopify: no se editan a mano en el ERP.
        await a.agent.patch(`${base}/${shop.id}`).send({ name: 'Otro nombre' }).expect(409);

        // En la base: cifrados (sin el secreto ni el token en claro).
        const db = app.get<Database>(DB);
        const [row] = await db.select().from(shops).where(eq(shops.id, shop.id));
        expect(row.encryptedClientSecret).toMatch(/^v1\./);
        expect(row.encryptedClientSecret).not.toContain('shpss_correcto');
        expect(row.encryptedAccessToken).not.toContain('shpat_');

        // Token vigente: se usa el guardado sin llamar a Shopify. Por vencer: se renueva solo.
        const connection = app.get(ShopifyConnectionService);
        const before = calls.length;
        expect(await connection.session(row.tenantId, shop.id)).toEqual({ domain, token: 'shpat_token_1' });
        expect(calls).toHaveLength(before);
        await db.update(shops).set({ tokenExpiresAt: new Date(Date.now() + 60_000) }).where(eq(shops.id, shop.id));
        const [s1, s2] = await Promise.all([connection.session(row.tenantId, shop.id), connection.session(row.tenantId, shop.id)]);
        expect(s1.token).toBe('shpat_token_2');
        expect(s2.token).toBe('shpat_token_2'); // dos pedidos simultáneos comparten una sola renovación
        expect(calls.filter((c) => c.endsWith('/access_token'))).toHaveLength(3);

        // Renombrada en Shopify: "Actualizar desde Shopify" trae el nombre nuevo (la URL del ERP no cambia).
        shopName = 'Yisus Store Perú';
        const refreshed = await a.agent.post(`${base}/${shop.id}/shopify/refresh`).expect(200);
        expect(refreshed.body).toMatchObject({ name: 'Yisus Store Perú', handle: 'yisus-store' });

        // Conectar otra vez el mismo dominio reutiliza la tienda (no la duplica).
        expect((await a.agent.post(connectUrl).send(credentials).expect(201)).body.id).toBe(shop.id);
        expect((await a.agent.get(base).expect(200)).body.total).toBe(1);
        // La misma tienda de Shopify no puede quedar conectada en otra empresa.
        await b.agent.post(`/tenants/${b.slug}/shops/connect`).send(credentials).expect(409);
        // Otra empresa no puede actualizar ni desconectar la tienda de A.
        await b.agent.post(`/tenants/${b.slug}/shops/${shop.id}/shopify/refresh`).expect(404);
        await b.agent.delete(`/tenants/${b.slug}/shops/${shop.id}/shopify`).expect(404);

        // Una tienda conectada no se puede eliminar; primero se desconecta.
        await a.agent.delete(`${base}/${shop.id}`).expect(409);
        const disconnected = await a.agent.delete(`${base}/${shop.id}/shopify`).expect(200);
        // Conserva su identidad (dominio) para reconectar la misma tienda; las credenciales se borran.
        expect(disconnected.body).toMatchObject({ status: 'pending_connection', shopify: null, myshopifyDomain: domain });
        const [cleared] = await db.select().from(shops).where(eq(shops.id, shop.id));
        expect(cleared.encryptedClientSecret).toBeNull();
        expect(cleared.encryptedAccessToken).toBeNull();
        await expect(connection.session(row.tenantId, shop.id)).rejects.toThrow(/no está conectada/);

        // Permisos insuficientes: reconecta, pero informa cuáles faltan.
        grantedScopes = 'read_products';
        const partial = await a.agent.post(connectUrl).send(credentials).expect(201);
        expect(partial.body.id).toBe(shop.id);
        expect(partial.body.shopify.missingScopes).toContain('write_products');

        // Desconectada, ya se puede eliminar.
        await a.agent.delete(`${base}/${shop.id}/shopify`).expect(200);
        await a.agent.delete(`${base}/${shop.id}`).expect(204);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('shopify: importar trae ubicaciones, productos, imágenes y stock; reimportar no duplica y aplica los cambios', async () => {
      const a = await registerCompany('Empresa Importar E2E');
      const b = await registerCompany('Empresa Importar B E2E');
      const domain = `imp-${Date.now()}.myshopify.com`;
      const gid = (type: string, n: number) => `gid://shopify/${type}/${n}`;
      // PNG mínimo (firma + IHDR 2x2): basta para que el ERP lo reconozca como imagen.
      const png = Buffer.alloc(40);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
      png.writeUInt32BE(13, 8);
      png.write('IHDR', 12, 'latin1');
      png.writeUInt32BE(2, 16);
      png.writeUInt32BE(2, 20);

      const item = (n: number, tracked = true) => ({
        id: gid('InventoryItem', n),
        tracked,
        requiresShipping: true,
        unitCost: { amount: '10.0' },
        countryCodeOfOrigin: null,
        harmonizedSystemCode: null,
        measurement: { weight: { value: 0.3, unit: 'KILOGRAMS' } },
      });
      const variant = (n: number, title: string, options: { name: string; value: string }[], sku: string) => ({
        id: gid('ProductVariant', n),
        title,
        sku,
        price: '49.90',
        compareAtPrice: null,
        inventoryPolicy: 'DENY',
        taxable: true,
        position: n,
        barcodes: { nodes: [{ value: `77500${n}` }] },
        selectedOptions: options,
        inventoryItem: item(n),
      });
      // Estado de la tienda simulada (se modifica entre importaciones).
      const polera = {
        id: gid('Product', 1),
        handle: 'polera-shopify',
        title: 'Polera Shopify',
        descriptionHtml: '<p>Algodón <script>alert(1)</script></p>',
        vendor: 'Yisus',
        productType: 'Ropa',
        category: { id: 'gid://shopify/TaxonomyCategory/sg-4-17-2-17' } as { id: string } | null,
        status: 'ACTIVE',
        tags: ['verano'],
        updatedAt: '2026-11-01T10:00:00Z',
        seo: { title: null, description: null },
        options: [{ name: 'Talla', position: 1, optionValues: [{ name: 'S', hasVariants: true }, { name: 'M', hasVariants: true }] }],
        media: {
          nodes: [{ id: gid('MediaImage', 1), alt: 'Frente', mediaContentType: 'IMAGE', image: { url: 'https://cdn.shopify.com/s/files/polera.png', width: 2, height: 2 } }],
        },
        variants: [variant(1, 'S', [{ name: 'Talla', value: 'S' }], 'IMP-POL-S'), variant(2, 'M', [{ name: 'Talla', value: 'M' }], 'IMP-POL-M')],
      };
      const taza = {
        ...polera,
        id: gid('Product', 2),
        handle: 'taza',
        // Categoría de una taxonomía más nueva que la cargada: se importa sin categoría (con aviso).
        category: { id: 'gid://shopify/TaxonomyCategory/zz-1' },
        title: 'Taza',
        descriptionHtml: '',
        status: 'DRAFT',
        options: [{ name: 'Title', position: 1, optionValues: [{ name: 'Default Title', hasVariants: true }] }],
        media: { nodes: [] },
        variants: [variant(3, 'Default Title', [{ name: 'Title', value: 'Default Title' }], 'IMP-TAZA')],
      };
      const catalog = [polera, taza];
      // Una colección manual (solo la polera) y una automática (por reglas; ambos productos).
      const page = <T,>(nodes: T[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes });
      type ShopifySource = {
        __typename: string;
        id: string;
        targetType: string;
        shareable: boolean;
        exclusion: null;
        inclusion: { matchType: string; conditions: Record<string, unknown>[]; selections: { pageInfo: unknown; nodes: { product: { id: string } }[] } };
      };
      const source = (n: number, conditions: Record<string, unknown>[], selected: string[] = []): ShopifySource => ({
        __typename: 'CollectionConditionsSource',
        id: gid('CollectionConditionsSource', n),
        targetType: 'PRODUCTS',
        shareable: false,
        exclusion: null,
        inclusion: { matchType: 'ALL', conditions, selections: page(selected.map((id) => ({ product: { id } }))) },
      });
      const shopifyCollection = (n: number, title: string, sources: ShopifySource[], products: string[]) => ({
        id: gid('Collection', n),
        title,
        handle: title.toLowerCase().replaceAll(' ', '-'),
        descriptionHtml: '',
        sortOrder: 'MANUAL',
        templateSuffix: null,
        updatedAt: '2026-11-01T10:00:00Z',
        seo: { title: null as string | null, description: null as string | null },
        image: null as { url: string; altText: null } | null,
        sources,
        products,
      });
      const overPrice = { __typename: 'CollectionSourceInclusionConditionVariantPrice', id: 'cond-1', variantPriceRelation: 'GREATER_THAN', variantPriceValue: { amount: '20.0' } };
      const shopifyCollections = [
        shopifyCollection(1, 'Hydrogen', [], [gid('Product', 1)]),
        shopifyCollection(2, 'Automated Collection', [source(2, [overPrice])], [gid('Product', 1), gid('Product', 2)]),
      ];
      const isManual = (c: { sources: ShopifySource[] }) => c.sources.every((x) => x.inclusion.conditions.length === 0);
      const collectionUpdates: Record<string, unknown>[] = [];
      const collectionDeletes: unknown[] = [];
      let collectionReads = 0;
      const collectionCreates: Record<string, unknown>[] = [];
      const levels: Record<string, Record<string, number>> = {
        [gid('Location', 1)]: { [gid('InventoryItem', 1)]: 5, [gid('InventoryItem', 2)]: -2 },
        [gid('Location', 2)]: { [gid('InventoryItem', 3)]: 7 },
        // Ubicación de una app de logística (3PL): también tiene stock de la taza.
        [gid('Location', 3)]: { [gid('InventoryItem', 3)]: 4 },
      };
      const shopifyLocation = (n: number, name: string) => ({
        id: gid('Location', n),
        legacyResourceId: String(n),
        name,
        isActive: true,
        fulfillsOnlineOrders: true,
        hasActiveInventory: true,
        isFulfillmentService: false,
        fulfillmentService: null as { handle: string } | null,
        address: { address1: 'Av. Siempre Viva 123', address2: null, city: 'Lima', province: 'Lima', provinceCode: 'LIM', countryCode: 'PE', zip: '15001', phone: null },
      });

      const realFetch = globalThis.fetch;
      let imageDownloads = 0;
      const stockPushes: Record<string, unknown>[] = [];
      let failStockPushes = false;
      const productPushes: { identifier: { id: string }; input: Record<string, unknown> & { variants: Record<string, unknown>[] } }[] = [];
      let failProductPushes = false;
      vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.startsWith('https://cdn.shopify.com/')) {
          imageDownloads++;
          return new Response(png, { status: 200, headers: { 'Content-Type': 'image/png' } });
        }
        if (!url.includes('.myshopify.com')) return realFetch(input, init);
        if (url.endsWith('/admin/oauth/access_token')) {
          return json({ access_token: 'shpat_import', scope: 'write_products,write_inventory,read_locations,write_files,write_publications', expires_in: 86399 });
        }
        const { query, variables } = JSON.parse(init?.body as string) as { query: string; variables: { id?: string } & Record<string, unknown> };
        // Envío de stock del ERP: se registra lo que llega (y puede fallar a pedido del test).
        if (query.includes('mutation ErpStockPush')) {
          stockPushes.push(variables);
          return json({
            data: {
              inventoryAdjustQuantities: failStockPushes
                ? { inventoryAdjustmentGroup: null, userErrors: [{ field: ['input'], message: 'Ubicación inactiva' }] }
                : { inventoryAdjustmentGroup: { id: gid('InventoryAdjustmentGroup', stockPushes.length) }, userErrors: [] },
            },
          });
        }
        // Envío de productos del ERP (productSet): devuelve las variantes en el orden enviado.
        if (query.includes('mutation ErpProductPush')) {
          const sent = variables as unknown as (typeof productPushes)[number];
          productPushes.push(sent);
          if (failProductPushes) return json({ data: { productSet: { product: null, userErrors: [{ field: ['input'], message: 'Handle ya en uso', code: 'TAKEN' }] } } });
          const target = catalog.find((p) => p.id === sent.identifier.id)!;
          // Colecciones manuales: el producto queda exactamente en las enviadas.
          const sentCollections = (sent.input as { collections?: string[] }).collections;
          if (sentCollections) {
            for (const c of shopifyCollections.filter(isManual)) {
              c.products = c.products.filter((id) => id !== target.id);
              if (sentCollections.includes(c.id)) c.products.push(target.id);
            }
          }
          target.updatedAt = `2026-11-0${2 + productPushes.length}T10:00:00Z`; // Shopify cambia su updatedAt
          return json({
            data: {
              productSet: {
                product: {
                  id: target.id,
                  updatedAt: target.updatedAt,
                  variants: page(
                    sent.input.variants.map((v, i) => {
                      const n = typeof v.id === 'string' ? Number(v.id.split('/').pop()) : 100 + i;
                      return { id: gid('ProductVariant', n), position: v.position, inventoryItem: { id: gid('InventoryItem', n) } };
                    }),
                  ),
                },
                userErrors: [],
              },
            },
          });
        }
        if (query.includes('query ImportProductExtras')) {
          const found = catalog.find((p) => p.id === variables.id);
          if (!found) return json({ data: { product: null } });
          return json({
            data: {
              product: {
                collections: { nodes: shopifyCollections.filter((c) => c.products.includes(found.id)).map((c) => ({ id: c.id })) },
                variants: page(
                  found.variants.map((v) => ({
                    inventoryItem: {
                      id: v.inventoryItem.id,
                      inventoryLevels: {
                        nodes: Object.entries(levels).flatMap(([location, byItem]) =>
                          v.inventoryItem.id in byItem ? [{ location: { id: location }, quantities: [{ name: 'available', quantity: byItem[v.inventoryItem.id] }] }] : [],
                        ),
                      },
                    },
                  })),
                ),
              },
            },
          });
        }
        if (query.includes('query ImportCollectionProducts')) {
          const found = shopifyCollections.find((c) => c.id === variables.id);
          return json({ data: { collection: found ? { products: page(found.products.map((id) => ({ id }))) } : null } });
        }
        if (query.includes('query ImportCollections')) return json({ data: { collections: page(shopifyCollections.map(({ id, updatedAt }) => ({ id, updatedAt }))) } });
        if (query.includes('query ImportCollection(')) {
          collectionReads++;
          const found = shopifyCollections.find((c) => c.id === variables.id);
          return json({ data: { collection: found ? { ...found, products: page(found.products.map((id) => ({ id }))) } : null } });
        }
        if (query.includes('mutation ErpCollectionCreate')) {
          const sent = (variables as { collection: { title: string; handle: string } }).collection;
          collectionCreates.push(sent);
          const created = { ...shopifyCollection(49 + collectionCreates.length, sent.title, [source(49 + collectionCreates.length, [])], []), handle: sent.handle };
          shopifyCollections.push(created);
          return json({ data: { collectionCreate: { collection: created, userErrors: [] } } });
        }
        if (query.includes('mutation ErpCollectionUpdate')) {
          const sent = (variables as { collection: { id: string; title?: string } }).collection;
          if (sent.title === 'Rechazada') return json({ data: { collectionUpdate: { collection: null, userErrors: [{ field: ['title'], message: 'Título no permitido' }] } } });
          collectionUpdates.push(sent);
          const found = shopifyCollections.find((c) => c.id === sent.id)!;
          found.updatedAt = '2026-11-20T10:00:00Z';
          if (sent.title) found.title = sent.title;
          return json({ data: { collectionUpdate: { collection: found, userErrors: [] } } });
        }
        if (query.includes('mutation ErpCollectionDelete')) {
          const { id } = (variables as { input: { id: string } }).input;
          collectionDeletes.push(id);
          shopifyCollections.splice(shopifyCollections.findIndex((c) => c.id === id), 1);
          return json({ data: { collectionDelete: { deletedCollectionId: id, userErrors: [] } } });
        }
        if (query.includes('query ErpPublications')) return json({ data: { publications: { nodes: [{ id: gid('Publication', 1) }] } } });
        if (query.includes('mutation ErpCollectionPublish')) return json({ data: { publishablePublish: { userErrors: [] } } });
        if (query.includes('query ImportLocations')) return json({ data: { locations: page([
                shopifyLocation(1, 'Almacén Central'),
                shopifyLocation(2, 'bodega lima'),
                { ...shopifyLocation(3, 'Snow City Warehouse'), isFulfillmentService: true, fulfillmentService: { handle: 'snow-city-warehouse' } },
              ]) } });
        if (query.includes('query ImportLevels')) {
          const byItem = levels[variables.id!] ?? {};
          return json({
            data: {
              location: {
                inventoryLevels: page(Object.entries(byItem).map(([id, quantity]) => ({ item: { id }, quantities: [{ name: 'available', quantity }] }))),
              },
            },
          });
        }
        if (query.includes('query ImportProductIds')) return json({ data: { products: page(catalog.map(({ id, title, updatedAt, category }) => ({ id, title, updatedAt, category }))) } });
        if (query.includes('query ImportProduct')) {
          const found = catalog.find((p) => p.id === variables.id);
          return json({ data: { product: found ? { ...found, variants: page(found.variants) } : null } });
        }
        return json({
          data: {
            shop: {
              id: gid('Shop', 5),
              name: 'Tienda Importar',
              email: 'owner@example.com',
              contactEmail: null,
              currencyCode: 'PEN',
              enabledPresentmentCurrencies: ['PEN'],
              ianaTimezone: 'America/Lima',
              myshopifyDomain: domain,
              taxesIncluded: true,
              primaryDomain: { host: domain },
              plan: { publicDisplayName: 'Development' },
              shopAddress: { countryCodeV2: 'PE' },
              currencyFormats: { moneyFormat: 'S/ {{amount}}' },
            },
            currentAppInstallation: { accessScopes: [{ handle: 'write_products' }, { handle: 'write_inventory' }, { handle: 'read_locations' }, { handle: 'write_files' }, { handle: 'write_publications' }] },
          },
        });
      });

      try {
        const t = `/tenants/${a.slug}`;
        // Bodega del ERP con el mismo nombre que una ubicación de Shopify: se empareja (no se duplica).
        const lima = (await a.agent.post(`${t}/locations`).send({ code: 'BOD-LIMA', name: 'Bodega Lima' }).expect(201)).body;
        const shop = (await a.agent.post(`${t}/shops/connect`).send({ myshopifyDomain: domain, clientId: 'cid', clientSecret: 'shpss_x' }).expect(201)).body;
        const importUrl = `${t}/shops/${shop.id}/shopify/import`;

        const first = (await a.agent.post(importUrl).expect(200)).body;
        expect(first).toEqual({
          locations: { total: 3, created: 2, linked: 1 },
          products: { total: 2, created: 2, updated: 0, unchanged: 0, failed: 0 },
          collections: { total: 2, created: 2, updated: 0 },
          stock: { adjusted: 3 }, // -2 en Shopify queda en 0 en el ERP (sin movimiento)
          customers: null, // la app no tiene permiso para leer clientes
          warnings: [{ product: 'Taza', message: expect.stringMatching(/categoría/) }],
        });
        expect(imageDownloads).toBe(1);

        const locations = (await a.agent.get(`${t}/locations`).expect(200)).body.items as { id: number; code: string; name: string; city: string }[];
        expect(locations.map((l) => l.name).sort()).toEqual(['Almacén Central', 'Bodega Lima', 'Snow City Warehouse']);
        // La de la app de logística entra como bodega de un tercero (3PL).
        expect(locations.find((l) => l.name === 'Snow City Warehouse')).toMatchObject({ type: '3pl' });
        const central = locations.find((l) => l.name === 'Almacén Central')!;
        expect(central).toMatchObject({ code: 'ALMACEN-CENTRAL', city: 'Lima' });

        const list = (await a.agent.get(`${t}/products`).expect(200)).body;
        expect(list.total).toBe(2);
        // Cada producto dice en qué tienda está; filtrar por tienda trae solo los suyos.
        expect(list.items.map((p: { shops: { name: string }[] }) => p.shops.map((s) => s.name))).toEqual([['Tienda Importar'], ['Tienda Importar']]);
        const local = (await a.agent.post(`${t}/products`).send({ title: 'Solo en el ERP', variants: [{ optionValues: [], price: '1' }] }).expect(201)).body;
        const all = (await a.agent.get(`${t}/products`).expect(200)).body;
        expect(all.total).toBe(3);
        expect(all.items.find((p: { id: number }) => p.id === local.id).shops).toEqual([]);
        const inShop = (await a.agent.get(`${t}/products?shop=${shop.handle}&q=polera`).expect(200)).body;
        expect(inShop.items.map((p: { title: string }) => p.title)).toEqual(['Polera Shopify']);
        expect((await a.agent.get(`${t}/products?shop=${shop.handle}`).expect(200)).body.total).toBe(2);
        await a.agent.get(`${t}/products?shop=no-existe`).expect(404);
        // Exportar la tienda: solo sus productos, con la URL de Shopify de la imagen y la ruta de la categoría.
        const exported = (await a.agent.post(`${t}/products/export`).send({ shop: shop.handle, format: 'plain' }).expect(200)).text;
        expect(exported).toContain('Polera Shopify,polera-shopify,');
        expect(exported).toContain('https://cdn.shopify.com/s/files/polera.png,1,Frente');
        expect(exported).toMatch(/,[^,]*> Tablas de snowboard,/);
        expect(exported).not.toContain('Solo en el ERP');
        await a.agent.delete(`${t}/products/${local.id}`).expect(204);
        const poleraId = list.items.find((p: { title: string }) => p.title === 'Polera Shopify').id;
        const detail = (await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body;
        expect(detail).toMatchObject({
          handle: 'polera-shopify',
          vendor: 'Yisus',
          status: 'ACTIVE',
          category: { id: 'gid://shopify/TaxonomyCategory/sg-4-17-2-17', name: 'Tablas de snowboard' },
          options: [{ name: 'Talla', values: ['S', 'M'] }],
          // La manual y la automática, como en Shopify.
          collections: [
            expect.objectContaining({ title: 'Automated Collection', type: 'SMART' }),
            expect.objectContaining({ title: 'Hydrogen', handle: 'hydrogen', type: 'MANUAL' }),
          ],
          media: [{ alt: 'Frente', mimeType: 'image/png', filename: 'polera.png' }], // nombre del archivo en Shopify
        });
        expect(detail.description).not.toContain('script');
        expect(detail.variants.map((v: { sku: string; barcode: string; available: number }) => [v.sku, v.barcode, v.available])).toEqual([
          ['IMP-POL-S', '775001', 5],
          ['IMP-POL-M', '775002', 0],
        ]);
        expect(detail.variants[0].levels).toEqual([{ locationId: central.id, available: 5 }]);
        // Inventario sin bodega elegida = todas (mismo total que la ficha), con el reparto por bodega.
        const stockRows = (await a.agent.get(`${t}/inventory?q=IMP-POL-S`).expect(200)).body.items;
        expect(stockRows).toEqual([
          expect.objectContaining({
            sku: 'IMP-POL-S',
            variantTitle: 'S',
            imageUrl: detail.media[0].url, // imagen principal del producto (como en Shopify)
            available: 5,
            levels: [{ locationId: central.id, available: 5 }],
          }),
        ]);
        expect((await a.agent.get(`${t}/inventory?q=IMP-POL-S&locationId=${lima.id}`).expect(200)).body.items[0]).toMatchObject({ available: 0, levels: [] });
        const tazaDetail = (await a.agent.get(`${t}/products/${list.items.find((p: { title: string }) => p.title === 'Taza').id}`).expect(200)).body;
        const snowCity = locations.find((l) => l.name === 'Snow City Warehouse')!;
        expect(tazaDetail).toMatchObject({
          status: 'DRAFT',
          options: [],
          // 7 en Bodega Lima + 4 en la bodega de la app de logística.
          variants: [{ available: 11, levels: expect.arrayContaining([{ locationId: lima.id, available: 7 }, { locationId: snowCity.id, available: 4 }]) }],
        });

        // Reimportar sin cambios: no duplica ni vuelve a descargar imágenes.
        const second = (await a.agent.post(importUrl).expect(200)).body;
        expect(second).toMatchObject({ collections: { created: 0, updated: 2 }, locations: { created: 0 }, products: { created: 0, updated: 0, unchanged: 2 }, stock: { adjusted: 0 } });
        expect((await a.agent.get(`${t}/products`).expect(200)).body.total).toBe(2);

        // Cambios en Shopify: renombrar, quitar una variante y vender 2 unidades.
        Object.assign(polera, {
          title: 'Polera Pro',
          updatedAt: '2026-11-02T10:00:00Z',
          options: [{ name: 'Talla', position: 1, optionValues: [{ name: 'S', hasVariants: true }] }],
          variants: [polera.variants[0]],
        });
        levels[gid('Location', 1)][gid('InventoryItem', 1)] = 3;
        const third = (await a.agent.post(importUrl).expect(200)).body;
        expect(third).toMatchObject({ products: { created: 0, updated: 1, unchanged: 1, failed: 0 }, stock: { adjusted: 1 } });
        const changed = (await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body;
        expect(changed.title).toBe('Polera Pro');
        expect(changed.variants).toHaveLength(1);
        expect(changed.variants[0]).toMatchObject({ id: detail.variants[0].id, available: 3 }); // misma variante
        expect(imageDownloads).toBe(1);

        // El kardex registra el origen Shopify: inicial y luego la corrección.
        const kardex = (await a.agent.get(`${t}/inventory/adjustments?inventoryItemId=${detail.variants[0].inventoryItemId}`).expect(200)).body;
        expect(kardex.items.map((k: { reason: string; source: string; delta: number }) => [k.reason, k.source, k.delta])).toEqual([
          ['correction', 'SHOPIFY', -2],
          ['initial', 'SHOPIFY', 5],
        ]);

        // ---------- ERP -> Shopify: los ajustes del ERP se envían como diferencia ----------
        const pusher = app.get(ShopifyStockPushService);
        const sItem = changed.variants[0].inventoryItemId; // talla S: 3 en Almacén Central
        const adjustS = (delta: number, reason = 'received') =>
          a.agent.post(`${t}/inventory/adjustments`).send({ locationId: central.id, reason, changes: [{ inventoryItemId: sItem, delta }] }).expect(200);
        const lastPushStatus = async () =>
          (await a.agent.get(`${t}/inventory/adjustments?inventoryItemId=${sItem}`).expect(200)).body.items[0].shopify;

        await adjustS(5); // 3 -> 8
        expect(stockPushes).toHaveLength(0); // queda en la cola (outbox), aún no se envió
        expect(await lastPushStatus()).toMatchObject({ status: 'pending' });
        expect(await pusher.processDue()).toBe(1);
        expect(stockPushes[0]).toEqual({
          key: expect.stringMatching(/^erp-stock-push-\d+$/),
          input: {
            name: 'available',
            reason: 'received',
            referenceDocumentUri: expect.stringMatching(/^gid:\/\/erp\/InventoryAdjustment\/\d+$/),
            // Diferencia (no el total) y sin comparar: no se pisan ventas hechas en Shopify mientras tanto.
            changes: [{ delta: 5, inventoryItemId: gid('InventoryItem', 1), locationId: gid('Location', 1), changeFromQuantity: null }],
          },
        });
        expect(await lastPushStatus()).toEqual({ status: 'done', message: null });
        expect(await pusher.processDue()).toBe(0); // nunca se envía dos veces

        // Regla de la bodega para esa tienda: publicar el 50 %. De 8 a 10 lo publicado pasa de 4 a 5: se envía +1.
        await a.agent
          .put(`${t}/locations/${central.id}/shops`)
          .send({ shops: [{ shopId: shop.id, stockSyncMode: 'PERCENTAGE', stockPercentage: 50 }] })
          .expect(200);
        await adjustS(2);
        await pusher.processDue();
        expect(stockPushes[1]).toMatchObject({ input: { changes: [{ delta: 1 }] } });
        await adjustS(1); // 10 -> 11: con 50 % sigue en 5, no hay nada que enviar
        expect(await lastPushStatus()).toBeNull();
        expect(await pusher.processDue()).toBe(0);

        // Si Shopify rechaza: se reintenta solo; agotados los reintentos queda en error y se reintenta a mano.
        await a.agent
          .put(`${t}/locations/${central.id}/shops`)
          .send({ shops: [{ shopId: shop.id, stockSyncMode: 'MIRROR' }] })
          .expect(200);
        failStockPushes = true;
        await adjustS(-2, 'damaged');
        await pusher.processDue();
        expect(await lastPushStatus()).toEqual({ status: 'pending', message: 'Shopify: Ubicación inactiva' });
        await app.get<Database>(DB).update(shopifyStockPushes).set({ attempts: 6, nextAttemptAt: new Date() }).where(eq(shopifyStockPushes.status, 'pending'));
        await pusher.processDue();
        expect(await lastPushStatus()).toMatchObject({ status: 'error' });

        // Página de sincronización: el envío con error aparece con su producto, la bodega y el mensaje.
        const overview = (await a.agent.get(`${t}/sync`).expect(200)).body;
        expect(overview.shops).toEqual([expect.objectContaining({ id: shop.id, handle: shop.handle, connected: true, lastSync: null })]); // aún no se revisó
        expect(overview.queues.find((q: { kind: string }) => q.kind === 'stock')).toMatchObject({ failed: 1, retrying: 0, pending: 0 });
        expect(overview.queues.map((q: { kind: string }) => q.kind)).toEqual(['product', 'stock', 'collection', 'customer', 'company', 'segment']);
        expect(overview.issuesTotal).toBe(1);
        const [issue] = overview.issues;
        expect(issue).toMatchObject({
          kind: 'stock',
          status: 'failed',
          message: 'Shopify: Ubicación inactiva',
          attempts: 7,
          nextAttemptAt: null,
          shop: { id: shop.id },
          entity: { id: poleraId, deleted: false, detail: expect.stringContaining('Almacén Central · -2') },
        });
        expect((await a.agent.get(`${t}/sync?shop=${shop.handle}`).expect(200)).body.issuesTotal).toBe(1);
        await a.agent.get(`${t}/sync?shop=no-existe`).expect(404);
        // Otra empresa no lo ve ni lo puede tocar.
        expect((await b.agent.get(`/tenants/${b.slug}/sync`).expect(200)).body).toMatchObject({ issues: [], issuesTotal: 0 });
        await b.agent.post(`/tenants/${b.slug}/sync/issues/stock/${issue.id}/retry`).expect(404);
        await a.agent.post(`${t}/sync/issues/bogus/${issue.id}/retry`).expect(400);
        // Descartar: deja de figurar; ya no se puede descartar otra vez.
        expect((await a.agent.post(`${t}/sync/issues/stock/${issue.id}/discard`).expect(200)).body).toEqual({ affected: 1 });
        expect(await lastPushStatus()).toMatchObject({ status: 'skipped' });
        expect((await a.agent.get(`${t}/sync`).expect(200)).body.issuesTotal).toBe(0);
        await a.agent.post(`${t}/sync/issues/stock/${issue.id}/discard`).expect(409);
        // Vuelve a error (como si se hubiera agotado) y se reintenta con "Reintentar todos" de la página.
        await app.get<Database>(DB).update(shopifyStockPushes).set({ status: 'error' }).where(eq(shopifyStockPushes.id, issue.id));
        expect((await a.agent.post(`${t}/sync/retry`).send({ kind: 'stock' }).expect(200)).body).toEqual({ affected: 1 });
        expect(await lastPushStatus()).toMatchObject({ status: 'pending' });
        expect((await app.get<Database>(DB).select().from(shopifyStockPushes).where(eq(shopifyStockPushes.id, issue.id)))[0]).toMatchObject({ attempts: 0, lastError: null });
        const audits = await app.get<Database>(DB).select().from(auditLogs).where(eq(auditLogs.entityType, 'ShopifyPush')).orderBy(auditLogs.id);
        expect(audits.map((x) => x.action)).toEqual(['DISCARD', 'RETRY']);
        await app.get<Database>(DB).update(shopifyStockPushes).set({ status: 'error', attempts: 6 }).where(eq(shopifyStockPushes.id, issue.id));
        failStockPushes = false;
        expect((await a.agent.post(`${t}/inventory/shopify-pushes/retry`).expect(200)).body).toEqual({ retried: 1 });
        await pusher.processDue();
        expect(await lastPushStatus()).toEqual({ status: 'done', message: null });
        const [failed, retried] = stockPushes.slice(-2);
        expect(retried.key).toBe(failed.key); // misma clave de idempotencia: Shopify lo aplica una sola vez
        expect(retried).toMatchObject({ input: { reason: 'damaged', changes: [{ delta: -2 }] } });

        // Un producto que aún no está en Shopify no se envía.
        const localStocked = (
          await a.agent
            .post(`${t}/products`)
            .send({ title: 'Solo ERP con stock', variants: [{ optionValues: [], price: '1', quantities: [{ locationId: central.id, quantity: 4 }] }] })
            .expect(201)
        ).body;
        const localKardex = (await a.agent.get(`${t}/inventory/adjustments?inventoryItemId=${localStocked.variants[0].inventoryItemId}`).expect(200)).body;
        expect(localKardex.items[0].shopify).toBeNull();
        expect(await pusher.processDue()).toBe(0);
        // Otra empresa no puede reintentar los envíos de A (solo ve los suyos).
        expect((await b.agent.post(`/tenants/${b.slug}/inventory/shopify-pushes/retry`).expect(200)).body).toEqual({ retried: 0 });

        // ---------- ERP -> Shopify: los cambios del producto se envían a su tienda ----------
        const productPusher = app.get(ShopifyProductPushService);
        expect(await productPusher.processDue()).toBe(0); // lo que vino de Shopify (importación) no vuelve
        const before = (await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body;
        expect(before.shopify).toEqual([{ shopId: shop.id, shopName: 'Tienda Importar', status: 'done', message: null, pushedAt: null }]);
        const sVariant = before.variants[0];
        const editPolera = (body: Record<string, unknown>) =>
          a.agent.put(`${t}/products/${poleraId}`).send({
            title: before.title,
            status: 'ACTIVE',
            categoryId: before.category.id,
            ...body,
          });
        // Nueva descripción y una talla nueva (L) con 4 unidades en Almacén Central.
        const firstSave = (await editPolera({
          description: '<p>Nueva descripción</p>',
          options: [{ name: 'Talla', values: ['S', 'L'] }],
          variants: [
            { id: sVariant.id, optionValues: ['S'], sku: 'IMP-POL-S', price: '59.90' },
            { optionValues: ['L'], sku: 'IMP-POL-L', price: '59.90', quantities: [{ locationId: central.id, quantity: 4 }] },
          ],
        }).expect(200)).body;
        // Dos guardados seguidos se envían una vez (con el último estado).
        const edited = (await editPolera({
          description: '<p>Nueva descripción</p>',
          vendor: 'Yisus Lab',
          options: [{ name: 'Talla', values: ['S', 'L'] }],
          variants: [
            { id: sVariant.id, optionValues: ['S'], sku: 'IMP-POL-S', price: '59.90' },
            { id: firstSave.variants[1].id, optionValues: ['L'], sku: 'IMP-POL-L', price: '59.90' },
          ],
        }).expect(200)).body;
        expect(edited.shopify).toMatchObject([{ status: 'pending' }]);
        expect(productPushes).toHaveLength(0); // en la cola, aún no se envió
        expect(await productPusher.processDue()).toBe(1);
        expect(productPushes).toHaveLength(1);
        const sent = productPushes[0];
        expect(sent.identifier).toEqual({ id: gid('Product', 1) });
        expect(sent.input).toMatchObject({
          title: 'Polera Pro',
          descriptionHtml: '<p>Nueva descripción</p>',
          vendor: 'Yisus Lab',
          status: 'ACTIVE',
          category: 'gid://shopify/TaxonomyCategory/sg-4-17-2-17',
          handle: 'polera-shopify',
          productOptions: [{ name: 'Talla', position: 1, values: [{ name: 'S' }, { name: 'L' }] }],
          // Sin tocar las colecciones en el ERP se envían las manuales que ya tenía (la automática no).
          collections: [gid('Collection', 1)],
        });
        // La variante existente va con su id; la nueva sin id (Shopify la crea) y con su stock inicial.
        expect(sent.input.variants[0]).toMatchObject({ id: gid('ProductVariant', 1), price: '59.90', sku: 'IMP-POL-S', optionValues: [{ optionName: 'Talla', name: 'S' }] });
        expect(sent.input.variants[0]).not.toHaveProperty('inventoryQuantities');
        expect(sent.input.variants[1]).not.toHaveProperty('id');
        expect(sent.input.variants[1].inventoryQuantities).toEqual(
          expect.arrayContaining([{ locationId: gid('Location', 1), name: 'available', quantity: 4 }]),
        );
        const pushed = (await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body;
        expect(pushed.shopify).toMatchObject([{ status: 'done', message: null, pushedAt: expect.any(String) }]);
        expect(await productPusher.processDue()).toBe(0); // nada más que enviar
        // La variante creada en Shopify quedó vinculada: su stock ya se envía por la cola de stock.
        const lItem = pushed.variants[1].inventoryItemId;
        await a.agent.post(`${t}/inventory/adjustments`).send({ locationId: central.id, reason: 'received', changes: [{ inventoryItemId: lItem, delta: 1 }] }).expect(200);
        await pusher.processDue();
        expect(stockPushes.at(-1)).toMatchObject({ input: { changes: [{ delta: 1, inventoryItemId: gid('InventoryItem', 101) }] } });
        // Reimportar después del envío: el producto figura sin cambios (no pisa lo enviado).
        expect((await a.agent.post(importUrl).expect(200)).body.products).toMatchObject({ updated: 0, unchanged: 2 });

        // Colecciones desde la ficha: una nueva (se crea en Shopify al enviar); la automática no se elige a mano.
        const collectionList = (await a.agent.get(`${t}/collections/options`).expect(200)).body as { id: number; title: string; type: string }[];
        expect(collectionList.map((c) => [c.title, c.type])).toEqual([['Automated Collection', 'SMART'], ['Hydrogen', 'MANUAL']]);
        const hydrogen = collectionList.find((c) => c.title === 'Hydrogen')!;
        const smart = collectionList.find((c) => c.type === 'SMART')!;
        const verano = (await a.agent.post(`${t}/collections`).send({ title: ' Verano 2027 ' }).expect(201)).body;
        expect(verano).toMatchObject({ title: 'Verano 2027', handle: 'verano-2027', type: 'MANUAL' });
        await a.agent.post(`${t}/collections`).send({ title: '' }).expect(400);
        const withVariants = {
          options: [{ name: 'Talla', values: ['S', 'L'] }],
          variants: pushed.variants.map((v: { id: number; optionValues: string[]; sku: string }) => ({ id: v.id, optionValues: v.optionValues, sku: v.sku, price: '59.90' })),
        };
        await editPolera({ ...withVariants, collectionIds: [smart.id] }).expect(400);
        const inCollections = (await editPolera({ ...withVariants, description: '<p>Nueva descripción</p>', vendor: 'Yisus Lab', collectionIds: [verano.id, hydrogen.id] }).expect(200)).body;
        // La automática se conserva aunque no se envíe.
        expect(inCollections.collections.map((c: { title: string }) => c.title)).toEqual(['Automated Collection', 'Hydrogen', 'Verano 2027']);
        await productPusher.processDue();
        expect(collectionCreates).toMatchObject([
          { title: 'Verano 2027', handle: 'verano-2027', sources: [{ source: { targetType: 'PRODUCTS', inclusion: { conditions: [], selections: [{ productId: gid('Product', 1) }] } } }] },
        ]);
        expect(productPushes.at(-1)!.input.collections).toEqual([gid('Collection', 1), gid('Collection', 50)]);
        await editPolera({ ...withVariants, collectionIds: [verano.id] }).expect(200);
        await productPusher.processDue();
        expect(collectionCreates).toHaveLength(1); // ya está vinculada: no se vuelve a crear
        expect(productPushes.at(-1)!.input.collections).toEqual([gid('Collection', 50)]);
        await b.agent.get(`/tenants/${b.slug}/collections/options`).expect(200).expect([]);

        // Error de Shopify: se reintenta; desde la ficha se puede volver a enviar. Las acciones en bloque también se envían.
        failProductPushes = true;
        await a.agent.post(`${t}/products/bulk`).send({ action: 'draft', ids: [poleraId] }).expect(200);
        await productPusher.processDue();
        expect((await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body.shopify).toMatchObject([
          { status: 'pending', message: 'Shopify: Handle ya en uso' },
        ]);
        failProductPushes = false;
        expect((await a.agent.post(`${t}/products/${poleraId}/shopify-push`).expect(200)).body).toEqual({ queued: 1 });
        await productPusher.processDue();
        expect(productPushes.at(-1)!.input).toMatchObject({ status: 'DRAFT' });
        expect((await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body.shopify).toMatchObject([{ status: 'done' }]);
        // Otra empresa no puede reenviar productos de A.
        await b.agent.post(`/tenants/${b.slug}/products/${poleraId}/shopify-push`).expect(404);

        // ---------- Shopify -> ERP sin importar todo: revisión periódica y "Traer de Shopify" ----------
        const poller = app.get(ShopifyPollService);
        const tazaId = list.items.find((p: { title: string }) => p.title === 'Taza').id;
        const sAvailable = async () =>
          (await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body.variants.find((v: { sku: string }) => v.sku === 'IMP-POL-S').levels
            .find((l: { locationId: number }) => l.locationId === central.id)?.available ?? 0;
        // En Shopify: renombran la taza y la agregan a Hydrogen; se venden 2 tallas S.
        Object.assign(taza, { title: 'Taza Grande', updatedAt: '2026-12-01T10:00:00Z' });
        shopifyCollections.find((c) => c.title === 'Hydrogen')!.products.push(taza.id);
        const sBefore = await sAvailable();
        levels[gid('Location', 1)][gid('InventoryItem', 1)] = sBefore - 2;
        // Y en el ERP alguien edita la polera, pero su envío aún no sale: manda el ERP (no se pisa).
        Object.assign(polera, { title: 'Polera editada en Shopify', updatedAt: '2026-12-01T11:00:00Z' });
        await a.agent.post(`${t}/products/bulk`).send({ action: 'activate', ids: [poleraId] }).expect(200);

        expect(await poller.pollNow(shop.id)).toBe(true);
        const tazaPolled = (await a.agent.get(`${t}/products/${tazaId}`).expect(200)).body;
        expect(tazaPolled.title).toBe('Taza Grande');
        expect(tazaPolled.collections.map((c: { title: string }) => c.title)).toEqual(['Automated Collection', 'Hydrogen']);
        expect(await sAvailable()).toBe(sBefore - 2);
        const sKardex = (await a.agent.get(`${t}/inventory/adjustments?inventoryItemId=${sItem}`).expect(200)).body.items[0];
        expect(sKardex).toMatchObject({ source: 'SHOPIFY', delta: -2, shopify: null }); // lo que vino de Shopify no vuelve
        expect((await a.agent.get(`${t}/products/${poleraId}`).expect(200)).body.title).toBe('Polera Pro'); // cambio del ERP sin enviar: se conserva
        const shopsList = (await a.agent.get(`${t}/shops`).expect(200)).body.items;
        expect(shopsList.find((x: { id: number }) => x.id === shop.id).shopify.lastSync).toMatchObject({
          at: expect.any(String),
          error: null,
          result: { products: 1, stock: 1, failed: 0 },
        });
        await productPusher.processDue(); // ahora sí se envía la polera (el ERP manda)
        expect(productPushes.at(-1)!.input).toMatchObject({ title: 'Polera Pro', status: 'ACTIVE' });

        // Botón "Sincronizar": lo mismo que la revisión periódica, al instante.
        levels[gid('Location', 1)][gid('InventoryItem', 1)] = sBefore - 3;
        const synced = (await a.agent.post(`${t}/shops/${shop.id}/shopify/sync`).expect(200)).body;
        expect(synced).toMatchObject({ at: expect.any(String), error: null, result: { failed: 0 } });
        expect(synced.result.stock).toBeGreaterThanOrEqual(1);
        expect(await sAvailable()).toBe(sBefore - 3);
        await b.agent.post(`/tenants/${b.slug}/shops/${shop.id}/shopify/sync`).expect(404); // otra empresa

        // "Traer de Shopify" desde la ficha: al instante, sin esperar la revisión periódica.
        Object.assign(taza, { vendor: 'Otra Marca', updatedAt: '2026-12-02T10:00:00Z' });
        levels[gid('Location', 2)][gid('InventoryItem', 3)] = 9; // Bodega Lima: 7 -> 9
        const pull = (await a.agent.post(`${t}/shops/${shop.id}/shopify/products/${tazaId}/pull`).expect(200)).body;
        // Avisa lo omitido (su categoría no está en la taxonomía cargada), como la importación.
        expect(pull).toEqual({ stock: { adjusted: 1 }, warnings: [{ product: 'Taza Grande', message: expect.stringMatching(/categoría/) }] });
        const tazaPulled = (await a.agent.get(`${t}/products/${tazaId}`).expect(200)).body;
        expect(tazaPulled.vendor).toBe('Otra Marca');
        expect(tazaPulled.variants[0].levels).toEqual(expect.arrayContaining([{ locationId: lima.id, available: 9 }]));
        expect(await productPusher.processDue()).toBe(0); // traer de Shopify no genera envíos de vuelta
        await a.agent.post(`${t}/shops/${shop.id}/shopify/products/${localStocked.id}/pull`).expect(404); // no está en la tienda
        await b.agent.post(`/tenants/${b.slug}/shops/${shop.id}/shopify/products/${tazaId}/pull`).expect(404);

        // ---------- Colecciones: condiciones, envío a la tienda y eliminación ----------
        const collectionPusher = app.get(ShopifyCollectionPushService);
        const detailOf = async (id: number) => (await a.agent.get(`${t}/collections/${id}`).expect(200)).body;
        // La automática llegó con su condición de Shopify y está en la tienda.
        expect(await detailOf(smart.id)).toMatchObject({
          type: 'SMART',
          conditions: [{ field: 'VARIANT_PRICE', relation: 'GREATER_THAN', values: ['20'] }],
          shopifyManaged: false,
          productsCount: 2,
          shopify: [{ shopName: 'Tienda Importar', status: 'done' }],
        });
        const ropa = (
          await a.agent
            .post(`${t}/collections`)
            .send({
              title: 'Ropa Yisus',
              conditions: [{ field: 'PRODUCT_TITLE', relation: 'STARTS_WITH', values: ['polera'] }],
              productIds: [tazaId],
              shopIds: [shop.id],
              sortOrder: 'PRICE_ASC',
            })
            .expect(201)
        ).body;
        expect(ropa).toMatchObject({ type: 'SMART', productsCount: 2, productIds: [tazaId], shopify: [{ status: 'pending' }] });
        expect(await collectionPusher.processDue()).toBeGreaterThan(0);
        expect(collectionCreates.at(-1)).toMatchObject({
          title: 'Ropa Yisus',
          sortOrder: 'PRICE_ASC',
          sources: [
            {
              source: {
                inclusion: {
                  matchType: 'ALL',
                  conditions: [{ productTitle: { relation: 'STARTS_WITH', values: ['polera'], matchType: 'ANY' } }],
                  selections: [{ productId: gid('Product', 2) }],
                },
              },
            },
          ],
        });
        expect((await detailOf(ropa.id)).shopify).toMatchObject([{ status: 'done', message: null }]);
        // Cambiar la condición de la automática: se quita la que tenía y se crea la nueva, en una sola llamada.
        const smartDetail = await detailOf(smart.id);
        const save = (id: number, body: Record<string, unknown>) => a.agent.put(`${t}/collections/${id}`).send(body);
        const under = { title: smartDetail.title, conditions: [{ field: 'VARIANT_PRICE', relation: 'LESS_THAN', values: ['55'] }] };
        const smartSaved = (await save(smart.id, { ...under, version: smartDetail.version }).expect(200)).body;
        expect(smartSaved.productsCount).toBe(2); // sale la polera (59.90); quedan la taza y el que solo está en el ERP
        await save(smart.id, { ...under, version: smartDetail.version }).expect(409); // versión vieja
        collectionUpdates.length = 0;
        await collectionPusher.processDue();
        expect(collectionUpdates[0]).toMatchObject({
          id: gid('Collection', 2),
          sourcesToUpdate: [
            {
              condition: {
                id: gid('CollectionConditionsSource', 2),
                inclusion: { conditionsToDelete: ['cond-1'], conditionsToCreate: [{ variantPrice: { relation: 'LESS_THAN', value: { amount: '55', currencyCode: 'PEN' } } }] },
              },
            },
          ],
        });
        expect(collectionUpdates[1]).toMatchObject({ title: 'Automated Collection', handle: 'automated-collection', redirectNewHandle: true });
        // La revisión periódica no relee lo que el propio ERP acaba de enviar...
        const smartNode = shopifyCollections.find((c) => c.id === gid('Collection', 2))!;
        await poller.pollNow(shop.id);
        expect((await detailOf(smart.id)).conditions).toMatchObject([{ relation: 'LESS_THAN' }]);
        // ...pero sí lo que cambia después en Shopify: datos, imagen y algo que el ERP no edita (dos fuentes).
        const downloads = imageDownloads;
        Object.assign(smartNode, {
          title: 'Automática Pro',
          updatedAt: '2026-12-05T10:00:00Z',
          seo: { title: 'SEO', description: null },
          image: { url: 'https://cdn.shopify.com/s/files/coleccion.png', altText: null },
          sources: [source(2, [overPrice]), source(3, [])],
        });
        const reads = collectionReads;
        await poller.pollNow(shop.id);
        expect(collectionReads).toBeGreaterThan(reads);
        const managed = await detailOf(smart.id);
        expect(managed).toMatchObject({ title: 'Automática Pro', seoTitle: 'SEO', shopifyManaged: true, productsCount: 2, image: { mimeType: 'image/png' } });
        expect(imageDownloads).toBe(downloads + 1);
        // Los demás datos sí se editan; sus productos se conservan.
        expect((await save(smart.id, { title: 'Rechazada', imageId: managed.image.id, version: managed.version }).expect(200)).body).toMatchObject({ productsCount: 2, shopifyManaged: true });
        await collectionPusher.processDue();
        expect((await detailOf(smart.id)).shopify).toMatchObject([{ status: 'pending', message: 'Shopify: Título no permitido' }]);
        // Con un cambio sin entregar, la importación no lo pisa.
        await a.agent.post(importUrl).expect(200);
        expect((await detailOf(smart.id)).title).toBe('Rechazada');
        // Eliminar: también en Shopify, y la importación no la vuelve a crear.
        await a.agent.delete(`${t}/collections/${ropa.id}`).expect(204);
        await a.agent.post(importUrl).expect(200);
        await a.agent.get(`${t}/collections/${ropa.id}`).expect(404);
        expect((await a.agent.get(`${t}/collections?q=ropa`).expect(200)).body.total).toBe(0);
        await collectionPusher.processDue();
        expect(collectionDeletes).toEqual([gid('Collection', 51)]);
        // Otra empresa no las ve ni las toca.
        await b.agent.get(`/tenants/${b.slug}/collections/${hydrogen.id}`).expect(404);
        await b.agent.put(`/tenants/${b.slug}/collections/${hydrogen.id}`).send({ title: 'X' }).expect(404);
        await b.agent.delete(`/tenants/${b.slug}/collections/${hydrogen.id}`).expect(404);
        await b.agent.post(`/tenants/${b.slug}/collections`).send({ title: 'X', productIds: [tazaId] }).expect(400);
        await b.agent.post(`/tenants/${b.slug}/collections`).send({ title: 'X', shopIds: [shop.id] }).expect(400);

        // Otra empresa no puede importar la tienda de A.
        await b.agent.post(`/tenants/${b.slug}/shops/${shop.id}/shopify/import`).expect(404);
        // Desconectada no se importa.
        await a.agent.delete(`${t}/shops/${shop.id}/shopify`).expect(200);
        await a.agent.post(importUrl).expect(409);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('clientes: importar y sincronizar desde Shopify, crear, editar y eliminar (también en la tienda), aislados por empresa', async () => {
      const a = await registerCompany('Empresa Clientes E2E');
      const b = await registerCompany('Otra Empresa Clientes E2E');
      const t = `/tenants/${a.slug}`;
      const domain = `e2e-clientes-${Date.now()}.myshopify.com`;
      const gid = (type: string, n: number) => `gid://shopify/${type}/${n}`;
      const page = <T,>(nodes: T[]) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes });
      const scopes = 'write_products,write_inventory,read_locations,write_files,write_publications,write_customers,read_store_credit_accounts,read_reports,write_marketing_events,write_discounts';

      // Shopify B2B: Karine es contacto principal de Snowdevil y puede "Ordering only" en su sede. Y tiene crédito.
      const hq: Record<string, any> = {
        id: gid('CompanyLocation', 1), name: 'Snowdevil HQ', externalId: null, phone: '+16135550100', locale: 'en', note: null, currency: 'CAD',
        createdAt: '2026-11-27T09:04:00Z', updatedAt: '2026-11-27T09:04:00Z',
        billingAddress: { recipient: null, firstName: null, lastName: null, companyName: 'Snowdevil', address1: '151 O’Connor St', address2: null, city: 'Ottawa', province: 'Ontario', zoneCode: 'ON', zip: 'K2P 2L8', countryCode: 'CA', phone: null },
        shippingAddress: null,
        ordersCount: { count: 2 }, totalSpent: { amount: '150.0' }, taxSettings: { taxRegistrationId: '1234567', taxExempt: false },
        buyerExperienceConfiguration: { checkoutToDraft: false, editableShippingAddress: false, paymentTermsTemplate: { id: 'gid://shopify/PaymentTermsTemplate/4' } },
      };
      type RLoc = Record<string, any>;
      type RContact = { id: string; customerId: string; title: string | null; roles: { id: string; roleId: string; locationId: string }[] };
      type RCompany = { id: string; name: string; externalId: string | null; note: string | null; customerSince: string; createdAt: string; updatedAt: string; mainContact: { id: string } | null; ordersCount: { count: number }; totalSpent: { amount: string; currencyCode: string }; locations: RLoc[]; contacts: RContact[] };
      // Shopify B2B en la tienda: de aquí salen la importación de empresas y las empresas de cada cliente.
      const roleNames: Record<string, string> = { [gid('CompanyContactRole', 1)]: 'Ordering only', [gid('CompanyContactRole', 2)]: 'Location admin' };
      const remoteCompanies: RCompany[] = [
        {
          id: gid('Company', 1), name: 'Snowdevil', externalId: null, note: null, customerSince: '2026-11-27T09:04:00Z', createdAt: '2026-11-27T09:04:00Z', updatedAt: '2026-12-01T10:00:00Z',
          mainContact: { id: gid('CompanyContact', 1) }, ordersCount: { count: 2 }, totalSpent: { amount: '150.0', currencyCode: 'CAD' }, locations: [hq],
          contacts: [{ id: gid('CompanyContact', 1), customerId: gid('Customer', 1), title: 'Compras', roles: [{ id: gid('CompanyContactRoleAssignment', 1), roleId: gid('CompanyContactRole', 1), locationId: hq.id }] }],
        },
      ];
      const snowdevil = remoteCompanies[0];
      const companyFields = ({ locations: _l, contacts: _c, ...c }: RCompany) => c;
      const roleNodes = (m: RContact, loc: (id: string) => unknown) =>
        page(m.roles.map((r) => ({ id: r.id, role: { id: r.roleId, name: roleNames[r.roleId] }, companyLocation: loc(r.locationId) })));
      const companyNode = (c: RCompany) => ({
        ...companyFields(c),
        locations: page(c.locations),
        contacts: page(c.contacts.map((m) => ({ id: m.id, title: m.title, locale: 'en', createdAt: c.createdAt, updatedAt: c.updatedAt, customer: { id: m.customerId }, roleAssignments: roleNodes(m, (id) => ({ id })) }))),
      });
      /** Empresas del cliente (Customer.companyContactProfiles). */
      const profilesOf = (customerId: string) =>
        remoteCompanies.flatMap((c) =>
          c.contacts
            .filter((m) => m.customerId === customerId)
            .map((m) => ({ id: m.id, title: m.title, locale: 'en', createdAt: c.createdAt, updatedAt: c.updatedAt, company: companyFields(c), roleAssignments: roleNodes(m, (id) => c.locations.find((l) => l.id === id)) })),
        );
      const companyOfLocation = (id: string) => remoteCompanies.find((c) => c.locations.some((l) => l.id === id))!;
      const companyOfContact = (id: string) => remoteCompanies.find((c) => c.contacts.some((m) => m.id === id))!;
      const credit: Record<string, unknown[]> = { [gid('Customer', 1)]: [{ id: gid('StoreCreditAccount', 1), createdAt: '2026-11-27T09:04:00Z', balance: { amount: '25.0', currencyCode: 'PEN' } }] };

      type Address = { id: string; firstName: string | null; lastName: string | null; company: string | null; address1: string | null; address2: string | null; city: string | null; province: string | null; provinceCode: string | null; country: string | null; countryCodeV2: string | null; zip: string | null; phone: string | null };
      type Remote = { id: string; firstName: string | null; lastName: string | null; email: string | null; phone: string | null; note: string | null; tags: string[]; orders: number; spent: string; updatedAt: string; emailState: string; smsState: string; addresses: Address[]; defaultId: string | null };
      let seq = 100;
      // Segmentos de la tienda (los que Shopify crea por defecto).
      const seg = (n: number, name: string, query: string) => ({ id: gid('Segment', n), name, query, creationDate: '2026-11-27T10:00:00Z', lastEditDate: '2026-11-27T10:00:00Z' });
      const remoteSegments = [
        seg(1, 'Customers who have purchased at least once', 'number_of_orders >= 1'),
        seg(2, 'Abandoned checkouts in the last 30 days', 'abandoned_checkout_date >= -30d'),
        seg(3, "Customers who haven't purchased", 'number_of_orders = 0'),
      ];
      const later = () => new Date(Date.now() + 1000).toISOString();
      const address = (city: string, country: string, extra: Partial<Address> = {}): Address => ({
        id: gid('MailingAddress', ++seq), firstName: null, lastName: null, company: null, address1: 'Calle 1', address2: null, city, province: null, provinceCode: null, country: null, countryCodeV2: country, zip: null, phone: null, ...extra,
      });
      const ottawa = address('Ottawa', 'CA');
      const remote: Remote[] = [
        { id: gid('Customer', 1), firstName: 'Karine', lastName: 'Ruby', email: 'karine@example.com', phone: null, note: null, tags: ['VIP'], orders: 3, spent: '120.50', updatedAt: '2026-12-01T10:00:00Z', emailState: 'SUBSCRIBED', smsState: 'NEVER_SUBSCRIBED', addresses: [ottawa], defaultId: ottawa.id },
        { id: gid('Customer', 2), firstName: 'Ayumu', lastName: 'Hirano', email: null, phone: '+81312345678', note: null, tags: [], orders: 0, spent: '0.0', updatedAt: '2026-12-01T10:00:00Z', emailState: 'NOT_SUBSCRIBED', smsState: 'NEVER_SUBSCRIBED', addresses: [], defaultId: null },
      ];
      const node = (c: Remote) => ({
        id: c.id, legacyResourceId: c.id.split('/').pop(), firstName: c.firstName, lastName: c.lastName,
        displayName: [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone || '', locale: 'es', note: c.note, tags: c.tags,
        state: 'DISABLED', verifiedEmail: true, taxExempt: false, taxExemptions: [], numberOfOrders: String(c.orders),
        amountSpent: { amount: c.spent, currencyCode: 'PEN' }, createdAt: '2025-03-01T10:00:00Z', updatedAt: c.updatedAt,
        defaultEmailAddress: c.email ? { emailAddress: c.email, marketingState: c.emailState, marketingOptInLevel: 'SINGLE_OPT_IN', marketingUpdatedAt: null } : null,
        defaultPhoneNumber: c.phone ? { phoneNumber: c.phone, smsMarketingConsent: { state: c.smsState, optInLevel: 'SINGLE_OPT_IN', collectedFrom: 'OTHER', updatedAt: null } } : null,
        defaultAddress: c.defaultId ? { id: c.defaultId } : null,
        addressesV2: { nodes: c.addresses },
        companyContactProfiles: profilesOf(c.id),
        storeCreditAccounts: { nodes: credit[c.id] ?? [] },
      });
      const find = (id: string) => remote.find((c) => c.id === id);
      // Cada cambio en la tienda queda con la hora actual (la sincronización busca desde la última revisión).
      const touch = (c: Remote) => (c.updatedAt = new Date(Math.max(Date.now(), Date.parse(c.updatedAt) + 1000)).toISOString());
      const mutations: { name: string; variables: Record<string, unknown> }[] = [];

      // ---------- descuentos en Shopify ----------
      type DNode = { id: string; discount: Record<string, any> };
      const discountNode = (n: number, i: Record<string, any>): DNode => ({
        id: gid('DiscountCodeNode', n),
        discount: {
          __typename: 'DiscountCodeBasic', title: i.title, status: 'ACTIVE', summary: 'Resumen', startsAt: i.startsAt, endsAt: i.endsAt ?? null,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), asyncUsageCount: 0, discountClasses: ['ORDER'], tags: i.tags ?? [],
          combinesWith: i.combinesWith, context: { __typename: 'DiscountBuyerSelectionAll' }, codes: { nodes: [{ code: i.code }] }, codesCount: { count: 1 },
          usageLimit: i.usageLimit ?? null, appliesOncePerCustomer: i.appliesOncePerCustomer ?? false, totalSales: null,
          minimumRequirement: i.minimumRequirement?.subtotal?.greaterThanOrEqualToSubtotal
            ? { __typename: 'DiscountMinimumSubtotal', greaterThanOrEqualToSubtotal: { amount: i.minimumRequirement.subtotal.greaterThanOrEqualToSubtotal } }
            : null,
          customerGets: {
            appliesOnOneTimePurchase: true, appliesOnSubscription: false, items: { __typename: 'AllDiscountItems', allItems: true },
            value: i.customerGets.value.percentage != null
              ? { __typename: 'DiscountPercentage', percentage: i.customerGets.value.percentage }
              : { __typename: 'DiscountAmount', amount: { amount: i.customerGets.value.discountAmount.amount }, appliesOnEachItem: false },
          },
        },
      });
      // Pedidos de Shopify (con la forma de la consulta OrderDetail; la lista lee los mismos campos).
      const remoteOrder = (n: number, orderName: string, financial: string) => ({
        id: gid('Order', n), legacyResourceId: String(n), name: orderName, createdAt: new Date(Date.now() - n).toISOString(), closed: false, cancelledAt: null as string | null, cancelReason: null as string | null,
        test: false, displayFinancialStatus: financial, displayFulfillmentStatus: 'UNFULFILLED', returnStatus: 'NO_RETURN', tags: [] as string[], currentSubtotalLineItemsQuantity: 1,
        totalPriceSet: { shopMoney: { amount: '40.0', currencyCode: 'PEN' } }, customer: { id: gid('Customer', 800), displayName: 'Ana Pérez', email: 'ana@example.com', phone: null, numberOfOrders: '2' },
        channelInformation: null, app: { name: 'Draft Orders' }, email: 'ana@example.com', phone: null, note: null as string | null, canMarkAsPaid: financial !== 'PAID', discountCodes: [],
        paymentGatewayNames: ['manual'], shippingAddress: { formatted: ['Ana Pérez', 'Av. Larco 1', 'Lima', 'Perú'] }, billingAddress: null, shippingLine: null,
        subtotalPriceSet: { shopMoney: { amount: '40.0' } }, totalDiscountsSet: { shopMoney: { amount: '0.0' } }, totalShippingPriceSet: { shopMoney: { amount: '0.0' } },
        totalTaxSet: { shopMoney: { amount: '0.0' } }, totalReceivedSet: { shopMoney: { amount: financial === 'PAID' ? '40.0' : '0.0' } }, totalRefundedSet: { shopMoney: { amount: '0.0' } },
        totalOutstandingSet: { shopMoney: { amount: financial === 'PAID' ? '0.0' : '40.0' } }, risk: { recommendation: 'NONE' },
        lineItems: { nodes: [{ id: gid('LineItem', n), title: 'Tabla', variantTitle: 'S', sku: 'T-S', quantity: 1, currentQuantity: 1, unfulfilledQuantity: 1, originalUnitPriceSet: { shopMoney: { amount: '40.0' } }, discountedUnitPriceAfterAllDiscountsSet: { shopMoney: { amount: '40.0' } }, discountedTotalSet: { shopMoney: { amount: '40.0' } }, image: null, product: { legacyResourceId: '900' } }] },
        fulfillmentOrders: { nodes: [{ id: gid('FulfillmentOrder', n), status: 'OPEN', fulfillBy: null, assignedLocation: { name: 'Shop location' }, deliveryMethod: { methodType: 'SHIPPING' }, supportedActions: [{ action: 'CREATE_FULFILLMENT' }], lineItems: { nodes: [{ remainingQuantity: 1, totalQuantity: 1, lineItem: { id: gid('LineItem', n) } }] } }] },
        fulfillments: [] as Record<string, any>[],
        events: { nodes: [{ id: gid('BasicEvent', n), createdAt: new Date().toISOString(), message: 'Ana created this order for Ana Pérez from draft order <a href="x">#D1</a>.' }, { id: gid('BasicEvent', n + 1), createdAt: new Date().toISOString(), message: 'Unknown event Order#x' }] },
      });
      const remoteOrders = [remoteOrder(5001, '#1001', 'PENDING')];
      const drafts: Record<string, any>[] = [];
      const deletedDrafts: string[] = [];
      // Estado de cada borrador (por número): completado con su pedido, o borrado.
      const draftState: Record<number, { status: string; order: { legacyResourceId: string; name: string } | null; updatedAt?: string }> = {};
      const draftNode = (n: number) => {
        const i = drafts[n - 1]!;
        const st = draftState[n] ?? { status: 'OPEN', order: null };
        const lines = (i.lineItems as Record<string, any>[]).map((l) => ({
          title: l.title ?? 'Tabla', variantTitle: null, sku: null, quantity: l.quantity, custom: !l.variantId, taxable: l.taxable ?? true, requiresShipping: l.requiresShipping ?? true, weight: null,
          appliedDiscount: null, priceOverride: l.priceOverride ? { amount: l.priceOverride.amount } : null,
          variant: l.variantId ? { id: l.variantId, inventoryQuantity: 3, inventoryItem: { tracked: true }, product: { title: 'Tabla', hasOnlyDefaultVariant: true } } : null,
          originalUnitPriceSet: { presentmentMoney: { amount: l.variantId ? '40' : l.originalUnitPriceWithCurrency.amount } }, image: null,
        }));
        const total = lines.reduce((a, l) => a + Number(l.originalUnitPriceSet.presentmentMoney.amount) * l.quantity, 0) + Number(i.shippingLine?.priceWithCurrency.amount ?? 0);
        const customerId = i.purchasingEntity?.customerId;
        return {
          id: gid('DraftOrder', n), legacyResourceId: String(n), name: `#D${n}`, createdAt: '2026-12-01T10:00:00Z', updatedAt: st.updatedAt ?? `2026-12-01T10:${String(n).padStart(2, '0')}:00Z`,
          status: st.status, poNumber: null, note2: i.note || null, tags: i.tags ?? [], invoiceSentAt: null, presentmentCurrencyCode: i.presentmentCurrencyCode,
          customer: customerId ? { id: customerId, displayName: 'Ana Pérez', numberOfOrders: '2', defaultEmailAddress: { emailAddress: 'ana@example.com' }, defaultPhoneNumber: null, defaultAddress: { formatted: ['Av. Larco 1'] } } : null,
          purchasingEntity: {}, shippingAddress: null, order: st.order,
          totalPriceSet: { presentmentMoney: { amount: String(total), currencyCode: i.presentmentCurrencyCode } },
          appliedDiscount: i.appliedDiscount ? { valueType: i.appliedDiscount.valueType, value: i.appliedDiscount.value, title: i.appliedDiscount.title ?? null, description: i.appliedDiscount.description ?? '' } : null,
          shippingLine: i.shippingLine ? { title: i.shippingLine.title, originalPriceSet: { presentmentMoney: { amount: i.shippingLine.priceWithCurrency.amount } } } : null,
          lineItems: { nodes: lines },
        };
      };
      const draftNumber = (id: string) => Number(id.split('/').pop());
      const liveDraft = (n: number) => n >= 1 && n <= drafts.length && !deletedDrafts.includes(gid('DraftOrder', n));
      const discountNodes: DNode[] = [];
      const reportQueries: string[] = [];
      const realFetch = globalThis.fetch;
      vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (!url.includes('.myshopify.com')) return realFetch(input, init);
        const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (url.endsWith('/admin/oauth/access_token')) return json({ access_token: 'shpat_clientes', scope: scopes, expires_in: 86399 });
        const { query, variables } = JSON.parse(init?.body as string) as { query: string; variables: Record<string, any> };
        const name = /(?:query|mutation) (\w+)/.exec(query)?.[1] ?? '';
        if (query.trimStart().startsWith('mutation')) mutations.push({ name, variables });
        if (name === 'ImportCustomers') {
          const since = /updated_at:>'([^']+)'/.exec(variables.query ?? '')?.[1];
          // Con empresas y crédito se piden de a pocos (costo de la consulta).
          expect(variables.first).toBe(5);
          expect(query).toContain('companyContactProfiles');
          expect(query).toContain('storeCreditAccounts');
          return json({ data: { customers: page(remote.filter((c) => !since || c.updatedAt > since).map(node)) } });
        }
        if (name === 'B2bProbe') return json({ data: { companies: page([{ id: snowdevil.id }]) } });
        if (name === 'ImportCompanies') {
          const since = /updated_at:>'([^']+)'/.exec(variables.query ?? '')?.[1];
          return json({ data: { companies: page(remoteCompanies.filter((c) => !since || c.updatedAt > since).map(companyNode)) } });
        }
        // ---------- empresas: envío desde el ERP ----------
        const companyAddress = (a: Record<string, string | null>) => ({
          recipient: a.recipient ?? null, firstName: a.firstName ?? null, lastName: a.lastName ?? null, companyName: null, address1: a.address1, address2: a.address2 ?? null,
          city: a.city ?? null, province: null, zoneCode: a.zoneCode ?? null, zip: a.zip ?? null, countryCode: a.countryCode, phone: a.phone ?? null,
        });
        const newLocation = (i: Record<string, any>): RLoc => {
          const shipping = i.shippingAddress ? companyAddress(i.shippingAddress) : null;
          return {
            id: gid('CompanyLocation', ++seq), name: i.name, externalId: i.externalId ?? null, phone: i.phone ?? null, locale: 'es', note: i.note ?? null, currency: 'PEN',
            createdAt: later(), updatedAt: later(), ordersCount: { count: 0 }, totalSpent: { amount: '0.0' },
            billingAddress: i.billingSameAsShipping ? shipping : i.billingAddress ? companyAddress(i.billingAddress) : null, shippingAddress: shipping,
            taxSettings: { taxRegistrationId: i.taxRegistrationId ?? null, taxExempt: i.taxExempt ?? false },
            buyerExperienceConfiguration: {
              checkoutToDraft: i.buyerExperienceConfiguration?.checkoutToDraft ?? false,
              editableShippingAddress: i.buyerExperienceConfiguration?.editableShippingAddress ?? false,
              paymentTermsTemplate: i.buyerExperienceConfiguration?.paymentTermsTemplateId ? { id: i.buyerExperienceConfiguration.paymentTermsTemplateId } : null,
            },
          };
        };
        const ok = (field: string, payload: Record<string, unknown>) => json({ data: { [field]: { ...payload, userErrors: [] } } });
        // Descuentos: una tienda con un descuento con código; el ERP los lee y guarda directamente en Shopify.
        if (name === 'DiscountsList') return json({ data: { discountNodes: page(discountNodes) } });
        if (name === 'DiscountDetail') return json({ data: { discountNode: discountNodes.find((n) => n.id === variables.id) ?? null } });
        if (name === 'DiscountCreate') {
          const i = variables.input;
          if (i.code === 'REPETIDO') return json({ data: { result: { node: null, userErrors: [{ field: ['basicCodeDiscount', 'code'], message: 'Code must be unique. Please try a different code.' }] } } });
          const node = discountNode(++seq, i);
          discountNodes.unshift(node);
          return json({ data: { result: { node: { id: node.id }, userErrors: [] } } });
        }
        if (name === 'DiscountUpdate') {
          const n = discountNodes.find((x) => x.id === variables.id)!;
          Object.assign(n.discount, discountNode(0, variables.input).discount, { createdAt: n.discount.createdAt });
          return json({ data: { result: { node: { id: n.id }, userErrors: [] } } });
        }
        if (name === 'DiscountAction') {
          const i = discountNodes.findIndex((x) => x.id === variables.id);
          if (i < 0) return json({ data: { result: { userErrors: [{ field: ['id'], message: 'Discount does not exist' }] } } });
          if (query.includes('Delete')) discountNodes.splice(i, 1);
          else discountNodes[i]!.discount.status = query.includes('Deactivate') ? 'EXPIRED' : 'ACTIVE';
          return json({ data: { result: { userErrors: [] } } });
        }
        if (name === 'DiscountLookupProducts') {
          return json({ data: { products: { nodes: [{ id: gid('Product', 900), title: 'Tabla', featuredMedia: null, variantsCount: { count: 2 }, variants: { nodes: [{ id: gid('ProductVariant', 901), title: 'S' }, { id: gid('ProductVariant', 902), title: 'M' }] } }] } } });
        }
        // Pedidos: viven en Shopify; el ERP los lee y guarda cada cambio allí.
        const orderById = (id: string) => remoteOrders.find((o) => o.id === id);
        if (name === 'OrdersList') {
          const q: string = variables.query ?? '';
          const found = remoteOrders.filter(
            (o) => (!q.includes('status:closed') || o.closed) && (!q.includes('status:open') || !o.closed) && (!/\(([^():]+)\)$/.test(q) || o.customer?.displayName.toLowerCase().includes(/\(([^():]+)\)$/.exec(q)![1]!.toLowerCase())),
          );
          return json({ data: { orders: page(found.slice(0, variables.first)), ordersCount: { count: found.length } } });
        }
        if (name === 'OrderPendingCounts') {
          const open = remoteOrders.filter((o) => !o.closed);
          const toFulfill = open.filter((o) => ['UNFULFILLED', 'PARTIALLY_FULFILLED'].includes(o.displayFulfillmentStatus)).length;
          const unpaid = open.filter((o) => ['PENDING', 'AUTHORIZED', 'PARTIALLY_PAID', 'EXPIRED'].includes(o.displayFinancialStatus)).length;
          return json({ data: { toFulfill: { count: toFulfill }, unpaid: { count: unpaid } } });
        }
        if (name === 'OrderDetail') return json({ data: { order: orderById(variables.id) ?? null } });
        if (name === 'OrderNeighbors') return json({ data: { newer: { nodes: [] }, older: { nodes: [] } } });
        if (name === 'OrdersFulfillTime') return json({ data: { orders: { nodes: remoteOrders.map((o) => ({ createdAt: o.createdAt, fulfillments: o.fulfillments.map((f) => ({ createdAt: f.createdAt })) })) } } });
        if (name === 'OrdersShopifyql') {
          const rows = variables.query.startsWith('FROM sales')
            ? [{ hour: '2026-12-18T05:00:00Z', orders: '1', quantity_ordered: '2', sales_reversals: '0', orders__totals: '1', quantity_ordered__totals: '2', sales_reversals__totals: '0' }]
            : [{ hour: '2026-12-18T05:00:00Z', orders_fulfilled: '0', orders_delivered: '0', orders_fulfilled__totals: '0', orders_delivered__totals: '0' }];
          return json({ data: { shopifyqlQuery: { tableData: { rows }, parseErrors: [] } } });
        }
        if (name === 'OrderUpdate') {
          const o = orderById(variables.input.id)!;
          if (variables.input.email === 'rechazado@example.com') return json({ data: { result: { userErrors: [{ field: ['email'], message: 'Email is invalid' }] } } });
          Object.assign(o, { note: variables.input.note ?? o.note, tags: variables.input.tags ?? o.tags });
          return ok('result', {});
        }
        if (name === 'OrderMarkAsPaid') {
          const o = orderById(variables.input.id)!;
          if (o.displayFinancialStatus === 'PAID') return json({ data: { result: { userErrors: [{ field: ['id'], message: 'Order has already been paid' }] } } });
          Object.assign(o, { displayFinancialStatus: 'PAID', canMarkAsPaid: false });
          return ok('result', {});
        }
        if (name === 'OrderClose' || name === 'OrderOpen') {
          orderById(variables.input.id)!.closed = name === 'OrderClose';
          return ok('result', {});
        }
        if (name === 'OrderFulfill') {
          const foId = variables.fulfillment.lineItemsByFulfillmentOrder[0].fulfillmentOrderId;
          const o = remoteOrders.find((x) => x.fulfillmentOrders.nodes.some((f) => f.id === foId))!;
          const fo = o.fulfillmentOrders.nodes.find((f) => f.id === foId)!;
          fo.status = 'CLOSED';
          fo.lineItems.nodes.forEach((l) => (l.remainingQuantity = 0));
          o.lineItems.nodes.forEach((l) => (l.unfulfilledQuantity = 0));
          o.displayFulfillmentStatus = 'FULFILLED';
          o.fulfillments.push({
            id: gid('Fulfillment', ++seq), name: `${o.name}-F1`, status: 'SUCCESS', displayStatus: 'MARKED_AS_FULFILLED', createdAt: later(), location: { name: 'Shop location' },
            trackingInfo: variables.fulfillment.trackingInfo ? [{ company: null, url: null, ...variables.fulfillment.trackingInfo }] : [],
            fulfillmentLineItems: { nodes: [{ quantity: 1, lineItem: { id: o.lineItems.nodes[0]!.id } }] },
          });
          return ok('result', {});
        }
        if (name === 'OrderCancel') {
          const o = orderById(variables.orderId)!;
          Object.assign(o, { cancelledAt: later(), cancelReason: variables.reason, closed: true });
          return json({ data: { result: { job: { id: gid('Job', 1), done: false }, userErrors: [] } } });
        }
        if (name === 'OrderLookupProducts') {
          return json({ data: { shop: { enabledPresentmentCurrencies: ['PEN', 'USD'] }, products: { nodes: [{ id: gid('Product', 900), title: 'Tabla', status: 'ACTIVE', featuredMedia: null, variants: { nodes: [{ id: gid('ProductVariant', 901), title: 'S', sku: 'T-S', price: '40.00', inventoryQuantity: 3, inventoryItem: { tracked: true }, image: null }] } }] } } });
        }
        if (name === 'OrderLookupCustomers') {
          return json({ data: { shop: { enabledPresentmentCurrencies: ['PEN'] }, customers: { nodes: [{ id: gid('Customer', 800), displayName: 'Ana Pérez', numberOfOrders: '2', defaultEmailAddress: { emailAddress: 'ana@example.com' }, defaultPhoneNumber: null, defaultAddress: { formatted: ['Av. Larco 1', 'Lima', 'Perú'] } }] } } });
        }
        if (name === 'PaymentTermsTemplates') {
          return json({ data: { paymentTermsTemplates: [{ id: gid('PaymentTermsTemplate', 1), paymentTermsType: 'RECEIPT', dueInDays: null }, { id: gid('PaymentTermsTemplate', 4), paymentTermsType: 'NET', dueInDays: 30 }] } });
        }
        if (name === 'DraftOrderCalculate' || name === 'DraftOrderCreate') {
          const i = variables.input;
          const lines = (i.lineItems as Record<string, any>[]).map((l) => ({ quantity: l.quantity, price: l.variantId ? 40 : Number(l.originalUnitPriceWithCurrency.amount), title: l.title ?? 'Tabla', custom: !l.variantId }));
          if (name === 'DraftOrderCreate') {
            drafts.push(i);
            return ok('result', { draftOrder: { id: gid('DraftOrder', drafts.length), name: `#D${drafts.length}` } });
          }
          const m = (n: number) => ({ presentmentMoney: { amount: String(n) } });
          const subtotal = lines.reduce((a, l) => a + l.price * l.quantity, 0);
          const shipping = Number(i.shippingLine?.priceWithCurrency.amount ?? 0);
          return ok('result', {
            calculatedDraftOrder: {
              presentmentCurrencyCode: i.presentmentCurrencyCode, taxesIncluded: false, totalQuantityOfLineItems: lines.reduce((a, l) => a + l.quantity, 0),
              lineItems: lines.map((l) => ({ title: l.title, variantTitle: l.custom ? null : 'S', sku: null, quantity: l.quantity, custom: l.custom, image: null, originalUnitPriceSet: m(l.price), discountedTotalSet: m(l.price * l.quantity) })),
              lineItemsSubtotalPrice: m(subtotal), totalDiscountsSet: m(0), totalShippingPriceSet: m(shipping), totalTaxSet: m(0), totalPriceSet: m(subtotal + shipping), warnings: [], alerts: [],
            },
          });
        }
        if (name === 'DraftOrderComplete') {
          const n = draftNumber(variables.id);
          const draft = drafts[n - 1]!;
          if (draft.note === 'FALLA') return json({ data: { result: { draftOrder: null, userErrors: [{ field: null, message: 'Not enough inventory for Tabla' }] } } });
          const o = remoteOrder(++seq, `#${1000 + remoteOrders.length + 1}`, draft.paymentTerms ? 'PENDING' : 'PAID');
          remoteOrders.unshift(o);
          draftState[n] = { status: 'COMPLETED', order: { legacyResourceId: o.legacyResourceId, name: o.name }, updatedAt: '2026-12-02T10:00:00Z' };
          return ok('result', { draftOrder: { order: { legacyResourceId: o.legacyResourceId, name: o.name } } });
        }
        if (name === 'DraftOrderDelete') {
          deletedDrafts.push(variables.input.id);
          return ok('result', {});
        }
        if (name === 'DraftOrderUpdate') {
          const n = draftNumber(variables.id);
          if (!liveDraft(n)) return json({ data: { result: { draftOrder: null, userErrors: [{ field: ['id'], message: 'Draft order does not exist' }] } } });
          const prev = drafts[n - 1]!;
          // Lo que no se manda no cambia (como en Shopify).
          drafts[n - 1] = { ...prev, ...variables.input };
          return ok('result', { draftOrder: { id: variables.id } });
        }
        if (name === 'DraftOrderDetail') {
          const n = draftNumber(variables.id);
          return json({ data: { draftOrder: liveDraft(n) ? draftNode(n) : null } });
        }
        if (name === 'OpenDraftsCount') {
          return json({ data: { draftOrdersCount: { count: drafts.map((_, i) => i + 1).filter(liveDraft).map(draftNode).filter((d) => d.status === 'OPEN').length } } });
        }
        if (name === 'DraftOrdersList') {
          const q: string = variables.query ?? '';
          const status = /status:(\w+)/.exec(q)?.[1]?.toUpperCase();
          const found = drafts
            .map((_, i) => i + 1)
            .filter(liveDraft)
            .map(draftNode)
            .filter((d) => !status || d.status === status)
            .reverse();
          return json({ data: { draftOrders: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: found }, draftOrdersCount: { count: found.length } } });
        }
        // Informes: ShopifyQL con columnas (nombres de Shopify) y filas de texto; un FROM desconocido es un error de ShopifyQL.
        if (name === 'ReportShopifyql') {
          const raw: string = variables.query;
          reportQueries.push(raw);
          const q = raw.replace(/\s+/g, ' ');
          if (q.startsWith('FROM nada')) return json({ data: { shopifyqlQuery: { tableData: null, parseErrors: ['Schema Error: Invalid dataset in FROM clause - nada'], parseWarnings: [] } } });
          if (q.startsWith('FROM sessions SHOW sessions GROUP BY session_device_type')) {
            const columns = [
              { name: 'session_device_type', dataType: 'STRING', displayName: 'Session device type' },
              { name: 'sessions', dataType: 'INTEGER', displayName: 'Sessions' },
            ];
            return json({ data: { shopifyqlQuery: { tableData: { columns, rows: [{ session_device_type: 'desktop', sessions: '10' }] }, parseErrors: [], parseWarnings: [] } } });
          }
          return json({ data: { shopifyqlQuery: { tableData: { columns: [], rows: [] }, parseErrors: [], parseWarnings: [] } } });
        }
        // Informes y estadísticas: ShopifyQL con filas de texto (vacías = sin datos en el periodo).
        if (name === 'AnalyticsShopifyql') {
          const q: string = variables.query;
          if (q.startsWith('FROM sales SHOW gross_sales')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ hour: '2026-12-17T05:00:00Z', comparison_hour__previous_period: '2026-12-16T05:00:00Z', gross_sales: '120', total_sales: '100', orders: '2', customers: '2', returning_customers: '1', average_order_value: '50', comparison_gross_sales__previous_period: '60' }] }, parseErrors: [] } } });
          // Resumen del inicio.
          if (q.startsWith('FROM sales SHOW total_sales, orders TIMESERIES')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ hour: '2026-12-17T05:00:00Z', comparison_hour__previous_period: '2026-12-16T05:00:00Z', total_sales: '100', orders: '2', comparison_total_sales__previous_period: '80', comparison_orders__previous_period: '1' }] }, parseErrors: [] } } });
          if (q.startsWith('FROM sessions SHOW sessions, sessions_that_completed_checkout TIMESERIES')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ hour: '2026-12-17T05:00:00Z', comparison_hour__previous_period: '2026-12-16T05:00:00Z', sessions: '10', sessions_that_completed_checkout: '1' }] }, parseErrors: [] } } });
          if (q.startsWith('FROM sales SHOW total_sales GROUP BY product_title') && !q.includes('COMPARE')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ product_title: 'Tabla', total_sales: '100' }] }, parseErrors: [] } } });
          if (q.startsWith('FROM sessions SHOW online_store_visitors')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ online_store_visitors: '3' }] }, parseErrors: [] } } });
          if (q.startsWith('FROM sessions SHOW sessions GROUP BY session_country, session_city, session_latitude')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ session_country: 'Peru', session_city: 'Lima', session_latitude: '-12.05', session_longitude: '-77.04', sessions: '3' }] }, parseErrors: [] } } });
          if (q.startsWith('FROM sessions SHOW sessions GROUP BY session_device_type')) return json({ data: { shopifyqlQuery: { tableData: { rows: [{ session_device_type: 'mobile', sessions: '7' }] }, parseErrors: [] } } });
          return json({ data: { shopifyqlQuery: { tableData: { rows: [] }, parseErrors: [] } } });
        }
        // Crecimiento: ShopifyQL (mismas columnas que devuelve Shopify; valores como texto).
        if (name === 'GrowthShopifyql') {
          const q: string = variables.query;
          const m = 'campaign_last_non_direct_click';
          const rows = q.includes('TIMESERIES')
            ? [{ day: '2026-12-16', [`${m}_total_sales`]: '50.5', [`${m}_order_count`]: '2', comparison_day__previous_period: '2026-12-08', [`comparison_${m}_total_sales__previous_period`]: '20', [`comparison_${m}_order_count__previous_period`]: '1' }]
            : q.startsWith('FROM sessions') && q.includes('traffic_type')
              ? [{ traffic_type: 'direct', sessions: '6', comparison_sessions__previous_period: '3' }, { traffic_type: 'paid', sessions: '4', comparison_sessions__previous_period: '0' }]
              : q.includes('traffic_type')
                ? [{ traffic_type: 'paid', [`${m}_total_sales`]: '50.5', [`${m}_order_count`]: '2' }]
                : q.startsWith('FROM sessions')
                  ? [{ referring_channel: 'direct', sessions: '6' }, { referring_channel: 'social', sessions: '4' }]
                  : [{ referring_channel: 'social', [`${m}_total_sales`]: '50.5', [`${m}_order_count`]: '2' }];
          return json({ data: { shopifyqlQuery: { tableData: { columns: [], rows }, parseErrors: [] } } });
        }
        if (name === 'CompanyRoles') return json({ data: { company: { id: variables.id, contactRoles: { nodes: Object.entries(roleNames).map(([id, n]) => ({ id, name: n })) } } } });
        if (name === 'CompanyCreate') {
          const i = variables.input;
          if (i.company.name === 'Rechazada') return json({ data: { companyCreate: { company: null, userErrors: [{ field: ['input', 'company', 'name'], message: 'Name is invalid', code: 'INVALID' }] } } });
          const created: RCompany = {
            id: gid('Company', ++seq), name: i.company.name, externalId: i.company.externalId ?? null, note: i.company.note ?? null, customerSince: later(), createdAt: later(), updatedAt: later(),
            mainContact: null, ordersCount: { count: 0 }, totalSpent: { amount: '0.0', currencyCode: 'PEN' }, locations: [newLocation(i.companyLocation)], contacts: [],
          };
          remoteCompanies.push(created);
          return ok('companyCreate', { company: { id: created.id, updatedAt: created.updatedAt, locations: { nodes: [{ id: created.locations[0].id }] } } });
        }
        if (name === 'CompanyUpdate') {
          const c = remoteCompanies.find((x) => x.id === variables.companyId)!;
          Object.assign(c, { name: variables.input.name, note: variables.input.note, externalId: variables.input.externalId, updatedAt: later() });
          return ok('companyUpdate', { company: { id: c.id, updatedAt: c.updatedAt } });
        }
        if (name === 'CompanyDelete') {
          remoteCompanies.splice(remoteCompanies.findIndex((x) => x.id === variables.id), 1);
          return ok('companyDelete', { deletedCompanyId: variables.id });
        }
        if (name === 'CompanyLocationCreate') {
          const c = remoteCompanies.find((x) => x.id === variables.companyId)!;
          const l = newLocation(variables.input);
          c.locations.push(l);
          return ok('companyLocationCreate', { companyLocation: { id: l.id } });
        }
        if (name === 'CompanyLocationUpdate') {
          const l = companyOfLocation(variables.companyLocationId).locations.find((x) => x.id === variables.companyLocationId)!;
          const i = variables.input;
          Object.assign(l, { name: i.name, phone: i.phone, externalId: i.externalId, note: i.note });
          l.buyerExperienceConfiguration = {
            checkoutToDraft: i.buyerExperienceConfiguration.checkoutToDraft,
            editableShippingAddress: i.buyerExperienceConfiguration.editableShippingAddress,
            paymentTermsTemplate: i.buyerExperienceConfiguration.paymentTermsTemplateId ? { id: i.buyerExperienceConfiguration.paymentTermsTemplateId } : null,
          };
          return ok('companyLocationUpdate', { companyLocation: { id: l.id } });
        }
        if (name === 'CompanyLocationAssignAddress') {
          const l = companyOfLocation(variables.locationId).locations.find((x) => x.id === variables.locationId)!;
          const a = companyAddress(variables.address);
          if (variables.addressTypes.includes('SHIPPING')) l.shippingAddress = a;
          if (variables.addressTypes.includes('BILLING')) l.billingAddress = a;
          return ok('companyLocationAssignAddress', { addresses: [{ id: gid('CompanyAddress', ++seq) }] });
        }
        if (name === 'CompanyLocationTaxSettingsUpdate') {
          const l = companyOfLocation(variables.companyLocationId).locations.find((x) => x.id === variables.companyLocationId)!;
          l.taxSettings = { taxRegistrationId: variables.taxRegistrationId, taxExempt: variables.taxExempt };
          return ok('companyLocationTaxSettingsUpdate', { companyLocation: { id: l.id } });
        }
        if (name === 'CompanyLocationDelete') {
          const c = companyOfLocation(variables.companyLocationId);
          c.locations = c.locations.filter((l) => l.id !== variables.companyLocationId);
          for (const m of c.contacts) m.roles = m.roles.filter((r) => r.locationId !== variables.companyLocationId);
          return ok('companyLocationDelete', { deletedCompanyLocationId: variables.companyLocationId });
        }
        if (name === 'CompanyAssignCustomerAsContact') {
          const c = remoteCompanies.find((x) => x.id === variables.companyId)!;
          const m: RContact = { id: gid('CompanyContact', ++seq), customerId: variables.customerId, title: null, roles: [] };
          c.contacts.push(m);
          return ok('companyAssignCustomerAsContact', { companyContact: { id: m.id } });
        }
        if (name === 'CompanyContactRemoveFromCompany') {
          const c = companyOfContact(variables.companyContactId);
          c.contacts = c.contacts.filter((m) => m.id !== variables.companyContactId);
          if (c.mainContact?.id === variables.companyContactId) c.mainContact = null;
          return ok('companyContactRemoveFromCompany', { removedCompanyContactId: variables.companyContactId });
        }
        if (name === 'CompanyContactAssignRole') {
          const m = companyOfContact(variables.companyContactId).contacts.find((x) => x.id === variables.companyContactId)!;
          const r = { id: gid('CompanyContactRoleAssignment', ++seq), roleId: variables.companyContactRoleId, locationId: variables.companyLocationId };
          m.roles.push(r);
          return ok('companyContactAssignRole', { companyContactRoleAssignment: { id: r.id } });
        }
        if (name === 'CompanyContactRevokeRole') {
          const m = companyOfContact(variables.companyContactId).contacts.find((x) => x.id === variables.companyContactId)!;
          m.roles = m.roles.filter((r) => r.id !== variables.companyContactRoleAssignmentId);
          return ok('companyContactRevokeRole', { revokedCompanyContactRoleAssignmentId: variables.companyContactRoleAssignmentId });
        }
        if (name === 'CompanyAssignMainContact') {
          remoteCompanies.find((x) => x.id === variables.companyId)!.mainContact = { id: variables.companyContactId };
          return ok('companyAssignMainContact', { company: { id: variables.companyId } });
        }
        if (name === 'CompanyRevokeMainContact') {
          remoteCompanies.find((x) => x.id === variables.companyId)!.mainContact = null;
          return ok('companyRevokeMainContact', { company: { id: variables.companyId } });
        }
        if (name === 'Customer') {
          const c = find(variables.id);
          return json({ data: { customer: c ? node(c) : null } });
        }
        if (name === 'CustomerCreate') {
          const i = variables.input;
          const c: Remote = { id: gid('Customer', ++seq), firstName: i.firstName, lastName: i.lastName, email: i.email, phone: i.phone, note: i.note, tags: i.tags, orders: 0, spent: '0.0', updatedAt: '2026-12-02T10:00:00Z', emailState: i.emailMarketingConsent?.marketingState ?? 'NOT_SUBSCRIBED', smsState: i.smsMarketingConsent?.marketingState ?? 'NEVER_SUBSCRIBED', addresses: [], defaultId: null };
          remote.push(c);
          return json({ data: { customerCreate: { customer: node(c), userErrors: [] } } });
        }
        if (name === 'CustomerUpdate') {
          const { id, ...rest } = variables.input;
          const c = find(id)!;
          Object.assign(c, { firstName: rest.firstName, lastName: rest.lastName, email: rest.email, phone: rest.phone, note: rest.note, tags: rest.tags });
          touch(c);
          return json({ data: { customerUpdate: { customer: node(c), userErrors: [] } } });
        }
        if (name === 'CustomerAddressCreate' || name === 'CustomerAddressUpdate') {
          const c = find(variables.customerId)!;
          const a = variables.address;
          const values = { firstName: a.firstName, lastName: a.lastName, company: a.company, address1: a.address1, address2: a.address2, city: a.city, provinceCode: a.provinceCode ?? null, countryCodeV2: a.countryCode, zip: a.zip, phone: a.phone };
          let saved = c.addresses.find((x) => x.id === variables.addressId);
          if (saved) Object.assign(saved, values);
          else c.addresses.push((saved = { ...address(a.city, a.countryCode), ...values }));
          if (variables.setAsDefault) c.defaultId = saved.id;
          touch(c);
          return json({ data: { [name === 'CustomerAddressCreate' ? 'customerAddressCreate' : 'customerAddressUpdate']: { address: { id: saved.id }, userErrors: [] } } });
        }
        if (name === 'CustomerAddressDelete') {
          const c = find(variables.customerId)!;
          c.addresses = c.addresses.filter((x) => x.id !== variables.addressId);
          return json({ data: { customerAddressDelete: { deletedAddressId: variables.addressId, userErrors: [] } } });
        }
        if (name === 'CustomerEmailConsent') {
          find(variables.input.customerId)!.emailState = variables.input.emailMarketingConsent.marketingState;
          return json({ data: { customerEmailMarketingConsentUpdate: { userErrors: [] } } });
        }
        if (name === 'CustomerDelete') {
          const i = remote.findIndex((c) => c.id === variables.input.id);
          if (remote[i].orders > 0) return json({ data: { customerDelete: { deletedCustomerId: null, userErrors: [{ field: ['id'], message: 'Customer can’t be deleted because they have orders' }] } } });
          remote.splice(i, 1);
          return json({ data: { customerDelete: { deletedCustomerId: variables.input.id, userErrors: [] } } });
        }
        if (name === 'ImportSegments') return json({ data: { segments: page(remoteSegments) } });
        if (name === 'SegmentCreate') {
          if (variables.name === 'Rechazado') return json({ data: { segmentCreate: { segment: null, userErrors: [{ field: ['query'], message: 'Query is invalid' }] } } });
          const created = { ...seg(++seq, variables.name, variables.query), creationDate: later(), lastEditDate: later() };
          remoteSegments.push(created);
          return json({ data: { segmentCreate: { segment: created, userErrors: [] } } });
        }
        if (name === 'SegmentUpdate') {
          const found = remoteSegments.find((x) => x.id === variables.id)!;
          Object.assign(found, { name: variables.name, query: variables.query, lastEditDate: later() });
          return json({ data: { segmentUpdate: { segment: found, userErrors: [] } } });
        }
        if (name === 'SegmentDelete') {
          remoteSegments.splice(remoteSegments.findIndex((x) => x.id === variables.id), 1);
          return json({ data: { segmentDelete: { deletedSegmentId: variables.id, userErrors: [] } } });
        }
        // Productos, colecciones y ubicaciones: la tienda no tiene.
        if (name.startsWith('Import')) return json({ data: { products: page([]), collections: page([]), locations: page([]) } });
        return json({
          data: {
            shop: {
              id: 'gid://shopify/Shop/555', name: 'Tienda Clientes', email: 'owner@example.com', contactEmail: null, currencyCode: 'PEN',
              enabledPresentmentCurrencies: ['PEN'], ianaTimezone: 'America/Lima', myshopifyDomain: domain, taxesIncluded: true,
              primaryDomain: { host: domain }, plan: { publicDisplayName: 'Development' }, shopAddress: { countryCodeV2: 'PE' }, currencyFormats: { moneyFormat: 'S/ {{amount}}' },
            },
            currentAppInstallation: { accessScopes: scopes.split(',').map((handle) => ({ handle })) },
          },
        });
      });

      try {
        const shop = (await a.agent.post(`${t}/shops/connect`).send({ myshopifyDomain: domain, clientId: 'cid', clientSecret: 'shpss_x' }).expect(201)).body;
        expect(shop.shopify.missingScopes).toEqual([]);
        const pusher = app.get(ShopifyCustomerPushService);

        // Crecimiento: ventas atribuidas contra el periodo anterior, sesiones por tipo de tráfico y por canal.
        const growth = (await a.agent.get(`${t}/growth?range=7d`).expect(200)).body;
        expect(growth).toMatchObject({
          range: '7d', model: 'last_non_direct_click', granularity: 'day', currency: 'PEN', timezone: 'America/Lima',
          shops: { included: [{ id: shop.id, name: 'Tienda Clientes' }], missingScope: [], otherCurrency: [], failed: [] },
          sales: { total: 50.5, previousTotal: 20, orders: 2, previousOrders: 1, series: [{ at: '2026-12-16', previousAt: '2026-12-08', sales: 50.5, previousSales: 20, orders: 2 }] },
          sessions: { total: 10, previousTotal: 3 },
        });
        expect(growth.traffic).toEqual([
          { type: 'direct', sessions: 6, previousSessions: 3, sales: 0, orders: 0 },
          { type: 'paid', sessions: 4, previousSessions: 0, sales: 50.5, orders: 2 },
        ]);
        expect(growth.channels.map((c: { channel: string }) => c.channel)).toEqual(['direct', 'social']);
        // Periodo o modelo desconocidos usan los de siempre; una tienda que no existe es 404.
        expect((await a.agent.get(`${t}/growth?shop=${shop.handle}&range=x&model=y`).expect(200)).body).toMatchObject({ range: '30d', model: 'last_non_direct_click' });
        await a.agent.get(`${t}/growth?shop=no-existe`).expect(404);

        // Informes y estadísticas: panel de control con lo de Shopify (y los periodos desconocidos usan "Hoy").
        const panel = (await a.agent.get(`${t}/analytics?range=x`).expect(200)).body;
        expect(panel).toMatchObject({
          range: 'today', granularity: 'hour', currency: 'PEN', shops: { included: [{ id: shop.id }], failed: [], missingScope: [] },
          grossSales: { value: 120, previous: 60 }, orders: { value: 2 }, returningCustomerRate: { value: 0.5 }, averageOrderValue: { value: 50 },
          sessionsByDevice: [{ label: 'Móvil', value: 7 }], salesByChannel: [],
        });
        expect(panel.cohorts).toHaveLength(12);
        await a.agent.get(`${t}/analytics?shop=no-existe`).expect(404);
        // Vista en tiempo real: visitantes de ahora y sus lugares en el globo.
        const live = (await a.agent.get(`${t}/analytics/live`).expect(200)).body;
        expect(live).toMatchObject({ currency: 'PEN', visitorsNow: 3, visitors: [{ lat: -12.05, lng: -77.04, count: 3, label: 'Lima, Peru' }], orderPoints: [] });
        await a.agent.get(`${t}/analytics/live?shop=no-existe`).expect(404);

        // Informes: lista (predeterminados + exploraciones), ejecutar con periodo y comparación, fijar y "Última consulta".
        const reportList = (await a.agent.get(`${t}/reports`).expect(200)).body;
        expect(reportList.length).toBeGreaterThan(50);
        expect(reportList.find((r: { key: string }) => r.key === 'sessions-by-device-type')).toMatchObject({
          name: 'Sesiones por tipo de dispositivo', category: 'behavior', createdBy: 'Shopify', pinned: false, lastViewedAt: null,
        });
        const report = (await a.agent.get(`${t}/reports/sessions-by-device-type/run?range=7d&compare=true`).expect(200)).body;
        expect(report).toMatchObject({
          name: 'Sesiones por tipo de dispositivo', currency: 'PEN', shop: { id: shop.id },
          columns: [{ name: 'session_device_type', label: 'Tipo de dispositivo', role: 'value' }, { name: 'sessions', label: 'Sesiones', role: 'value', base: 'sessions' }],
          rows: [['Escritorio', 10]],
        });
        // Con el periodo y el formato de Shopify, y WITH TOTALS para la fila de totales.
        expect(reportQueries.at(-1)).toBe(
          'FROM sessions\n  SHOW sessions\n  GROUP BY session_device_type WITH TOTALS\n  SINCE startOfDay(-7d) UNTIL today\n  COMPARE TO previous_period\n  ORDER BY sessions DESC',
        );
        expect(report.query).toBe(reportQueries.at(-1));
        // Sin ?compare compara con el periodo anterior (como Shopify); compare=false lo quita.
        await a.agent.get(`${t}/reports/sessions-by-device-type/run?range=today&compare=false`).expect(200);
        expect(reportQueries.at(-1)).not.toContain('COMPARE TO');
        await a.agent.put(`${t}/reports/sessions-by-device-type/pin`).send({ pinned: true }).expect(204);
        const viewed = (await a.agent.get(`${t}/reports`).expect(200)).body.find((r: { key: string }) => r.key === 'sessions-by-device-type');
        expect(viewed.pinned).toBe(true);
        expect(viewed.lastViewedAt).not.toBeNull();
        await a.agent.get(`${t}/reports/no-existe/run`).expect(404);
        await a.agent.get(`${t}/reports/sessions-by-device-type/run?shop=no-existe`).expect(404);

        // Exploración: errores de ShopifyQL en español; guardar, editar (nombre único) y eliminar.
        const badQuery = (await a.agent.post(`${t}/reports/run`).send({ query: 'FROM nada SHOW x' }).expect(400)).body;
        expect(badQuery.message).toBe("No existe el conjunto de datos 'nada' (FROM)");
        await a.agent.post(`${t}/reports/run`).send({ query: 'SHOW x' }).expect(400);
        const adhoc = (await a.agent.post(`${t}/reports/run`).send({ query: 'FROM sessions SHOW sessions GROUP BY session_device_type' }).expect(200)).body;
        expect(adhoc).toMatchObject({ key: null, kind: 'exploration', rows: [['Escritorio', 10]] });
        const { key: exploration } = (await a.agent.post(`${t}/reports/explorations`).send({ name: 'Mis sesiones', query: 'FROM sessions SHOW sessions GROUP BY session_device_type' }).expect(201)).body;
        expect(exploration).toMatch(/^e-\d+$/);
        await a.agent.post(`${t}/reports/explorations`).send({ name: 'mis SESIONES', query: 'FROM sales SHOW total_sales' }).expect(409);
        expect((await a.agent.get(`${t}/reports`).expect(200)).body[0]).toMatchObject({ key: exploration, name: 'Mis sesiones', category: 'custom', kind: 'exploration' });
        expect((await a.agent.get(`${t}/reports/${exploration}/run`).expect(200)).body).toMatchObject({ name: 'Mis sesiones', rows: [['Escritorio', 10]] });
        // Una exploración se ejecuta tal cual se guardó.
        expect(reportQueries.at(-1)).toBe('FROM sessions SHOW sessions GROUP BY session_device_type');
        expect((await a.agent.get(`${t}/reports/explorations/${exploration}`).expect(200)).body).toMatchObject({ name: 'Mis sesiones', query: 'FROM sessions SHOW sessions GROUP BY session_device_type', canEdit: true });
        await a.agent.get(`${t}/reports/explorations/sessions-over-time`).expect(404);
        await a.agent.put(`${t}/reports/explorations/${exploration}`).send({ name: 'Sesiones por equipo', query: 'FROM sessions SHOW sessions GROUP BY session_device_type' }).expect(200);
        await a.agent.delete(`${t}/reports/explorations/${exploration}`).expect(204);
        await a.agent.get(`${t}/reports/${exploration}/run`).expect(404);

        // Descuentos: crear, leer, editar, filtrar, desactivar y eliminar, siempre directamente en Shopify.
        const orderDiscount = {
          method: 'CODE', code: 'VERANO10', details: { type: 'ORDER', value: { kind: 'PERCENTAGE', percentage: 10 }, minimum: { kind: 'SUBTOTAL', amount: 50 } },
          eligibility: { kind: 'ALL' }, combinesWith: { product: true, order: false, shipping: true }, usageLimit: null, oncePerCustomer: false,
          startsAt: '2026-12-17T20:20:00.000Z', endsAt: null, tags: [],
        };
        const discount1 = (await a.agent.post(`${t}/discounts`).send({ shopId: shop.id, discount: orderDiscount }).expect(201)).body;
        expect(discount1).toMatchObject({ id: expect.stringMatching(new RegExp(`^${shop.id}-c\\d+$`)), type: 'ORDER', status: 'ACTIVE', editable: true, shop: { currency: 'PEN' } });
        expect(discount1.discount).toMatchObject({ code: 'VERANO10', details: { value: { kind: 'PERCENTAGE', percentage: 10 }, minimum: { kind: 'SUBTOTAL', amount: 50 } } });
        const sentDiscount = mutations.find((m) => m.name === 'DiscountCreate')!.variables.input as Record<string, any>;
        expect(sentDiscount).toMatchObject({ code: 'VERANO10', context: { all: 'ALL' }, customerGets: { value: { percentage: 0.1 }, items: { all: true } } });
        // Shopify rechaza un código repetido: el mensaje llega en español.
        const dupDiscount = (await a.agent.post(`${t}/discounts`).send({ shopId: shop.id, discount: { ...orderDiscount, code: 'REPETIDO' } }).expect(400)).body;
        expect(dupDiscount.message).toBe('Ya existe un descuento con ese código. Usa otro.');
        await a.agent.post(`${t}/discounts`).send({ shopId: shop.id, discount: { ...orderDiscount, code: 'CON ESPACIO' } }).expect(400);

        const savedDiscount = (await a.agent.put(`${t}/discounts/${discount1.id}`).send({ discount: { ...orderDiscount, code: 'VERANO15', details: { ...orderDiscount.details, value: { kind: 'AMOUNT', amount: 15, oncePerOrder: true }, minimum: { kind: 'NONE' } } } }).expect(200)).body;
        expect(savedDiscount.discount).toMatchObject({ code: 'VERANO15', details: { value: { kind: 'AMOUNT', amount: 15 }, minimum: { kind: 'NONE' } } });
        // Se quitó el mínimo que tenía.
        expect(mutations.find((m) => m.name === 'DiscountUpdate')!.variables.input).toMatchObject({ minimumRequirement: { subtotal: { greaterThanOrEqualToSubtotal: null } } });
        // No se cambia el tipo de un descuento existente.
        await a.agent.put(`${t}/discounts/${discount1.id}`).send({ discount: { ...orderDiscount, details: { type: 'SHIPPING', countries: null, maxShippingPrice: null, minimum: { kind: 'NONE' } } } }).expect(400);

        const discountList = (await a.agent.get(`${t}/discounts?q=verano`).expect(200)).body;
        expect(discountList).toMatchObject({ total: 1, missingScope: [], failed: [], items: [{ id: discount1.id, title: 'VERANO15', method: 'CODE', type: 'ORDER', eligibility: 'ALL', shop: { id: shop.id } }] });
        expect((await a.agent.get(`${t}/discounts?status=expired`).expect(200)).body.total).toBe(0);
        const discountLookup = (await a.agent.get(`${t}/discounts/lookup?shopId=${shop.id}&kind=products&q=tab`).expect(200)).body;
        expect(discountLookup).toEqual([{ id: gid('Product', 900), title: 'Tabla', subtitle: null, image: null, totalVariants: 2, variants: [{ id: gid('ProductVariant', 901), title: 'S' }, { id: gid('ProductVariant', 902), title: 'M' }] }]);

        expect((await a.agent.post(`${t}/discounts/bulk`).send({ action: 'DEACTIVATE', ids: [discount1.id] }).expect(200)).body).toEqual({ affected: 1, failed: [] });
        expect((await a.agent.get(`${t}/discounts?status=expired`).expect(200)).body.total).toBe(1);
        expect((await a.agent.post(`${t}/discounts/bulk`).send({ action: 'DELETE', ids: [discount1.id] }).expect(200)).body).toEqual({ affected: 1, failed: [] });
        await a.agent.get(`${t}/discounts/${discount1.id}`).expect(404);
        await a.agent.get(`${t}/discounts/no-existe`).expect(404);
        await a.agent.get(`${t}/discounts/999999-c1`).expect(404);

        // Pedidos: lista con pestañas, indicadores de hoy, detalle, cambios (nota, pago, preparación, archivo, cancelación) y crear.
        const o1 = `${shop.id}-5001`;
        const orderList = (await a.agent.get(`${t}/orders`).expect(200)).body;
        expect(orderList).toMatchObject({ total: 1, items: [{ id: o1, name: '#1001', customer: 'Ana Pérez', channel: 'Pedidos preliminares', total: { amount: 40, currency: 'PEN' }, financialStatus: 'PENDING' }], missingScope: [], failed: [] });
        expect((await a.agent.get(`${t}/orders?tab=archived`).expect(200)).body.total).toBe(0);
        expect((await a.agent.get(`${t}/orders?q=nadie`).expect(200)).body.total).toBe(0);
        expect((await a.agent.get(`${t}/orders?tab=x&q=ana`).expect(200)).body.total).toBe(1);
        await a.agent.get(`${t}/orders?shop=no-existe`).expect(404);
        const orderMetrics = (await a.agent.get(`${t}/orders/metrics`).expect(200)).body;
        expect(orderMetrics.metrics.map((m: { key: string; value: number | null }) => [m.key, m.value])).toEqual([
          ['orders', 1], ['items', 2], ['reversals', 0], ['fulfilled', 0], ['delivered', 0], ['fulfillTime', null],
        ]);
        const csv = (await a.agent.get(`${t}/orders/export`).expect(200).expect('Content-Type', /text\/csv/)).text;
        expect(csv).toContain('"#1001"');

        const order = (await a.agent.get(`${t}/orders/${o1}`).expect(200)).body;
        expect(order).toMatchObject({
          name: '#1001', shop: { id: shop.id, currency: 'PEN' }, customer: { name: 'Ana Pérez', ordersCount: 2 }, canMarkAsPaid: true,
          payment: { total: 40, paid: 0, outstanding: 40 }, fulfillmentOrders: [{ canFulfill: true, location: 'Shop location' }],
          events: [{ text: 'Ana creó este pedido para Ana Pérez a partir del pedido preliminar #D1.' }],
        });
        await a.agent.get(`${t}/orders/no-existe`).expect(404);
        await a.agent.get(`${t}/orders/999999-1`).expect(404);
        await a.agent.get(`${t}/orders/${shop.id}-1`).expect(404);

        const noted = (await a.agent.put(`${t}/orders/${o1}`).send({ note: 'Entregar por la tarde', tags: ['vip'] }).expect(200)).body;
        expect(noted).toMatchObject({ note: 'Entregar por la tarde', tags: ['vip'] });
        expect((await a.agent.put(`${t}/orders/${o1}`).send({ email: 'rechazado@example.com' }).expect(400)).body.message).toBe('El correo electrónico no es válido.');
        await a.agent.put(`${t}/orders/${o1}`).send({ tags: [''] }).expect(400);
        expect((await a.agent.post(`${t}/orders/${o1}/mark-paid`).expect(200)).body).toMatchObject({ financialStatus: 'PAID', canMarkAsPaid: false });
        expect((await a.agent.post(`${t}/orders/${o1}/mark-paid`).expect(400)).body.message).toBe('Este pedido ya está pagado.');
        await a.agent.post(`${t}/orders/${o1}/fulfill`).send({ fulfillmentOrderId: 'gid://shopify/FulfillmentOrder/1' }).expect(400);
        const fulfilled = (await a.agent.post(`${t}/orders/${o1}/fulfill`).send({ fulfillmentOrderId: order.fulfillmentOrders[0].id, tracking: { company: 'Olva', number: 'OV123' } }).expect(200)).body;
        expect(fulfilled).toMatchObject({ fulfillmentStatus: 'FULFILLED', fulfillmentOrders: [], fulfillments: [{ name: '#1001-F1', tracking: [{ company: 'Olva', number: 'OV123' }] }] });
        expect(mutations.find((m) => m.name === 'OrderFulfill')!.variables.fulfillment).toMatchObject({ notifyCustomer: false, trackingInfo: { company: 'Olva', number: 'OV123' } });
        expect((await a.agent.post(`${t}/orders/${o1}/archive`).send({ archived: true }).expect(200)).body.closed).toBe(true);
        expect((await a.agent.get(`${t}/orders?tab=archived`).expect(200)).body.total).toBe(1);
        expect((await a.agent.post(`${t}/orders/${o1}/archive`).send({ archived: false }).expect(200)).body.closed).toBe(false);
        await a.agent.post(`${t}/orders/${o1}/cancel`).send({ reason: 'NADA' }).expect(400);
        const cancelled = (await a.agent.post(`${t}/orders/${o1}/cancel`).send({ reason: 'CUSTOMER', refund: false }).expect(200)).body;
        expect(cancelled).toMatchObject({ cancelReason: 'CUSTOMER', closed: true });
        expect(cancelled.cancelledAt).not.toBeNull();
        expect(mutations.find((m) => m.name === 'OrderCancel')!.variables).toMatchObject({ reason: 'CUSTOMER', restock: true, notifyCustomer: true, refundMethod: null });

        // Crear: buscar productos y clientes, calcular en Shopify y completar el borrador (pagado o con pago pendiente).
        const lookup = (await a.agent.get(`${t}/orders/lookup?shopId=${shop.id}&kind=products&q=tab`).expect(200)).body;
        expect(lookup).toMatchObject({ currency: 'PEN', currencies: ['PEN', 'USD'], products: [{ title: 'Tabla', variants: [{ id: 'gid://shopify/ProductVariant/901', price: 40, available: 3 }] }], customers: [] });
        expect((await a.agent.get(`${t}/orders/lookup?shopId=${shop.id}&kind=customers&q=ana`).expect(200)).body.customers).toEqual([
          { id: 'gid://shopify/Customer/800', name: 'Ana Pérez', email: 'ana@example.com', phone: null, ordersCount: 2, address: ['Av. Larco 1', 'Lima', 'Perú'] },
        ]);
        const draft = {
          lineItems: [
            { kind: 'variant', variantId: 'gid://shopify/ProductVariant/901', quantity: 2 },
            { kind: 'custom', title: 'Envoltura', price: 5, quantity: 1 },
          ],
          customerId: 'gid://shopify/Customer/800',
          shipping: { title: 'Olva', price: 10 },
        };
        const calc = (await a.agent.post(`${t}/orders/calculate`).send({ shopId: shop.id, draft }).expect(200)).body;
        expect(calc).toMatchObject({ currency: 'PEN', itemsCount: 3, subtotal: 85, shipping: 10, total: 95 });
        expect((await a.agent.post(`${t}/orders/calculate`).send({ shopId: shop.id, draft: { lineItems: [] } }).expect(200)).body).toMatchObject({ total: 0, currency: 'PEN' });
        await a.agent.post(`${t}/orders/calculate`).send({ shopId: shop.id, draft: { lineItems: [{ kind: 'custom', title: '', price: 1, quantity: 1 }] } }).expect(400);
        await a.agent.post(`${t}/orders`).send({ shopId: shop.id, draft: { lineItems: [] }, payment: { kind: 'paid' } }).expect(400);
        const paidOrder = (await a.agent.post(`${t}/orders`).send({ shopId: shop.id, draft, payment: { kind: 'paid' } }).expect(201)).body;
        expect(paidOrder).toEqual({ id: expect.stringMatching(new RegExp(`^${shop.id}-\\d+$`)), name: '#1002' });
        expect(drafts.at(-1)).toMatchObject({ purchasingEntity: { customerId: 'gid://shopify/Customer/800' }, presentmentCurrencyCode: 'PEN', shippingLine: { title: 'Olva' } });
        expect(drafts.at(-1)!.paymentTerms).toBeUndefined();
        expect((await a.agent.get(`${t}/orders/${paidOrder.id}`).expect(200)).body.financialStatus).toBe('PAID');
        const pendingOrder = (await a.agent.post(`${t}/orders`).send({ shopId: shop.id, draft, payment: { kind: 'pending', terms: 'NET_30' } }).expect(201)).body;
        expect(drafts.at(-1)!.paymentTerms).toMatchObject({ paymentTermsTemplateId: 'gid://shopify/PaymentTermsTemplate/4', paymentSchedules: [{ issuedAt: expect.any(String) }] });
        expect((await a.agent.get(`${t}/orders/${pendingOrder.id}`).expect(200)).body.financialStatus).toBe('PENDING');
        await a.agent.post(`${t}/orders`).send({ shopId: shop.id, draft, payment: { kind: 'pending', terms: 'NET_90' } }).expect(400);
        // Si Shopify no completa el borrador, se borra (no queda suelto) y el error llega en español.
        const failedCreate = (await a.agent.post(`${t}/orders`).send({ shopId: shop.id, draft: { ...draft, note: 'FALLA' }, payment: { kind: 'paid' } }).expect(400)).body;
        expect(failedCreate.message).toBe('No hay suficiente inventario de uno de los productos.');
        expect(deletedDrafts).toEqual([`gid://shopify/DraftOrder/${drafts.length}`]);
        expect((await a.agent.get(`${t}/orders`).expect(200)).body.total).toBe(3);

        // Borradores: los dos completados al crear (el que falló se borró), guardar uno nuevo, editarlo, completarlo y borrar otro.
        const draftList = (await a.agent.get(`${t}/orders/drafts`).expect(200)).body;
        expect(draftList).toMatchObject({ total: 2, missingScope: [], failed: [] });
        expect(draftList.items[0]).toMatchObject({ name: '#D2', status: 'COMPLETED', customer: 'Ana Pérez', orderId: pendingOrder.id, total: { amount: 95, currency: 'PEN' } });
        await a.agent.post(`${t}/orders/drafts`).send({ shopId: shop.id, draft: { lineItems: [] } }).expect(400);
        const saved = (await a.agent.post(`${t}/orders/drafts`).send({ shopId: shop.id, draft: { ...draft, note: 'Llamar antes', tags: ['erp'] } }).expect(201)).body;
        expect(saved).toEqual({ id: `${shop.id}-${drafts.length}`, name: `#D${drafts.length}` });
        expect(mutations.filter((m) => m.name === 'DraftOrderComplete')).toHaveLength(3);
        const open = (await a.agent.get(`${t}/orders/drafts/${saved.id}`).expect(200)).body;
        expect(open).toMatchObject({
          name: saved.name,
          status: 'OPEN',
          order: null,
          customer: { id: 'gid://shopify/Customer/800', name: 'Ana Pérez', address: ['Av. Larco 1'] },
          lines: [
            { kind: 'variant', variantId: 'gid://shopify/ProductVariant/901', productTitle: 'Tabla', variantTitle: null, price: 40, quantity: 2, available: 3 },
            { kind: 'custom', title: 'Envoltura', price: 5, quantity: 1 },
          ],
          note: 'Llamar antes',
          tags: ['erp'],
          shipping: { title: 'Olva', price: 10 },
          currency: null,
        });
        expect((await a.agent.get(`${t}/orders/drafts?tab=open`).expect(200)).body.items.map((d: { name: string }) => d.name)).toEqual([saved.name]);
        expect((await a.agent.get(`${t}/orders/drafts?tab=completed`).expect(200)).body.total).toBe(2);
        const draftsCsv = (await a.agent.get(`${t}/orders/drafts/export`).expect(200)).text;
        expect(draftsCsv).toContain(`"${saved.name}","","2026-12-01T10:0${drafts.length}:00Z","Ana Pérez","","Abierto","95","PEN"`);
        await a.agent.get(`${t}/orders/drafts/${shop.id}-999`).expect(404);
        await a.agent.get(`${t}/orders/drafts/nada`).expect(404);
        // Guardar: sin la nota, el descuento ni el envío (se borran en Shopify), el cliente no se toca si no cambió.
        const editedDraft = (await a.agent.put(`${t}/orders/drafts/${saved.id}`).send({ draft: { ...draft, shipping: null, lineItems: [{ kind: 'variant', variantId: 'gid://shopify/ProductVariant/901', quantity: 1 }] } }).expect(200)).body;
        expect(editedDraft).toMatchObject({ note: '', shipping: null, tags: [], lines: [{ kind: 'variant', quantity: 1 }], customer: { name: 'Ana Pérez' } });
        const update = mutations.filter((m) => m.name === 'DraftOrderUpdate').at(-1)!.variables.input as Record<string, unknown>;
        expect(update).toMatchObject({ note: '', shippingLine: null, appliedDiscount: null });
        expect(update).not.toHaveProperty('purchasingEntity');
        await a.agent.put(`${t}/orders/drafts/${saved.id}`).send({ draft: { ...draft, lineItems: [] } }).expect(400);
        // Crear el pedido desde el borrador con el pago pendiente.
        const fromDraft = (await a.agent.post(`${t}/orders/drafts/${saved.id}/complete`).send({ draft: { ...draft, customerId: null }, payment: { kind: 'pending', terms: 'RECEIPT' } }).expect(200)).body;
        expect(fromDraft).toEqual({ id: expect.stringMatching(new RegExp(`^${shop.id}-\\d+$`)), name: '#1004' });
        expect(mutations.filter((m) => m.name === 'DraftOrderUpdate').at(-1)!.variables.input).toMatchObject({ purchasingEntity: null, paymentTerms: { paymentTermsTemplateId: 'gid://shopify/PaymentTermsTemplate/1' } });
        expect((await a.agent.get(`${t}/orders/${fromDraft.id}`).expect(200)).body.financialStatus).toBe('PENDING');
        expect((await a.agent.get(`${t}/orders/drafts/${saved.id}`).expect(200)).body).toMatchObject({ status: 'COMPLETED', order: { id: fromDraft.id, name: '#1004' } });
        const done = (await a.agent.put(`${t}/orders/drafts/${saved.id}`).send({ draft }).expect(400)).body;
        expect(done.message).toBe('Este borrador ya se convirtió en el pedido #1004.');
        await a.agent.delete(`${t}/orders/drafts/${saved.id}`).expect(400);
        // Borrar un borrador abierto.
        const other = (await a.agent.post(`${t}/orders/drafts`).send({ shopId: shop.id, draft }).expect(201)).body;
        await a.agent.delete(`${t}/orders/drafts/${other.id}`).expect(204);
        await a.agent.get(`${t}/orders/drafts/${other.id}`).expect(404);
        expect((await a.agent.get(`${t}/orders/drafts`).expect(200)).body.total).toBe(3);
        expect((await a.agent.get(`${t}/orders`).expect(200)).body.total).toBe(4);

        // Inicio: lo pendiente (de Shopify y del ERP) y los números del negocio.
        const home = (await a.agent.get(`${t}/home`).expect(200)).body;
        const openOrders = remoteOrders.filter((o) => !o.closed);
        expect(home.orders).toEqual({
          toFulfill: openOrders.filter((o) => o.displayFulfillmentStatus === 'UNFULFILLED').length,
          unpaid: openOrders.filter((o) => o.displayFinancialStatus === 'PENDING').length,
          openDrafts: (await a.agent.get(`${t}/orders/drafts?tab=open`).expect(200)).body.total,
          failed: [],
        });
        expect(home).toMatchObject({
          shops: { total: 1, connected: 1 },
          products: { total: expect.any(Number), active: expect.any(Number), outOfStock: expect.any(Number) },
          customers: { total: expect.any(Number) },
          locations: { total: expect.any(Number) },
          sync: { failed: 0, retrying: 0 },
        });
        // "Agotados" del inicio = el filtro de la lista de productos.
        const outList = (await a.agent.get(`${t}/products?stock=out&pageSize=100`).expect(200)).body;
        expect(outList.total).toBe(home.products.outOfStock);
        expect((await a.agent.get(`${t}/products?stock=nada`).expect(200)).body.total).toBe(home.products.total);
        expect((await a.agent.get(`${t}/home?shop=${shop.handle}`).expect(200)).body.shops.total).toBe(1);
        await a.agent.get(`${t}/home?shop=no-existe`).expect(404);
        // Otra empresa ve solo lo suyo (sin tiendas conectadas: no consulta pedidos).
        expect((await b.agent.get(`/tenants/${b.slug}/home`).expect(200)).body).toMatchObject({ shops: { connected: 0 }, orders: null });
        // Resumen de ventas del inicio (3 consultas ShopifyQL).
        const summary = (await a.agent.get(`${t}/analytics/summary?range=today`).expect(200)).body;
        expect(summary).toMatchObject({
          range: 'today', currency: 'PEN', shops: { included: [{ id: shop.id }] },
          totalSales: { value: 100, previous: 80 }, orders: { value: 2, previous: 1 }, sessions: { value: 10 }, conversionRate: { value: 0.1 },
          topProducts: [{ label: 'Tabla', value: 100 }],
        });
        expect(summary.totalSales.series).toHaveLength(1);

        // Importar: trae los clientes con su dirección y suscripción.
        const imported = (await a.agent.post(`${t}/shops/${shop.id}/shopify/import`).expect(200)).body;
        expect(imported.customers).toEqual({ total: 2, created: 2, updated: 0 });
        const list = (await a.agent.get(`${t}/customers`).expect(200)).body;
        expect(list.total).toBe(2);
        const karine = list.items.find((c: { displayName: string }) => c.displayName === 'Karine Ruby');
        expect(karine).toMatchObject({ email: 'karine@example.com', emailMarketingState: 'SUBSCRIBED', city: 'Ottawa', countryCode: 'CA', numberOfOrders: 3, amountSpent: '120.50', currency: 'PEN', shop: { id: shop.id } });
        // Empresa (B2B) con sus permisos y crédito en tienda, tal como en Shopify.
        const karineDetail = (await a.agent.get(`${t}/customers/${karine.id}`).expect(200)).body;
        expect(karineDetail.companies).toEqual([
          { id: expect.any(Number), name: 'Snowdevil', isMainContact: true, title: 'Compras', permissions: [{ location: 'Snowdevil HQ', role: 'Ordering only' }] },
        ]);
        expect(karineDetail.storeCredit).toEqual([{ amount: '25.0000', currency: 'PEN' }]);
        expect((await a.agent.get(`${t}/customers?q=hirano`).expect(200)).body.items.map((c: { phone: string }) => c.phone)).toEqual(['+81312345678']);
        expect((await a.agent.get(`${t}/customers?shop=${shop.handle}`).expect(200)).body.total).toBe(2);

        // Validación: sin datos, teléfono inválido o suscribir sin email.
        await a.agent.post(`${t}/customers`).send({}).expect(400);
        expect((await a.agent.post(`${t}/customers`).send({ firstName: 'X', phone: '987654321' }).expect(400)).body.message).toEqual([expect.stringMatching(/^phone: .*internacional/)]);
        await a.agent.post(`${t}/customers`).send({ firstName: 'X', emailMarketing: true }).expect(400);

        // Crear en la tienda: se envía a Shopify con su dirección predeterminada y la suscripción.
        const ana = (
          await a.agent
            .post(`${t}/customers`)
            .send({
              shopId: shop.id, firstName: 'Ana', lastName: 'Pérez', email: 'ANA@example.com', phone: '+51 987 654 321', emailMarketing: true, tags: ['Mayorista', 'mayorista'],
              addresses: [{ address1: 'Av. Lima 1', city: 'Lima', countryCode: 'pe', isDefault: true }],
            })
            .expect(201)
        ).body;
        expect(ana).toMatchObject({ displayName: 'Ana Pérez', email: 'ana@example.com', phone: '+51987654321', tags: ['mayorista'], emailMarketingState: 'SUBSCRIBED', linked: false, shopify: { status: 'pending' } });
        expect(await pusher.processDue()).toBe(1);
        const create = mutations.find((m) => m.name === 'CustomerCreate')!;
        expect(create.variables.input).toMatchObject({ firstName: 'Ana', email: 'ana@example.com', emailMarketingConsent: { marketingState: 'SUBSCRIBED' } });
        const anaRemote = remote.at(-1)!;
        expect(anaRemote.addresses).toHaveLength(1);
        expect(anaRemote.defaultId).toBe(anaRemote.addresses[0].id);
        const anaSaved = (await a.agent.get(`${t}/customers/${ana.id}`).expect(200)).body;
        expect(anaSaved).toMatchObject({ linked: true, shopify: { status: 'done' } });

        // Editar: otra dirección predeterminada, quitar la anterior y desuscribir. Con versión vieja: 409.
        const edit = {
          firstName: 'Ana María', lastName: 'Pérez', email: 'ana@example.com', phone: '+51987654321', emailMarketing: false, tags: [],
          addresses: [{ address1: 'Jr. Cusco 2', city: 'Cusco', countryCode: 'PE', isDefault: true }], version: anaSaved.version,
        };
        const updated = (await a.agent.put(`${t}/customers/${ana.id}`).send(edit).expect(200)).body;
        expect(updated).toMatchObject({ displayName: 'Ana María Pérez', emailMarketingState: 'UNSUBSCRIBED', addresses: [{ city: 'Cusco', isDefault: true }] });
        // Cronología: lo hecho en el ERP (con quién) y el envío a Shopify, lo más reciente primero.
        expect(updated.timeline.map((e: { kind: string }) => e.kind)).toEqual(['UPDATED', 'PUSHED', 'CREATED']);
        expect(updated.timeline[0].user).toBeTruthy();

        // Comentarios del equipo en la cronología: no cambian la versión ni se envían a Shopify.
        const c = `${t}/customers/${ana.id}/comments`;
        await a.agent.post(c).send({ body: '   ' }).expect(400);
        const commented = (await a.agent.post(c).send({ body: ' Llamar antes de enviar ' }).expect(201)).body;
        expect(commented.version).toBe(updated.version);
        expect(commented.shopify.status).toBe('pending');
        const note = commented.timeline[0];
        expect(note).toMatchObject({ kind: 'COMMENT', user: expect.any(String), comment: { body: 'Llamar antes de enviar', mine: true, refs: [], attachments: [] } });
        await b.agent.delete(`/tenants/${b.slug}/customers/${ana.id}/comments/${note.comment.id}`).expect(404);
        await a.agent.delete(`${c}/999999`).expect(404);
        await a.agent.delete(`${c}/${note.comment.id}`).expect(204);
        expect((await a.agent.get(`${t}/customers/${ana.id}`).expect(200)).body.timeline.some((e: { kind: string }) => e.kind === 'COMMENT')).toBe(false);

        // Buscadores de @ y #: solo de esta empresa.
        const me = (await a.agent.get('/auth/me').expect(200)).body.user;
        const meName = `${me.firstName} ${me.lastName}`;
        expect((await a.agent.get(`${c}/options`).query({ type: 'user', q: me.firstName }).expect(200)).body).toEqual([{ id: me.id, label: meName, detail: null }]);
        const found = (await a.agent.get(`${c}/options`).query({ type: 'customer', q: 'karine' }).expect(200)).body;
        expect(found).toEqual([{ id: karine.id, label: 'Karine Ruby', detail: 'karine@example.com' }]);
        await a.agent.get(`${c}/options`).query({ type: 'pedido' }).expect(400);
        await b.agent.get(`/tenants/${b.slug}/customers/${ana.id}/comments/options`).query({ type: 'user' }).expect(404);

        // Menciones, referencias y adjuntos (multipart). Las referencias que no están en el texto o no existen se descartan.
        const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
        await a.agent.post(c).field('body', 'mira').attach('files', Buffer.from('<html><script>alert(1)</script>'), 'nota.txt.html').expect(400);
        const rich = (
          await a.agent
            .post(c)
            .field('body', `@${meName} revisa #Karine Ruby y #Nadie`)
            .field(
              'refs',
              JSON.stringify([
                { type: 'user', id: me.id, label: meName },
                { type: 'customer', id: karine.id, label: 'Karine Ruby' },
                { type: 'customer', id: 999999, label: 'Nadie' },
                { type: 'customer', id: ana.id, label: 'No está en el texto' },
              ]),
            )
            .attach('files', png, 'cotización.png')
            .attach('files', Buffer.from('%PDF-1.7\n%%EOF'), 'contrato.pdf')
            .expect(201)
        ).body.timeline[0].comment;
        expect(rich.refs).toEqual([
          { type: 'user', id: me.id, label: meName },
          { type: 'customer', id: karine.id, label: 'Karine Ruby' },
        ]);
        expect(rich.attachments).toEqual([
          { id: expect.any(Number), name: 'cotización.png', contentType: 'image/png', size: png.length, isImage: true },
          { id: expect.any(Number), name: 'contrato.pdf', contentType: 'application/pdf', size: 14, isImage: false },
        ]);
        const [img, pdf] = rich.attachments as { id: number }[];
        const imgRes = await a.agent.get(`${c}/${rich.id}/attachments/${img.id}`).expect(200);
        expect(imgRes.headers['content-type']).toBe('image/png');
        expect(imgRes.headers['content-disposition']).toMatch(/^inline;.*filename\*=UTF-8''cotizaci%C3%B3n\.png/);
        expect(imgRes.headers['x-content-type-options']).toBe('nosniff');
        const pdfRes = await a.agent.get(`${c}/${rich.id}/attachments/${pdf.id}`).buffer(true).expect(200);
        expect(pdfRes.headers['content-disposition']).toMatch(/^attachment;/);
        await b.agent.get(`/tenants/${b.slug}/customers/${ana.id}/comments/${rich.id}/attachments/${img.id}`).expect(404);
        await a.agent.get(`${t}/customers/${karine.id}/comments/${rich.id}/attachments/${img.id}`).expect(404);
        // Solo adjuntos (sin texto) también vale.
        await a.agent.post(c).attach('files', png, 'solo.png').expect(201);
        await a.agent.delete(`${c}/${rich.id}`).expect(204);
        await a.agent.get(`${c}/${rich.id}/attachments/${img.id}`).expect(404);
        await a.agent.put(`${t}/customers/${ana.id}`).send(edit).expect(409);
        mutations.length = 0;
        await pusher.processDue();
        expect(mutations.map((m) => m.name).sort()).toEqual(['CustomerAddressCreate', 'CustomerAddressDelete', 'CustomerEmailConsent', 'CustomerUpdate']);
        expect(anaRemote).toMatchObject({ firstName: 'Ana María', emailState: 'UNSUBSCRIBED' });
        expect(anaRemote.addresses.map((x) => x.city)).toEqual(['Cusco']);

        // Un cambio en Shopify llega con "Sincronizar"; uno del ERP aún sin enviar no se pisa.
        Object.assign(remote[0], { note: 'Prefiere envíos por la tarde' });
        touch(remote[0]);
        const ayumuId = list.items.find((c: { displayName: string }) => c.displayName === 'Ayumu Hirano').id;
        const ayumu = (await a.agent.get(`${t}/customers/${ayumuId}`).expect(200)).body;
        await a.agent.put(`${t}/customers/${ayumuId}`).send({ firstName: 'Ayumu', lastName: 'Hirano ERP', phone: ayumu.phone, version: ayumu.version }).expect(200);
        Object.assign(remote[1], { lastName: 'Hirano Shopify' });
        touch(remote[1]);
        // En Shopify la empresa cambia de nombre y de contacto principal, y a Karine se le acaba el crédito.
        Object.assign(snowdevil, { name: 'Snowdevil Inc.', mainContact: { id: gid('CompanyContact', 99) }, updatedAt: new Date(Date.now() + 1000).toISOString() });
        credit[gid('Customer', 1)] = [];
        const synced = (await a.agent.post(`${t}/shops/${shop.id}/shopify/sync`).expect(200)).body;
        expect(synced.result.customers).toBe(1);
        const karineSynced = (await a.agent.get(`${t}/customers/${karine.id}`).expect(200)).body;
        expect(karineSynced.note).toBe('Prefiere envíos por la tarde');
        expect(karineSynced.timeline.map((e: { kind: string }) => e.kind)).toEqual(['IMPORTED']);
        expect(karineSynced.companies).toMatchObject([{ name: 'Snowdevil Inc.', isMainContact: false }]);
        expect(karineSynced.storeCredit).toEqual([]);
        expect((await a.agent.get(`${t}/customers/${ayumuId}`).expect(200)).body.lastName).toBe('Hirano ERP');

        // Cliente solo del ERP: no se envía a ninguna tienda.
        const local = (await a.agent.post(`${t}/customers`).send({ firstName: 'Mostrador' }).expect(201)).body;
        expect(local).toMatchObject({ shop: null, shopify: null, currency: 'USD' });

        // Otra empresa no ve ni toca estos clientes.
        await b.agent.get(`/tenants/${b.slug}/customers/${ana.id}`).expect(404);
        await b.agent.put(`/tenants/${b.slug}/customers/${ana.id}`).send(edit).expect(404);
        expect((await b.agent.get(`/tenants/${b.slug}/customers`).expect(200)).body.total).toBe(0);

        // Eliminar: uno con pedidos no (como Shopify); el resto también se elimina en la tienda.
        expect((await a.agent.delete(`${t}/customers/${karine.id}`).expect(409)).body.message).toMatch(/pedidos/);
        await a.agent.delete(`${t}/customers/${ana.id}`).expect(204);
        await a.agent.post(`${t}/customers/bulk-delete`).send({ ids: [local.id] }).expect(200);
        await pusher.processDue();
        expect(remote.some((c) => c.id === anaRemote.id)).toBe(false);
        await a.agent.get(`${t}/customers/${ana.id}`).expect(404);

        // Reimportar todo: el que se eliminó en Shopify también sale del ERP.
        await pusher.processDue();
        remote.splice(1, 1);
        await a.agent.post(`${t}/shops/${shop.id}/shopify/import`).expect(200);
        expect((await a.agent.get(`${t}/customers`).expect(200)).body.items.map((c: { displayName: string }) => c.displayName)).toEqual(['Karine Ruby']);

        // Segmentos: llegan con la importación y el ERP cuenta a los clientes que cumplen cada uno.
        type Seg = { name: string; stats: { percent: number } | null; createdBy: { kind: string } };
        const segPusher = app.get(ShopifySegmentPushService);
        const s = `${t}/customer-segments`;
        const segs = (await a.agent.get(s).query({ sort: 'name' }).expect(200)).body.items as Seg[];
        expect(segs.map((x) => [x.name, x.stats?.percent ?? null, x.createdBy.kind])).toEqual([
          ['Abandoned checkouts in the last 30 days', null, 'SHOPIFY'],
          ['Customers who have purchased at least once', 100, 'SHOPIFY'],
          ["Customers who haven't purchased", 0, 'SHOPIFY'],
        ]);
        const preview = async (query: string, shopId: number | null = shop.id) => (await a.agent.post(`${s}/preview`).send({ shopId, query }).expect(200)).body;
        const matched = await preview("customer_tags CONTAINS 'vip' AND customer_countries CONTAINS 'CA' AND email_subscription_status = 'SUBSCRIBED'");
        expect(matched.stats).toEqual({ count: 1, total: 1, percent: 100 });
        expect(matched.items.map((c: { displayName: string }) => c.displayName)).toEqual(['Karine Ruby']);
        expect(await preview('number_of_orders >')).toMatchObject({ stats: null, message: 'Falta el valor', items: [] });
        expect((await preview('last_order_date >= -30d')).message).toMatch(/last_order_date/);
        // Fecha de alta de Shopify (2025-03-01), no la de la importación.
        expect((await preview('customer_added_date BETWEEN 2025-01-01 AND 2025-06-30')).stats.count).toBe(1);
        expect((await preview('customer_added_date >= -30d')).stats.count).toBe(0);
        expect((await preview(`companies = ${snowdevil.id.split('/').pop()}`)).stats.count).toBe(1);
        expect((await preview("customer_email_domain = 'EXAMPLE.com' AND number_of_orders BETWEEN 1 AND 3 AND amount_spent >= 120.5")).stats.count).toBe(1);
        expect((await preview("customer_tags NOT CONTAINS 'vip' OR sms_subscription_status = 'SUBSCRIBED'")).stats.count).toBe(0);

        // Crear en la tienda: se valida y se envía a Shopify.
        await a.agent.post(s).send({ shopId: shop.id, name: 'VIP', query: 'number_of_orders >' }).expect(400);
        await a.agent.post(s).send({ shopId: shop.id, name: "customers who haven't purchased", query: 'number_of_orders = 0' }).expect(409);
        const vip = (await a.agent.post(s).send({ shopId: shop.id, name: 'VIP', query: "customer_tags CONTAINS 'VIP'" }).expect(201)).body;
        expect(vip).toMatchObject({ createdBy: { kind: 'USER', name: expect.any(String) }, stats: { count: 1, percent: 100 }, lastActivity: 'CREATED', shopify: { status: 'pending' } });
        expect(await segPusher.processDue()).toBe(1);
        const vipRemote = remoteSegments.find((x) => x.name === 'VIP')!;
        expect(vipRemote.query).toBe("customer_tags CONTAINS 'VIP'");
        const edited = (await a.agent.put(`${s}/${vip.id}`).send({ name: 'Clientes VIP', query: "customer_tags CONTAINS 'VIP' AND amount_spent > 100", version: vip.version }).expect(200)).body;
        expect(edited).toMatchObject({ lastActivity: 'EDITED', version: vip.version + 1 });
        await a.agent.put(`${s}/${vip.id}`).send({ name: 'Otro', query: 'number_of_orders > 1', version: vip.version }).expect(409);
        await segPusher.processDue();
        expect(vipRemote).toMatchObject({ name: 'Clientes VIP', query: "customer_tags CONTAINS 'VIP' AND amount_spent > 100" });
        expect((await a.agent.get(`${s}/${vip.id}`).expect(200)).body.shopify.status).toBe('done');
        const copy = (await a.agent.post(`${s}/${vip.id}/duplicate`).expect(201)).body;
        expect(copy).toMatchObject({ name: 'Copia de Clientes VIP', query: edited.query });
        // Shopify lo rechaza: queda el error a la vista (no se reintenta solo) hasta reintentar.
        const rejected = (await a.agent.post(s).send({ shopId: shop.id, name: 'Rechazado', query: 'number_of_orders > 5' }).expect(201)).body;
        await segPusher.processDue();
        expect((await a.agent.get(`${s}/${rejected.id}`).expect(200)).body.shopify).toMatchObject({ status: 'error', message: 'Query is invalid' });
        expect((await a.agent.post(`${s}/${rejected.id}/shopify-retry`).expect(200)).body).toEqual({ queued: 1 });

        // Solo del ERP: no se envía; y necesita filtros que el ERP pueda contar.
        await a.agent.post(s).send({ shopId: null, name: 'Recientes', query: 'last_order_date >= -30d' }).expect(400);
        const erpOnly = (await a.agent.post(s).send({ shopId: null, name: 'Gastaron algo', query: 'amount_spent > 0' }).expect(201)).body;
        expect(erpOnly).toMatchObject({ shop: null, shopify: null, stats: { count: 1 } });

        // Cambios en Shopify: al sincronizar se editan y los eliminados allí salen del ERP.
        Object.assign(remoteSegments[0], { query: 'number_of_orders >= 5', lastEditDate: later() });
        remoteSegments.splice(1, 1);
        await a.agent.post(`${t}/shops/${shop.id}/shopify/sync`).expect(200);
        const afterSync = (await a.agent.get(s).query({ sort: 'name' }).expect(200)).body.items as Seg[];
        expect(afterSync.map((x) => x.name)).toEqual(['Clientes VIP', 'Copia de Clientes VIP', 'Customers who have purchased at least once', "Customers who haven't purchased", 'Gastaron algo', 'Rechazado']);
        expect(afterSync.find((x) => x.name.startsWith('Customers who have'))!.stats!.percent).toBe(0);
        expect((await a.agent.get(s).query({ q: 'vip' }).expect(200)).body.total).toBe(2);
        expect((await a.agent.get(s).query({ sort: 'name', pageSize: 2, page: 2 }).expect(200)).body).toMatchObject({ total: 6, items: [{ name: 'Customers who have purchased at least once' }, { name: "Customers who haven't purchased" }] });

        // Otra empresa no los ve; eliminar también los quita de la tienda.
        await b.agent.get(`/tenants/${b.slug}/customer-segments/${erpOnly.id}`).expect(404);
        expect((await b.agent.get(`/tenants/${b.slug}/customer-segments`).expect(200)).body.total).toBe(0);
        await a.agent.post(`${s}/bulk-delete`).send({ ids: [vip.id, copy.id, rejected.id] }).expect(200);
        await segPusher.processDue();
        expect(remoteSegments.map((x) => x.name)).toEqual(['Customers who have purchased at least once', "Customers who haven't purchased"]);
        await a.agent.get(`${s}/${vip.id}`).expect(404);

        // ---------- Empresas (B2B): llegan con la importación, se editan en el ERP y se envían a la tienda ----------
        const co = `${t}/companies`;
        const companyPusher = app.get(ShopifyCompanyPushService);
        const net30 = 'gid://shopify/PaymentTermsTemplate/4';
        const companies = (await a.agent.get(co).expect(200)).body;
        expect(companies.items).toEqual([
          {
            // Antes se cambió en Shopify: otro nombre y un contacto principal que no es Karine.
            id: expect.any(Number), name: 'Snowdevil Inc.', externalId: null, approved: true, locationsCount: 1, mainContact: null,
            ordersCount: 2, totalSpent: '150.0000', currency: 'CAD', shop: { id: shop.id, name: 'Tienda Clientes' },
          },
        ]);
        const snow = (await a.agent.get(`${co}/${companies.items[0].id}`).expect(200)).body;
        expect(snow.locations).toEqual([
          expect.objectContaining({
            name: 'Snowdevil HQ', paymentTermsTemplateGid: net30, checkoutToDraft: false, taxRegistrationId: '1234567', taxExempt: false, ordersCount: 2, totalSpent: '150.0000',
            billingSameAsShipping: false, billingAddress: expect.objectContaining({ city: 'Ottawa', zoneCode: 'ON', countryCode: 'CA' }), shippingAddress: null,
            contacts: [{ customerId: karine.id, name: 'Karine Ruby', role: 'Ordering only' }],
          }),
        ]);
        expect(snow.contacts).toEqual([{ id: expect.any(Number), customerId: karine.id, name: 'Karine Ruby', email: 'karine@example.com', isMain: false, title: 'Compras' }]);
        expect(snow.shopify).toBeNull();

        // Validación: nombre, dirección, condiciones de pago conocidas y clientes de la misma tienda.
        await a.agent.post(co).send({ shopId: shop.id, name: ' ', location: {} }).expect(400);
        await a.agent.post(co).send({ shopId: shop.id, name: 'X', location: { shippingAddress: { address1: 'Calle 1' } } }).expect(400);
        await a.agent.post(co).send({ shopId: shop.id, name: 'X', location: { paymentTermsTemplateGid: 'gid://shopify/PaymentTermsTemplate/7' } }).expect(400);
        const soloErp = (await a.agent.post(`${t}/customers`).send({ firstName: 'Solo', lastName: 'ERP' }).expect(201)).body;
        expect((await a.agent.post(co).send({ shopId: shop.id, name: 'X', mainContactCustomerId: soloErp.id, location: {} }).expect(400)).body.message).toMatch(/otra tienda/);

        // Crear en la tienda: empresa con su sucursal (dirección, pago, impuestos) y Karine como contacto principal.
        const created = (
          await a.agent
            .post(co)
            .send({
              shopId: shop.id, name: 'Powderbound', externalId: 'PB-1', mainContactCustomerId: karine.id,
              location: {
                shippingAddress: { address1: '151 O’Connor St', city: 'Ottawa', zoneCode: 'ON', zip: 'K2P 2L8', countryCode: 'ca' },
                billingSameAsShipping: true, paymentTermsTemplateGid: net30, checkoutToDraft: true, editableShippingAddress: true, taxRegistrationId: 'TAX-1', taxExempt: true,
              },
            })
            .expect(201)
        ).body;
        expect(created).toMatchObject({
          name: 'Powderbound', externalId: 'PB-1', approved: true, locationsCount: 1, mainContact: { customerId: karine.id }, currency: 'PEN', shopify: { status: 'pending' },
          locations: [{ name: 'Powderbound', billingSameAsShipping: true, checkoutToDraft: true, taxExempt: true, contacts: [{ customerId: karine.id, role: 'Ordering only' }] }],
        });
        mutations.length = 0;
        expect(await companyPusher.processDue()).toBe(1);
        expect(mutations.map((m) => m.name)).toEqual(['CompanyCreate', 'CompanyAssignCustomerAsContact', 'CompanyContactAssignRole', 'CompanyAssignMainContact']);
        const pb = remoteCompanies.find((c) => c.name === 'Powderbound')!;
        expect(pb).toMatchObject({ externalId: 'PB-1', mainContact: { id: pb.contacts[0].id } });
        expect(pb.locations[0]).toMatchObject({
          name: 'Powderbound', taxSettings: { taxRegistrationId: 'TAX-1', taxExempt: true },
          buyerExperienceConfiguration: { checkoutToDraft: true, editableShippingAddress: true, paymentTermsTemplate: { id: net30 } },
          shippingAddress: { address1: '151 O’Connor St', countryCode: 'CA', zoneCode: 'ON' }, billingAddress: { address1: '151 O’Connor St' },
        });
        expect(pb.contacts).toEqual([{ id: expect.any(String), customerId: gid('Customer', 1), title: null, roles: [{ id: expect.any(String), roleId: gid('CompanyContactRole', 1), locationId: pb.locations[0].id }] }]);
        let detail = (await a.agent.get(`${co}/${created.id}`).expect(200)).body;
        expect(detail.shopify.status).toBe('done');
        // Karine ve la empresa en su ficha.
        expect((await a.agent.get(`${t}/customers/${karine.id}`).expect(200)).body.companies.map((c: { name: string }) => c.name)).toEqual(['Powderbound', 'Snowdevil Inc.']);

        // Otro cliente de la tienda que compra para la sucursal; y una segunda sucursal.
        const luis = (await a.agent.post(`${t}/customers`).send({ shopId: shop.id, firstName: 'Luis', lastName: 'Gómez' }).expect(201)).body;
        await pusher.processDue();
        const loc = detail.locations[0];
        const locBody = (extra: Record<string, unknown>) => ({
          name: loc.name, externalId: loc.externalId, shippingAddress: loc.shippingAddress, billingSameAsShipping: true, paymentTermsTemplateGid: null,
          checkoutToDraft: false, editableShippingAddress: false, taxRegistrationId: 'TAX-2', taxExempt: false, contactCustomerIds: [karine.id, luis.id], version: detail.version, ...extra,
        });
        detail = (await a.agent.put(`${co}/${created.id}/locations/${loc.id}`).send(locBody({})).expect(200)).body;
        expect(detail.locations[0].contacts.map((c: { name: string }) => c.name)).toEqual(['Karine Ruby', 'Luis Gómez']);
        expect(detail.contacts.map((c: { name: string; isMain: boolean }) => [c.name, c.isMain])).toEqual([['Karine Ruby', true], ['Luis Gómez', false]]);
        await a.agent.put(`${co}/${created.id}/locations/${loc.id}`).send(locBody({ version: detail.version - 1 })).expect(409);
        detail = (
          await a.agent
            .post(`${co}/${created.id}/locations`)
            .send({ name: 'Sucursal Norte', billingSameAsShipping: false, billingAddress: { address1: 'Av. Norte 9', countryCode: 'PE' }, version: detail.version })
            .expect(201)
        ).body;
        expect(detail.locationsCount).toBe(2);
        mutations.length = 0;
        await companyPusher.processDue();
        expect(mutations.map((m) => m.name)).toEqual([
          'CompanyUpdate', 'CompanyLocationUpdate', 'CompanyLocationAssignAddress', 'CompanyLocationTaxSettingsUpdate', 'CompanyLocationCreate', 'CompanyAssignCustomerAsContact', 'CompanyContactAssignRole',
        ]);
        expect(pb.locations.map((l) => l.name)).toEqual(['Powderbound', 'Sucursal Norte']);
        expect(pb.locations[0]).toMatchObject({ buyerExperienceConfiguration: { checkoutToDraft: false, paymentTermsTemplate: null }, taxSettings: { taxRegistrationId: 'TAX-2' } });
        expect(pb.locations[1]).toMatchObject({ billingAddress: { address1: 'Av. Norte 9', countryCode: 'PE' }, shippingAddress: null });
        expect(pb.contacts).toHaveLength(2);

        // Quitar la sucursal y a Luis; sin contacto principal. La última sucursal no se puede quitar.
        const norte = detail.locations.find((l: { name: string }) => l.name === 'Sucursal Norte');
        detail = (await a.agent.delete(`${co}/${created.id}/locations/${norte.id}`).query({ version: detail.version }).expect(200)).body;
        await a.agent.delete(`${co}/${created.id}/locations/${loc.id}`).query({ version: detail.version }).expect(400);
        detail = (
          await a.agent.put(`${co}/${created.id}`).send({ name: 'Powderbound SAC', externalId: 'PB-1', note: 'Mayorista', mainContactCustomerId: null, contactCustomerIds: [karine.id], version: detail.version }).expect(200)
        ).body;
        expect(detail).toMatchObject({ name: 'Powderbound SAC', note: 'Mayorista', mainContact: null, locationsCount: 1, contacts: [{ name: 'Karine Ruby', isMain: false }] });
        // Sincronizar antes de enviar no pisa el cambio del ERP.
        await a.agent.post(`${t}/shops/${shop.id}/shopify/sync`).expect(200);
        expect((await a.agent.get(`${co}/${created.id}`).expect(200)).body.name).toBe('Powderbound SAC');
        mutations.length = 0;
        await companyPusher.processDue();
        expect(mutations.map((m) => m.name)).toEqual([
          'CompanyUpdate', 'CompanyLocationUpdate', 'CompanyLocationAssignAddress', 'CompanyLocationTaxSettingsUpdate', 'CompanyRevokeMainContact', 'CompanyContactRemoveFromCompany', 'CompanyLocationDelete',
        ]);
        expect(pb).toMatchObject({ name: 'Powderbound SAC', note: 'Mayorista', mainContact: null });
        expect(pb.locations.map((l) => l.name)).toEqual(['Powderbound']);
        expect(pb.contacts.map((m) => m.customerId)).toEqual([gid('Customer', 1)]);

        // Cambios en Shopify llegan al sincronizar.
        Object.assign(pb, { name: 'Powderbound Inc', updatedAt: later() });
        await a.agent.post(`${t}/shops/${shop.id}/shopify/sync`).expect(200);
        expect((await a.agent.get(co).query({ q: 'powder' }).expect(200)).body.items.map((c: { name: string }) => c.name)).toEqual(['Powderbound Inc']);

        // Shopify la rechaza: error a la vista hasta reintentar.
        const bad = (await a.agent.post(co).send({ shopId: shop.id, name: 'Rechazada', location: {} }).expect(201)).body;
        await companyPusher.processDue();
        expect((await a.agent.get(`${co}/${bad.id}`).expect(200)).body.shopify).toMatchObject({ status: 'error', message: 'Crear la empresa: Name is invalid' });
        expect((await a.agent.post(`${co}/${bad.id}/shopify-retry`).expect(200)).body).toEqual({ queued: 1 });

        // Solo del ERP: cualquier cliente de la empresa, no se envía.
        const erpCo = (await a.agent.post(co).send({ shopId: null, name: 'Local SAC', mainContactCustomerId: soloErp.id, location: {} }).expect(201)).body;
        expect(erpCo).toMatchObject({ shop: null, shopify: null, approved: true, mainContact: { customerId: soloErp.id } });
        expect((await a.agent.get(co).query({ sort: '-orders' }).expect(200)).body.items.map((c: { name: string }) => c.name)).toEqual(['Snowdevil Inc.', 'Powderbound Inc', 'Rechazada', 'Local SAC']);

        // Otra empresa no las ve; eliminar también las quita de la tienda (las del ERP se borran ya).
        await b.agent.get(`/tenants/${b.slug}/companies/${created.id}`).expect(404);
        expect((await b.agent.get(`/tenants/${b.slug}/companies`).expect(200)).body.total).toBe(0);
        await a.agent.post(`${co}/bulk-delete`).send({ ids: [created.id, erpCo.id, bad.id] }).expect(200);
        await companyPusher.processDue();
        expect(remoteCompanies.map((c) => c.name)).toEqual(['Snowdevil Inc.']);
        await a.agent.get(`${co}/${created.id}`).expect(404);
        expect((await a.agent.get(co).expect(200)).body.total).toBe(1);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('colecciones: condiciones, vista previa y productos que entran y salen solos', async () => {
      const a = await registerCompany('Empresa Colecciones E2E');
      const t = `/tenants/${a.slug}`;
      const product = async (title: string, price: string, extra: Record<string, unknown> = {}) =>
        (await a.agent.post(`${t}/products`).send({ title, variants: [{ optionValues: [], price, sku: title }], ...extra }).expect(201)).body;
      const gorra = await product('Gorra', '100', { tags: ['Verano'] });
      const casaca = await product('Casaca', '500', { tags: ['Invierno'], vendor: 'Andes' });
      const reloj = await product('Reloj', '900', { tags: ['Verano', 'Regalo'] });
      const between = [
        { field: 'VARIANT_PRICE', relation: 'GREATER_THAN', values: ['200'] },
        { field: 'VARIANT_PRICE', relation: 'LESS_THAN', values: ['800'] },
      ];
      const preview = async (body: Record<string, unknown>) =>
        (await a.agent.post(`${t}/collections/preview`).send({ sortOrder: 'ALPHA_ASC', ...body }).expect(200)).body.items.map((p: { title: string }) => p.title);
      const one = (field: string, relation: string, values: string[] = [], extra = {}) => ({ conditions: [{ field, relation, values, ...extra }] });

      expect(await preview({ conditions: between })).toEqual(['Casaca']);
      expect(await preview({ conditions: between, productIds: [gorra.id] })).toEqual(['Casaca', 'Gorra']);
      expect(await preview({ conditions: [{ ...between[1], values: ['200'] }, { ...between[0], values: ['800'] }], matchType: 'ANY' })).toEqual(['Gorra', 'Reloj']);
      expect(await preview(one('PRODUCT_TAG', 'EQUALS', ['verano']))).toEqual(['Gorra', 'Reloj']);
      expect(await preview(one('PRODUCT_TAG', 'EQUALS', ['verano', 'regalo'], { valuesMatch: 'ALL' }))).toEqual(['Reloj']);
      expect(await preview(one('PRODUCT_TAG', 'NOT_EQUALS', ['regalo', 'invierno']))).toEqual(['Gorra']);
      expect(await preview(one('PRODUCT_TITLE', 'CONTAINS', ['%']))).toEqual([]); // los comodines de SQL son texto
      expect(await preview(one('PRODUCT_VENDOR', 'DOES_NOT_CONTAIN', ['and']))).toEqual(['Gorra', 'Reloj']);
      expect(await preview(one('VARIANT_COMPARE_AT_PRICE', 'IS_NOT_SET'))).toHaveLength(3);
      expect(await preview(one('PRODUCT_STATUS', 'EQUALS', ['ARCHIVED']))).toEqual([]);
      expect(await preview(one('VARIANT_WEIGHT', 'GREATER_THAN', ['5'], { unit: 'GRAMS' }))).toEqual([]);
      expect(await preview({})).toEqual([]);
      for (const bad of [one('VARIANT_PRICE', 'CONTAINS', ['1']), one('VARIANT_PRICE', 'EQUALS', ['abc']), one('PRODUCT_TAG', 'EQUALS'), one('VARIANT_WEIGHT', 'EQUALS', ['1'])]) {
        await a.agent.post(`${t}/collections`).send({ title: 'Mala', ...bad }).expect(400);
      }

      const media = { sortOrder: 'PRICE_DESC', title: 'Precio medio', conditions: between, seoTitle: 'Gangas' };
      const created = (await a.agent.post(`${t}/collections`).send(media).expect(201)).body;
      expect(created).toMatchObject({ handle: 'precio-medio', type: 'SMART', productsCount: 1, productIds: [], shopify: [], seoTitle: 'Gangas' });
      const titles = async (id: number) => (await a.agent.get(`${t}/collections/${id}/products`).expect(200)).body.items.map((p: { title: string }) => p.title);
      // Al cambiar el precio el producto entra solo; al volver, sale.
      const reprice = (p: { id: number; title: string; variants: { id: number }[] }, price: string) =>
        a.agent.put(`${t}/products/${p.id}`).send({ title: p.title, variants: [{ id: p.variants[0].id, optionValues: [], price, sku: p.title }] }).expect(200);
      await reprice(gorra, '300');
      expect(await titles(created.id)).toEqual(['Casaca', 'Gorra']);
      await reprice(gorra, '100');
      expect(await titles(created.id)).toEqual(['Casaca']);
      await product('Zapato', '250');
      expect(await titles(created.id)).toEqual(['Casaca', 'Zapato']);

      // Existencias: entra al recibir stock y sale al agotarse.
      const bodega = (await a.agent.post(`${t}/locations`).send({ code: 'BOD', name: 'Bodega' }).expect(201)).body;
      const conStock = (await a.agent.post(`${t}/collections`).send({ title: 'Con stock', ...one('VARIANT_INVENTORY', 'GREATER_THAN', ['0']) }).expect(201)).body;
      expect(await titles(conStock.id)).toEqual([]);
      const adjust = (delta: number) =>
        a.agent.post(`${t}/inventory/adjustments`).send({ locationId: bodega.id, reason: 'received', changes: [{ inventoryItemId: reloj.variants[0].inventoryItemId, delta }] }).expect(200);
      await adjust(2);
      expect(await titles(conStock.id)).toEqual(['Reloj']);
      await adjust(-2);
      expect(await titles(conStock.id)).toEqual([]);

      // Manual: en el orden elegido. Lista: filtros, condiciones y conteo.
      const manual = (await a.agent.post(`${t}/collections`).send({ title: 'Elegidos', productIds: [reloj.id, gorra.id], sortOrder: 'MANUAL' }).expect(201)).body;
      expect(await titles(manual.id)).toEqual(['Reloj', 'Gorra']);
      await a.agent.post(`${t}/collections`).send({ title: 'Otra', handle: 'elegidos' }).expect(409);
      const list = (await a.agent.get(`${t}/collections?type=SMART`).expect(200)).body;
      expect(list.items.map((c: { title: string; productsCount: number }) => [c.title, c.productsCount])).toEqual([['Con stock', 0], ['Precio medio', 2]]);
      expect((await a.agent.post(`${t}/collections/bulk-delete`).send({ ids: [manual.id, conStock.id] }).expect(200)).body).toEqual({ affected: 2 });
      expect((await a.agent.get(`${t}/collections`).expect(200)).body.total).toBe(1);
      expect((await a.agent.get(`${t}/products/${casaca.id}`).expect(200)).body.collections).toMatchObject([{ title: 'Precio medio' }]);
    });

    it('bodegas: crear, código único, tiendas que abastece con su regla de stock y baja lógica', async () => {
      const a = await registerCompany('Empresa Bodegas E2E');
      const b = await registerCompany('Empresa Bodegas B E2E');
      const base = `/tenants/${a.slug}/locations`;
      const shopA = (await a.agent.post(`/tenants/${a.slug}/shops`).send({ name: 'Tienda Uno', currencyCode: 'USD' }).expect(201)).body;
      const shopA2 = (await a.agent.post(`/tenants/${a.slug}/shops`).send({ name: 'Tienda Dos', currencyCode: 'USD' }).expect(201)).body;
      const shopB = (await b.agent.post(`/tenants/${b.slug}/shops`).send({ name: 'Tienda B', currencyCode: 'USD' }).expect(201)).body;

      const created = (
        await a.agent.post(base).send({ code: 'bod-lima-01', name: 'Bodega Lima', city: 'Lima', countryCode: 'pe', phone: '' }).expect(201)
      ).body;
      expect(created).toMatchObject({ code: 'BOD-LIMA-01', type: 'warehouse', countryCode: 'PE', phone: null, isActive: true, shops: [] });
      // El código es único por empresa (sin distinguir mayúsculas), pero otra empresa puede repetirlo.
      await a.agent.post(base).send({ code: 'BOD-LIMA-01', name: 'Otra' }).expect(409);
      await b.agent.post(`/tenants/${b.slug}/locations`).send({ code: 'BOD-LIMA-01', name: 'Bodega B' }).expect(201);
      await a.agent.post(base).send({ code: 'con espacios', name: 'X' }).expect(400);
      await a.agent.post(base).send({ code: 'BOD-CUSCO', name: 'Bodega Cusco', type: '3pl' }).expect(201);

      expect((await a.agent.get(`${base}?q=lima`).expect(200)).body).toMatchObject({ total: 1, items: [{ code: 'BOD-LIMA-01' }] });
      expect((await a.agent.get(`${base}?pageSize=1&page=2`).expect(200)).body).toMatchObject({ total: 2, totalPages: 2 });

      // Tiendas que abastece: cada modo exige sus parámetros; tiendas de otra empresa no cuentan.
      const url = `${base}/${created.id}/shops`;
      await a.agent.put(url).send({ shops: [{ shopId: shopA.id, stockSyncMode: 'PERCENTAGE' }] }).expect(400);
      await a.agent.put(url).send({ shops: [{ shopId: shopB.id, stockSyncMode: 'MIRROR' }] }).expect(400);
      const linked = (
        await a.agent
          .put(url)
          .send({
            shops: [
              { shopId: shopA.id, stockSyncMode: 'PERCENTAGE', stockPercentage: 50 },
              { shopId: shopA2.id, stockSyncMode: 'BUFFER', stockBuffer: 3 },
            ],
          })
          .expect(200)
      ).body;
      expect(linked.shops).toEqual([
        { shopId: shopA2.id, stockSyncMode: 'BUFFER', stockPercentage: null, stockBuffer: 3 },
        { shopId: shopA.id, stockSyncMode: 'PERCENTAGE', stockPercentage: 50, stockBuffer: null },
      ]);
      // Reemplazar: la que no viene se desvincula y la otra cambia de regla.
      const replaced = (await a.agent.put(url).send({ shops: [{ shopId: shopA.id, stockSyncMode: 'MIRROR' }] }).expect(200)).body;
      expect(replaced.shops).toEqual([{ shopId: shopA.id, stockSyncMode: 'MIRROR', stockPercentage: null, stockBuffer: null }]);

      expect((await a.agent.patch(`${base}/${created.id}`).send({ isActive: false }).expect(200)).body.isActive).toBe(false);
      expect((await a.agent.get(`${base}/options`).expect(200)).body.map((l: { code: string }) => l.code)).toEqual(['BOD-CUSCO']);

      // Otra empresa no la ve ni la toca.
      await b.agent.patch(`/tenants/${b.slug}/locations/${created.id}`).send({ name: 'Hackeada' }).expect(404);

      // Baja lógica: desaparece, libera el código y ya no se puede editar.
      await a.agent.delete(`${base}/${created.id}`).expect(204);
      await a.agent.patch(`${base}/${created.id}`).send({ name: 'Otro nombre' }).expect(404);
      expect((await a.agent.get(base).expect(200)).body.total).toBe(1);
      await a.agent.post(base).send({ code: 'BOD-LIMA-01', name: 'Bodega Lima nueva' }).expect(201);
    });

    it('stock por bodega: ajustes, conteo con compare-and-set, concurrencia y kardex', async () => {
      const a = await registerCompany('Empresa Stock E2E');
      const b = await registerCompany('Empresa Stock B E2E');
      const t = `/tenants/${a.slug}`;
      const lima = (await a.agent.post(`${t}/locations`).send({ code: 'LIMA', name: 'Bodega Lima' }).expect(201)).body;
      const cusco = (await a.agent.post(`${t}/locations`).send({ code: 'CUSCO', name: 'Bodega Cusco' }).expect(201)).body;
      const product = (
        await a.agent
          .post(`${t}/products`)
          .send({
            title: 'Polera',
            options: [{ name: 'Talla', values: ['S', 'M'] }],
            variants: [
              { optionValues: ['S'], sku: 'P-S', price: '10' },
              { optionValues: ['M'], sku: 'P-M', price: '10' },
            ],
          })
          .expect(201)
      ).body;
      const [s, m] = product.variants;
      const adjust = (body: object, agent = a.agent) => agent.post(`${t}/inventory/adjustments`).send(body);

      // Recepción: +10 S y +4 M en Lima; +3 S en Cusco.
      const received = await adjust({
        locationId: lima.id,
        reason: 'received',
        note: 'Guía 001',
        changes: [
          { inventoryItemId: s.inventoryItemId, delta: 10 },
          { inventoryItemId: m.inventoryItemId, delta: 4 },
        ],
      }).expect(200);
      expect(received.body.levels).toEqual([
        { inventoryItemId: s.inventoryItemId, available: 10, onHand: 10 },
        { inventoryItemId: m.inventoryItemId, available: 4, onHand: 4 },
      ]);
      await adjust({ locationId: cusco.id, reason: 'received', changes: [{ inventoryItemId: s.inventoryItemId, delta: 3 }] }).expect(200);

      // Stock por bodega y sumado.
      const atLima = (await a.agent.get(`${t}/inventory?locationId=${lima.id}`).expect(200)).body;
      expect(atLima.items.map((r: { sku: string; available: number }) => [r.sku, r.available])).toEqual([
        ['P-S', 10],
        ['P-M', 4],
      ]);
      expect(atLima.items[0]).toMatchObject({ productTitle: 'Polera', variantTitle: 'S', onHand: 10, committed: 0, unavailable: 0 });
      const all = (await a.agent.get(`${t}/inventory`).expect(200)).body;
      expect(all.items.find((r: { sku: string }) => r.sku === 'P-S').available).toBe(13);
      expect((await a.agent.get(`${t}/inventory?q=p-m`).expect(200)).body.total).toBe(1);
      // El producto muestra el disponible total por variante.
      const detail = (await a.agent.get(`${t}/products/${product.id}`).expect(200)).body;
      expect(detail.variants.map((v: { available: number }) => v.available)).toEqual([13, 4]);

      // Conteo (cantidad nueva) con compare-and-set: si el stock cambió, 409 y no se aplica nada.
      await adjust({
        locationId: lima.id,
        reason: 'cycle_count_available',
        changes: [
          { inventoryItemId: s.inventoryItemId, quantity: 8, compareQuantity: 10 },
          { inventoryItemId: m.inventoryItemId, quantity: 0, compareQuantity: 99 },
        ],
      }).expect(409);
      expect((await a.agent.get(`${t}/inventory?locationId=${lima.id}&q=p-s`).expect(200)).body.items[0].available).toBe(10);
      await adjust({
        locationId: lima.id,
        reason: 'cycle_count_available',
        changes: [{ inventoryItemId: s.inventoryItemId, quantity: 8, compareQuantity: 10 }],
      }).expect(200);

      // No se puede dejar el disponible en negativo; validaciones del body.
      await adjust({ locationId: lima.id, reason: 'shrinkage', changes: [{ inventoryItemId: m.inventoryItemId, delta: -5 }] }).expect(400);
      await adjust({ locationId: lima.id, reason: 'shrinkage', changes: [{ inventoryItemId: m.inventoryItemId }] }).expect(400);
      await adjust({ locationId: lima.id, reason: 'inventado', changes: [{ inventoryItemId: m.inventoryItemId, delta: 1 }] }).expect(400);
      // Ítems o bodegas de otra empresa no existen para esta.
      await adjust({ locationId: lima.id, reason: 'correction', changes: [{ inventoryItemId: s.inventoryItemId, delta: 1 }] }, b.agent)
        .expect(404);
      await b.agent
        .post(`/tenants/${b.slug}/inventory/adjustments`)
        .send({ locationId: lima.id, reason: 'correction', changes: [{ inventoryItemId: s.inventoryItemId, delta: 1 }] })
        .expect(404);

      // 20 ajustes simultáneos de +1: el bloqueo de fila no pierde ninguno.
      await Promise.all(
        Array.from({ length: 20 }, () =>
          adjust({ locationId: lima.id, reason: 'correction', changes: [{ inventoryItemId: m.inventoryItemId, delta: 1 }] }).expect(200),
        ),
      );
      expect((await a.agent.get(`${t}/inventory?locationId=${lima.id}&q=p-m`).expect(200)).body.items[0].available).toBe(24);

      // Kardex: más reciente primero, con cantidad resultante, motivo, nota y usuario.
      const kardex = (await a.agent.get(`${t}/inventory/adjustments?inventoryItemId=${s.inventoryItemId}&locationId=${lima.id}`).expect(200))
        .body;
      expect(kardex.items.map((k: { delta: number; quantityAfter: number; reason: string }) => [k.delta, k.quantityAfter, k.reason])).toEqual([
        [-2, 8, 'cycle_count_available'],
        [10, 10, 'received'],
      ]);
      expect(kardex.items[1]).toMatchObject({ note: 'Guía 001', locationCode: 'LIMA', variantTitle: 'S', userName: 'Ana Prueba', source: 'ERP' });

      // Una bodega con stock no se puede eliminar; sin stock, sí.
      await a.agent.delete(`${t}/locations/${cusco.id}`).expect(409);
      await adjust({ locationId: cusco.id, reason: 'correction', changes: [{ inventoryItemId: s.inventoryItemId, quantity: 0 }] }).expect(200);
      await a.agent.delete(`${t}/locations/${cusco.id}`).expect(204);
      // Bodega eliminada: ya no admite ajustes.
      await adjust({ locationId: cusco.id, reason: 'received', changes: [{ inventoryItemId: s.inventoryItemId, delta: 1 }] }).expect(404);
    });

    it('categorías: taxonomía de Shopify (navegar, buscar sin tildes) y categoría del producto', async () => {
      // La rama de snowboard se asegura en beforeAll.
      const a = await registerCompany('Empresa Categorías E2E');
      const t = `/tenants/${a.slug}`;
      const roots = (await a.agent.get(`${t}/taxonomy/categories`).expect(200)).body;
      expect(roots).toContainEqual(expect.objectContaining({ id: 'gid://shopify/TaxonomyCategory/sg', name: 'Equipamiento deportivo', level: 0 }));
      const children = (await a.agent.get(`${t}/taxonomy/categories?parentId=gid://shopify/TaxonomyCategory/sg-4-17`).expect(200)).body;
      expect(children).toContainEqual(expect.objectContaining({ id: 'gid://shopify/TaxonomyCategory/sg-4-17-2', name: 'Esquí y snowboard', isLeaf: false }));
      // Sin tildes ni mayúsculas; lo que tiene las palabras en su propio nombre va primero.
      const found = (await a.agent.get(`${t}/taxonomy/categories?q=${encodeURIComponent('TABLAS Snowboard')}`).expect(200)).body;
      expect(found[0]).toMatchObject({ id: 'gid://shopify/TaxonomyCategory/sg-4-17-2-17', name: 'Tablas de snowboard' });
      const accents = (await a.agent.get(`${t}/taxonomy/categories?q=${encodeURIComponent('esqui y snowboard')}`).expect(200)).body;
      expect(accents.map((c: { id: string }) => c.id)).toContain('gid://shopify/TaxonomyCategory/sg-4-17-2');
      await a.agent.get(`${t}/taxonomy/categories?parentId=${encodeURIComponent("x'; drop")}`).expect(400);

      const base = { title: 'Tabla', variants: [{ optionValues: [], price: '10' }] };
      // Se acepta el código corto o el GID; se guarda y devuelve con su ruta completa.
      const product = (await a.agent.post(`${t}/products`).send({ ...base, categoryId: 'sg-4-17-2-17' }).expect(201)).body;
      expect(product.category).toMatchObject({
        id: 'gid://shopify/TaxonomyCategory/sg-4-17-2-17',
        name: 'Tablas de snowboard',
        fullName: expect.stringMatching(/^Equipamiento deportivo > .* > Tablas de snowboard$/),
      });
      // Una categoría que no existe: 400. Sin categoría: null.
      await a.agent.post(`${t}/products`).send({ ...base, categoryId: 'gid://shopify/TaxonomyCategory/zz-999' }).expect(400);
      await a.agent.post(`${t}/products`).send({ ...base, categoryId: 'no válida' }).expect(400);
      const cleared = (
        await a.agent
          .put(`${t}/products/${product.id}`)
          .send({ ...base, categoryId: '', variants: [{ id: product.variants[0].id, optionValues: [], price: '10' }] })
          .expect(200)
      ).body;
      expect(cleared.category).toBeNull();
    });

    it('productos: stock inicial por bodega, inventario en la lista, aduana, acciones en bloque y sugerencias', async () => {
      const a = await registerCompany('Empresa Lista E2E');
      const t = `/tenants/${a.slug}`;
      const lima = (await a.agent.post(`${t}/locations`).send({ code: 'LIMA', name: 'Bodega Lima' }).expect(201)).body;
      const cusco = (await a.agent.post(`${t}/locations`).send({ code: 'CUSCO', name: 'Bodega Cusco' }).expect(201)).body;

      const created = (
        await a.agent
          .post(`${t}/products`)
          .send({
            title: 'Polera',
            vendor: 'Marca X',
            productType: 'Poleras',
            tags: ['verano'],
            options: [{ name: 'Talla', values: ['S', 'M'] }],
            variants: [
              {
                optionValues: ['S'],
                price: '10',
                countryCodeOfOrigin: 'pe',
                harmonizedSystemCode: '610910',
                quantities: [
                  { locationId: lima.id, quantity: 5 },
                  { locationId: cusco.id, quantity: 2 },
                ],
              },
              { optionValues: ['M'], price: '10', quantities: [{ locationId: lima.id, quantity: 0 }] },
            ],
          })
          .expect(201)
      ).body;
      const [s, m] = created.variants;
      expect(s).toMatchObject({ available: 7, countryCodeOfOrigin: 'PE', harmonizedSystemCode: '610910' });
      expect(s.levels).toEqual([
        { locationId: cusco.id, available: 2 },
        { locationId: lima.id, available: 5 },
      ]);
      expect(m).toMatchObject({ available: 0, levels: [] });
      // El stock inicial queda en el kardex como "initial".
      const kardex = (await a.agent.get(`${t}/inventory/adjustments?inventoryItemId=${s.inventoryItemId}`).expect(200)).body;
      expect(kardex.items.map((k: { reason: string; delta: number }) => [k.reason, k.delta]).sort()).toEqual([
        ['initial', 2],
        ['initial', 5],
      ]);
      // "initial" no es un motivo de ajuste manual.
      await a.agent
        .post(`${t}/inventory/adjustments`)
        .send({ locationId: lima.id, reason: 'initial', changes: [{ inventoryItemId: s.inventoryItemId, delta: 1 }] })
        .expect(400);
      // Bodega inválida al crear: no se crea nada.
      await a.agent
        .post(`${t}/products`)
        .send({ title: 'Otro', variants: [{ optionValues: [], price: '1', quantities: [{ locationId: 999999, quantity: 1 }] }] })
        .expect(400);
      expect((await a.agent.get(`${t}/products`).expect(200)).body.total).toBe(1);

      // Lista: "7 en existencias para 2 variantes"; un producto sin seguimiento: 0 variantes con stock.
      await a.agent.post(`${t}/products`).send({ title: 'Servicio', variants: [{ optionValues: [], price: '5', tracked: false }] }).expect(201);
      const list = (await a.agent.get(`${t}/products`).expect(200)).body.items;
      expect(list.find((p: { title: string }) => p.title === 'Polera')).toMatchObject({ trackedVariants: 2, available: 7 });
      expect(list.find((p: { title: string }) => p.title === 'Servicio')).toMatchObject({ trackedVariants: 0, available: 0 });

      // Sugerencias del formulario.
      expect((await a.agent.get(`${t}/products/facets`).expect(200)).body).toEqual({
        productTypes: ['Poleras'],
        vendors: ['Marca X'],
        tags: ['verano'],
      });

      // Acciones en bloque.
      const ids = list.map((p: { id: number }) => p.id);
      expect((await a.agent.post(`${t}/products/bulk`).send({ action: 'archive', ids: [...ids, 999999] }).expect(200)).body).toEqual({
        affected: 2,
      });
      expect((await a.agent.get(`${t}/products?status=ARCHIVED`).expect(200)).body.total).toBe(2);
      await a.agent.post(`${t}/products/bulk`).send({ action: 'publicar', ids }).expect(400);
      expect((await a.agent.post(`${t}/products/bulk`).send({ action: 'delete', ids }).expect(200)).body.affected).toBe(2);
      expect((await a.agent.get(`${t}/products`).expect(200)).body.total).toBe(0);
    });

    it('exportar productos: CSV con el formato de Shopify (todos, ids, filtros), BOM para Excel y aislado por empresa', async () => {
      const a = await registerCompany('Empresa Export E2E');
      const b = await registerCompany('Empresa Export B E2E');
      const t = `/tenants/${a.slug}`;
      const polera = (
        await a.agent
          .post(`${t}/products`)
          .send({
            title: 'Polera, básica',
            description: '<p>Algodón "peruano"</p>',
            vendor: 'Marca X',
            tags: ['verano', 'algodón'],
            options: [{ name: 'Talla', values: ['S', 'M'] }],
            variants: [
              { optionValues: ['S'], price: '19.9', sku: 'EXP-S', weight: '0.25', weightUnit: 'KILOGRAMS' },
              { optionValues: ['M'], price: '21', sku: 'EXP-M', inventoryPolicy: 'CONTINUE' },
            ],
          })
          .expect(201)
      ).body;
      await a.agent
        .post(`${t}/products`)
        .send({ title: 'Taza', status: 'DRAFT', variants: [{ optionValues: [], price: '8', sku: 'EXP-T' }] })
        .expect(201);
      const otra = (await b.agent.post(`/tenants/${b.slug}/products`).send({ title: 'Ajeno', variants: [{ optionValues: [], price: '1' }] }).expect(201)).body;

      const exportCsv = async (body: object) => {
        const res = await a.agent
          .post(`${t}/products/export`)
          .send(body)
          .buffer(true)
          .parse((r, done) => {
            const parts: Buffer[] = [];
            r.on('data', (c: Buffer) => parts.push(c));
            r.on('end', () => done(null, Buffer.concat(parts).toString('utf8')));
          })
          .expect(200);
        return { res, text: res.body as string };
      };

      // Todos (Excel): BOM, encabezados de Shopify, filas por variante; el más reciente primero.
      const all = await exportCsv({});
      expect(all.res.headers['content-type']).toContain('text/csv');
      expect(all.res.headers['content-disposition']).toMatch(new RegExp(`attachment; filename="productos_${a.slug}_\\d{4}-\\d{2}-\\d{2}\\.csv"`));
      expect(all.res.headers['x-product-count']).toBe('2');
      expect(all.text.startsWith('﻿Title,URL handle,Description,Vendor,Product category,Type,Tags,Status,SKU,')).toBe(true);
      const lines = all.text.trimEnd().split('\n');
      expect(lines).toHaveLength(4); // encabezado + taza + 2 variantes de la polera
      expect(lines[1]).toMatch(/^Taza,taza,,,,,,draft,EXP-T,,Title,Default Title,/);
      expect(lines[2]).toMatch(/^"Polera, básica",polera-basica,"<p>Algodón ""peruano""<\/p>",Marca X,,,"verano, algodón",active,EXP-S,,Talla,S,/);
      expect(lines[2]).toContain(',19.90,,,true,shopify,deny,250,kg,true,manual,');
      expect(lines[3]).toMatch(/^,polera-basica,,,,,,,EXP-M,,,M,/);
      expect(lines[3]).toContain(',continue,');
      expect(all.text).not.toContain('Ajeno');

      // Sin formato: sin BOM. Por ids (los de otra empresa se ignoran) y por búsqueda/estado.
      const byIds = await exportCsv({ ids: [polera.id, otra.id], format: 'plain' });
      expect(byIds.text.startsWith('Title,')).toBe(true);
      expect(byIds.res.headers['x-product-count']).toBe('1');
      expect(byIds.text).toContain('EXP-S');
      expect(byIds.text).not.toContain('EXP-T');
      expect((await exportCsv({ q: 'taza' })).res.headers['x-product-count']).toBe('1');
      expect((await exportCsv({ status: 'ACTIVE' })).text).not.toContain('EXP-T');
      expect((await exportCsv({ q: 'no-existe' })).text.trimEnd().split('\n')).toHaveLength(1); // solo encabezado

      await a.agent.post(`${t}/products/export`).send({ format: 'xlsx' }).expect(400);
      await a.agent.post(`${t}/products/export`).send({ ids: [] }).expect(400);
      await a.agent.post(`${t}/products/export`).send({ shop: 'no-existe' }).expect(404);
      await b.agent.post(`${t}/products/export`).send({}).expect(404);
    });

    it('multimedia: sube imágenes verificando los bytes, las asigna al producto y las sirve solo a la empresa', async () => {
      const a = await registerCompany('Empresa Media E2E');
      const b = await registerCompany('Empresa Media B E2E');
      const t = `/tenants/${a.slug}`;
      const png = Buffer.alloc(64);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
      png.writeUInt32BE(800, 16);
      png.writeUInt32BE(600, 20);

      const uploaded = (await a.agent.post(`${t}/media`).attach('file', png, 'foto.png').expect(201)).body;
      expect(uploaded).toMatchObject({ mimeType: 'image/png', width: 800, height: 600, fileSize: 64, alt: null, filename: 'foto.png' });
      // El nombre en UTF-8 llega en un campo aparte (el del archivo multipart puede llegar mal codificado).
      const other = Buffer.concat([png, Buffer.from([1])]);
      const named = (await a.agent.post(`${t}/media`).field('filename', 'carpeta/Póster ñandú.png').attach('file', other, 'x.png').expect(201)).body;
      expect(named.filename).toBe('Póster ñandú.png');
      expect(uploaded.url).toBe(`/tenants/${a.slug}/media/${uploaded.id}/file`);
      // Mismo archivo otra vez: se reutiliza (sin duplicados).
      expect((await a.agent.post(`${t}/media`).attach('file', png, 'otra.png').expect(201)).body.id).toBe(uploaded.id);
      // Un HTML disfrazado de .jpg se rechaza por sus bytes; sin archivo, 400.
      await a.agent.post(`${t}/media`).attach('file', Buffer.from('<html><script>alert(1)</script></html>'), 'foto.jpg').expect(415);
      await a.agent.post(`${t}/media`).expect(400);

      // Se sirve con su tipo real; otra empresa no puede verla.
      const file = await a.agent.get(`${t}/media/${uploaded.id}/file`).expect(200);
      expect(file.headers['content-type']).toBe('image/png');
      expect(file.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(file.body as Buffer, png)).toBe(0);
      await b.agent.get(`/tenants/${b.slug}/media/${uploaded.id}/file`).expect(404);

      // Producto con imágenes (en orden, con texto alternativo) y descripción HTML limpiada.
      const product = (
        await a.agent
          .post(`${t}/products`)
          .send({
            title: 'Polera',
            description: '<p onclick="x()">Algodón <strong>100%</strong></p><script>alert(1)</script>',
            media: [{ id: uploaded.id, alt: 'Polera roja de frente' }],
            variants: [{ optionValues: [], price: '10' }],
          })
          .expect(201)
      ).body;
      expect(product.description).toBe('<p>Algodón <strong>100%</strong></p>');
      expect(product.media).toEqual([{ ...uploaded, alt: 'Polera roja de frente' }]);
      expect((await a.agent.get(`${t}/products`).expect(200)).body.items[0].imageUrl).toBe(uploaded.url);
      // Detalle (como en Shopify): en cuántos productos se usa; se puede renombrar.
      expect((await a.agent.get(`${t}/media/${uploaded.id}`).expect(200)).body).toMatchObject({ filename: 'foto.png', usage: { products: 1 } });
      expect((await a.agent.get(`${t}/media/${named.id}`).expect(200)).body.usage).toEqual({ products: 0 });
      const renamed = (await a.agent.patch(`${t}/media/${uploaded.id}`).send({ filename: '  Polera frente.png ' }).expect(200)).body;
      expect(renamed).toMatchObject({ filename: 'Polera frente.png', usage: { products: 1 } });
      await a.agent.patch(`${t}/media/${uploaded.id}`).send({ filename: '../etc/passwd' }).expect(400);
      await a.agent.patch(`${t}/media/${uploaded.id}`).send({ filename: '' }).expect(400);
      await b.agent.get(`/tenants/${b.slug}/media/${uploaded.id}`).expect(404);
      await b.agent.patch(`/tenants/${b.slug}/media/${uploaded.id}`).send({ filename: 'x.png' }).expect(404);
      // Una imagen de otra empresa no se puede asignar.
      const foreign = (await b.agent.post(`/tenants/${b.slug}/media`).attach('file', png, 'x.png').expect(201)).body;
      await a.agent
        .put(`${t}/products/${product.id}`)
        .send({ title: 'Polera', media: [{ id: foreign.id }], variants: [{ id: product.variants[0].id, optionValues: [], price: '10' }] })
        .expect(400);
      // Quitar las imágenes.
      const cleared = (
        await a.agent
          .put(`${t}/products/${product.id}`)
          .send({ title: 'Polera', media: [], variants: [{ id: product.variants[0].id, optionValues: [], price: '10' }] })
          .expect(200)
      ).body;
      expect(cleared.media).toEqual([]);
    });

    it('productos: opciones y variantes, SKU único, edición que conserva variantes y concurrencia', async () => {
      const a = await registerCompany('Empresa Catalogo E2E');
      const b = await registerCompany('Empresa Catalogo B E2E');
      const base = `/tenants/${a.slug}/products`;

      // Sin opciones: una sola variante "Default Title".
      const simple = (
        await a.agent
          .post(base)
          .send({ title: 'Taza Blanca', variants: [{ optionValues: [], sku: 'TAZA-01', price: '12.5', cost: '4' }] })
          .expect(201)
      ).body;
      expect(simple).toMatchObject({ handle: 'taza-blanca', status: 'ACTIVE', currency: 'USD', version: 1, options: [] });
      expect(simple.variants).toMatchObject([
        { title: 'Default Title', sku: 'TAZA-01', price: '12.50', cost: '4', tracked: true, inventoryPolicy: 'DENY', compareAtPrice: null },
      ]);

      // Como en Shopify: precio obligatorio (0 vale), precio comparativo mayor que el precio, URL y SEO editables.
      await a.agent.post(base).send({ title: 'Sin precio', variants: [{ optionValues: [] }] }).expect(400);
      await a.agent.post(base).send({ title: 'Comparativo', variants: [{ optionValues: [], price: '10', compareAtPrice: '9' }] }).expect(400);
      const custom = (
        await a.agent
          .post(base)
          .send({
            title: 'Gorro',
            handle: 'Gorro-Lana',
            seoTitle: 'Gorro de lana',
            seoDescription: 'Abrigado',
            variants: [{ optionValues: [], price: '0', compareAtPrice: '15', inventoryPolicy: 'CONTINUE' }],
          })
          .expect(201)
      ).body;
      expect(custom).toMatchObject({ handle: 'gorro-lana', seoTitle: 'Gorro de lana', seoDescription: 'Abrigado' });
      expect(custom.variants[0]).toMatchObject({ price: '0', compareAtPrice: '15', inventoryPolicy: 'CONTINUE' });
      await a.agent.post(base).send({ title: 'Otro', handle: 'gorro-lana', variants: [{ optionValues: [], price: '1' }] }).expect(409);
      await a.agent
        .put(`${base}/${simple.id}`)
        .send({ title: 'Taza Blanca', handle: 'gorro-lana', variants: [{ id: simple.variants[0].id, optionValues: [], sku: 'TAZA-01', price: '12.5' }] })
        .expect(409);
      await a.agent.delete(`${base}/${custom.id}`).expect(204);

      // Con opciones: valores normalizados según la opción; validaciones de combinaciones.
      const shirt = {
        status: 'DRAFT',
        title: 'Polera Básica',
        vendor: 'Marca X',
        tags: ['verano', 'Verano', 'algodón'],
        options: [
          { name: 'Color', values: ['Rojo', 'Azul'] },
          { name: 'Talla', values: ['S', 'M'] },
        ],
        variants: [
          { optionValues: ['rojo', 'S'], sku: 'POL-R-S', price: '20' },
          { optionValues: ['Rojo', 'M'], sku: 'POL-R-M', price: '22.9' },
          { optionValues: ['Azul', 'S'], sku: 'POL-A-S', price: '20' },
        ],
      };
      await a.agent.post(base).send({ ...shirt, variants: [...shirt.variants, { optionValues: ['Verde', 'S'] }] }).expect(400);
      await a.agent.post(base).send({ ...shirt, variants: [shirt.variants[0], { ...shirt.variants[0], sku: 'OTRO' }] }).expect(400);
      // SKU ya usado por otro producto (sin distinguir mayúsculas): 409 con mensaje claro.
      const dup = await a.agent.post(base).send({ ...shirt, variants: [{ ...shirt.variants[0], sku: 'taza-01' }] }).expect(409);
      expect(dup.body.message).toContain('Taza Blanca');

      const created = (await a.agent.post(base).send(shirt).expect(201)).body;
      expect(created.tags).toEqual(['Verano', 'algodón']);
      expect(created.variants.map((v: { title: string }) => v.title)).toEqual(['Rojo / S', 'Rojo / M', 'Azul / S']);
      expect(created.variants[1]).toMatchObject({ optionValues: ['Rojo', 'M'], price: '22.90' });

      // Lista: rango de precios, búsqueda por SKU, filtro por estado.
      const list = (await a.agent.get(base).expect(200)).body;
      expect(list.total).toBe(2);
      expect(list.items.find((p: { id: number }) => p.id === created.id)).toMatchObject({
        variantsCount: 3,
        minPrice: '20',
        maxPrice: '22.90',
        status: 'DRAFT',
      });
      expect((await a.agent.get(`${base}?q=pol-a`).expect(200)).body.items.map((p: { id: number }) => p.id)).toEqual([created.id]);
      expect((await a.agent.get(`${base}?status=ACTIVE`).expect(200)).body.items.map((p: { id: number }) => p.id)).toEqual([simple.id]);
      expect((await a.agent.get(`${base}?status=raro`).expect(200)).body.total).toBe(2); // filtro inválido = sin filtro

      // Editar: se conserva la variante con id (mismo ítem), se quita otra, se agrega una y se intercambian SKUs.
      const [rs, rm] = created.variants;
      const edited = (
        await a.agent
          .put(`${base}/${created.id}`)
          .send({
            ...shirt,
            title: 'Polera Premium',
            version: created.version,
            options: [
              { name: 'Color', values: ['Rojo', 'Azul', 'Negro'] },
              { name: 'Talla', values: ['S', 'M'] },
            ],
            variants: [
              { id: rs.id, optionValues: ['Rojo', 'S'], sku: 'POL-R-M', price: '25' },
              { id: rm.id, optionValues: ['Rojo', 'M'], sku: 'POL-R-S', price: '25' },
              { optionValues: ['Negro', 'M'], sku: 'POL-N-M', price: '30' },
            ],
          })
          .expect(200)
      ).body;
      expect(edited).toMatchObject({ title: 'Polera Premium', handle: 'polera-basica', version: 2 });
      expect(edited.variants.map((v: { id: number; sku: string }) => [v.id, v.sku])).toEqual([
        [rs.id, 'POL-R-M'],
        [rm.id, 'POL-R-S'],
        [expect.any(Number), 'POL-N-M'],
      ]);
      // El SKU de la variante quitada queda libre.
      await a.agent
        .put(`${base}/${simple.id}`)
        .send({ title: 'Taza Blanca', variants: [{ id: simple.variants[0].id, optionValues: [], sku: 'POL-A-S', price: '12.5' }] })
        .expect(200);

      // Edición con una versión vieja: 409 (otra persona guardó antes).
      await a.agent.put(`${base}/${created.id}`).send({ ...shirt, version: created.version }).expect(409);
      // Una variante de otro producto no se puede "adoptar".
      await a.agent
        .put(`${base}/${created.id}`)
        .send({ title: 'X', variants: [{ id: simple.variants[0].id, optionValues: [], price: '1' }] })
        .expect(400);

      // Otra empresa no lo ve; baja lógica.
      await b.agent.get(`/tenants/${b.slug}/products/${created.id}`).expect(404);
      await a.agent.delete(`${base}/${created.id}`).expect(204);
      await a.agent.get(`${base}/${created.id}`).expect(404);
      expect((await a.agent.get(base).expect(200)).body.total).toBe(1);
      // Su handle y sus SKU quedan libres (POL-A-S ahora es de la taza: sigue ocupado).
      await a.agent.post(base).send(shirt).expect(409);
      const again = (await a.agent.post(base).send({ ...shirt, variants: shirt.variants.slice(0, 2) }).expect(201)).body;
      expect(again.handle).toBe('polera-basica');
    });
  });

  describe('usuarios e invitaciones', () => {
    const tokenOf = (url: string) => url.split('/invite/')[1];

    it('invitar -> aceptar (cuenta nueva) -> permisos -> cambiar rol -> quitar', async () => {
      const owner = request.agent(app.getHttpServer());
      const ownerEmail = `e2e-owner-${Date.now()}@example.com`;
      createdEmails.push(ownerEmail);
      const reg = await owner
        .post('/auth/register').set('X-Forwarded-For', nextIp())
        .send({ companyName: 'Empresa Equipo E2E', firstName: 'Olga', lastName: 'Dueña', email: ownerEmail, password: 'clave-segura-123' })
        .expect(201);
      const slug = reg.body.memberships[0].slug as string;
      const shop = (await owner.post(`/tenants/${slug}/shops`).send({ name: 'Tienda Norte', currencyCode: 'USD' }).expect(201)).body;
      await owner.post(`/tenants/${slug}/shops`).send({ name: 'Tienda Sur', currencyCode: 'USD' }).expect(201);

      // Invitar como Solo lectura con acceso solo a "Tienda Norte"
      const guestEmail = `e2e-guest-${Date.now()}@example.com`;
      createdEmails.push(guestEmail);
      const invite = await owner
        .post(`/tenants/${slug}/invitations`)
        .send({ email: guestEmail, roleName: 'Solo lectura', allShopsAccess: false, shopIds: [shop.id] })
        .expect(201);
      expect(invite.body).toMatchObject({ status: 'pending', role: 'Solo lectura', allShopsAccess: false, shopIds: [shop.id] });
      const token = tokenOf(invite.body.inviteUrl);
      await owner.post(`/tenants/${slug}/invitations`).send({ email: guestEmail, roleName: 'Solo lectura', allShopsAccess: true }).expect(409);

      // Pantalla pública y aceptación con cuenta nueva
      const preview = await request(app.getHttpServer()).get(`/invitations/${token}`).expect(200);
      expect(preview.body).toMatchObject({ companyName: 'Empresa Equipo E2E', email: guestEmail, userExists: false });
      const guest = request.agent(app.getHttpServer());
      await guest.post(`/invitations/${token}/accept`).send({ firstName: 'Gabi', lastName: 'Invitada', password: 'corta' }).expect(400);
      expect((await guest.post(`/invitations/${token}/accept`).send({ firstName: 'Gabi', lastName: 'Invitada', password: 'clave-segura-123' }).expect(200)).body).toEqual({ slug });
      await request(app.getHttpServer()).post(`/invitations/${token}/accept`).send({ password: 'clave-segura-123' }).expect(410);

      // La invitada (Solo lectura) ve solo su tienda y no puede gestionar usuarios
      const guestShops = (await guest.get(`/tenants/${slug}/shops`).expect(200)).body.items;
      expect(guestShops.map((s: { name: string }) => s.name)).toEqual(['Tienda Norte']);
      await guest.get(`/tenants/${slug}/members`).expect(403);
      await guest.post(`/tenants/${slug}/shops`).send({ name: 'No permitida', currencyCode: 'USD' }).expect(403);

      // El dueño la ve, la asciende a Administradora con todas las tiendas
      const members = (await owner.get(`/tenants/${slug}/members`).expect(200)).body.items;
      expect((await owner.get(`/tenants/${slug}/members?q=gabi`).expect(200)).body.total).toBe(1);
      const guestMember = members.find((m: { email: string }) => m.email === guestEmail);
      const ownerMember = members.find((m: { isYou: boolean }) => m.isYou);
      expect(guestMember).toMatchObject({ role: 'Solo lectura', allShopsAccess: false, shopIds: [shop.id] });
      await owner.patch(`/tenants/${slug}/members/${guestMember.tenantUserId}`).send({ roleName: 'Administrador', allShopsAccess: true }).expect(204);
      expect((await guest.get(`/tenants/${slug}/shops`).expect(200)).body.total).toBe(2);

      // Reglas: la Administradora no toca al Dueño ni otorga Dueño; el Dueño no se cambia a sí mismo
      await guest.patch(`/tenants/${slug}/members/${ownerMember.tenantUserId}`).send({ roleName: 'Solo lectura', allShopsAccess: true }).expect(403);
      await guest
        .post(`/tenants/${slug}/invitations`)
        .send({ email: `x-${Date.now()}@example.com`, roleName: 'OWNER', allShopsAccess: true })
        .expect(403);
      await owner.patch(`/tenants/${slug}/members/${ownerMember.tenantUserId}`).send({ roleName: 'Solo lectura', allShopsAccess: true }).expect(403);

      // Quitar a la invitada: pierde el acceso al instante
      await owner.delete(`/tenants/${slug}/members/${guestMember.tenantUserId}`).expect(204);
      await guest.get(`/tenants/${slug}/shops`).expect(404);
    });

    it('reenviar invalida el link anterior; cancelar lo invalida; cuenta existente acepta con su contraseña', async () => {
      const owner = request.agent(app.getHttpServer());
      const ownerEmail = `e2e-owner2-${Date.now()}@example.com`;
      createdEmails.push(ownerEmail);
      const slug = (
        await owner
          .post('/auth/register').set('X-Forwarded-For', nextIp())
          .send({ companyName: 'Empresa Links E2E', firstName: 'Omar', lastName: 'Dueño', email: ownerEmail, password: 'clave-segura-123' })
          .expect(201)
      ).body.memberships[0].slug as string;

      // Invitar a alguien que YA tiene cuenta (el dueño de la otra prueba no; se usa una cuenta nueva)
      const existingEmail = `e2e-existing-${Date.now()}@example.com`;
      createdEmails.push(existingEmail);
      await request(app.getHttpServer())
        .post('/auth/register').set('X-Forwarded-For', nextIp())
        .send({ companyName: 'Otra Empresa E2E', firstName: 'Eva', lastName: 'Existente', email: existingEmail, password: 'clave-segura-123' })
        .expect(201);

      const first = (await owner.post(`/tenants/${slug}/invitations`).send({ email: existingEmail, roleName: 'Contabilidad', allShopsAccess: true }).expect(201)).body;
      const resent = (await owner.post(`/tenants/${slug}/invitations/${first.id}/resend`).expect(200)).body;
      await request(app.getHttpServer()).get(`/invitations/${tokenOf(first.inviteUrl)}`).expect(404); // link viejo ya no sirve

      const preview = (await request(app.getHttpServer()).get(`/invitations/${tokenOf(resent.inviteUrl)}`).expect(200)).body;
      expect(preview.userExists).toBe(true);
      await request(app.getHttpServer()).post(`/invitations/${tokenOf(resent.inviteUrl)}/accept`).send({ password: 'incorrecta' }).expect(401);
      const eva = request.agent(app.getHttpServer());
      await eva.post(`/invitations/${tokenOf(resent.inviteUrl)}/accept`).send({ password: 'clave-segura-123' }).expect(200);
      expect((await eva.get('/auth/me').expect(200)).body.memberships).toHaveLength(2); // su empresa + la nueva

      // Cancelar una invitación invalida su link
      const other = (await owner.post(`/tenants/${slug}/invitations`).send({ email: `e2e-cancel-${Date.now()}@example.com`, roleName: 'Solo lectura', allShopsAccess: true }).expect(201)).body;
      await owner.delete(`/tenants/${slug}/invitations/${other.id}`).expect(204);
      await request(app.getHttpServer()).get(`/invitations/${tokenOf(other.inviteUrl)}`).expect(410);
      expect((await owner.get(`/tenants/${slug}/invitations`).expect(200)).body.total).toBe(0);
    });
  });

  describe('roles personalizados', () => {
    it('crear, asignar, editar (efecto inmediato), proteger predefinidos y no borrar en uso', async () => {
      const owner = request.agent(app.getHttpServer());
      const ownerEmail = `e2e-roles-${Date.now()}@example.com`;
      createdEmails.push(ownerEmail);
      const slug = (
        await owner
          .post('/auth/register')
          .set('X-Forwarded-For', nextIp())
          .send({ companyName: 'Empresa Roles E2E', firstName: 'Rita', lastName: 'Dueña', email: ownerEmail, password: 'clave-segura-123' })
          .expect(201)
      ).body.memberships[0].slug as string;
      const rolesUrl = `/tenants/${slug}/roles`;

      // Validaciones: nombre reservado, permiso inexistente, sin permisos
      await owner.post(rolesUrl).send({ name: 'Owner', permissions: ['orders:read'] }).expect(400);
      await owner.post(rolesUrl).send({ name: 'Raro', permissions: ['*'] }).expect(400);
      await owner.post(rolesUrl).send({ name: 'Vacío', permissions: [] }).expect(400);

      // Crear "Vendedor" (solo ver órdenes) y verlo junto a los predefinidos
      await owner.post(rolesUrl).send({ name: 'Vendedor', description: 'Atiende ventas', permissions: ['orders:read'] }).expect(201);
      await owner.post(rolesUrl).send({ name: 'Vendedor', permissions: ['orders:read'] }).expect(409);
      const roles = (await owner.get(rolesUrl).expect(200)).body.items as { id: number; name: string; isSystem: boolean }[];
      expect((await owner.get(`${rolesUrl}/options`).expect(200)).body).toHaveLength(roles.length);
      const vendedor = roles.find((r) => r.name === 'Vendedor')!;
      const ownerRole = roles.find((r) => r.name === 'OWNER')!;
      const readOnly = roles.find((r) => r.name === 'Solo lectura')!;
      expect(vendedor.isSystem).toBe(false);
      // Dueño (sistema) + 4 roles por defecto de la empresa + Vendedor
      expect(roles.filter((r) => r.isSystem).map((r) => r.name)).toEqual(['OWNER']);
      expect(roles).toHaveLength(6);

      // El Dueño (sistema) no se edita ni se borra
      await owner.patch(`${rolesUrl}/${ownerRole.id}`).send({ name: 'Jefe', permissions: ['orders:read'] }).expect(403);
      await owner.delete(`${rolesUrl}/${ownerRole.id}`).expect(403);
      // Los roles por defecto de la empresa SÍ se editan (y se borran si no están en uso)
      await owner.patch(`${rolesUrl}/${readOnly.id}`).send({ name: 'Solo lectura', permissions: ['orders:read'] }).expect(204);
      await owner.delete(`${rolesUrl}/${readOnly.id}`).expect(204);

      // Invitar con el rol propio y aceptar
      const email = `e2e-vendedor-${Date.now()}@example.com`;
      createdEmails.push(email);
      const invite = (await owner.post(`/tenants/${slug}/invitations`).send({ email, roleName: 'Vendedor', allShopsAccess: true }).expect(201)).body;
      const seller = request.agent(app.getHttpServer());
      await seller
        .post(`/invitations/${invite.inviteUrl.split('/invite/')[1]}/accept`)
        .send({ firstName: 'Vale', lastName: 'Vendedora', password: 'clave-segura-123' })
        .expect(200);
      await seller.post(`/tenants/${slug}/shops`).send({ name: 'No puede', currencyCode: 'USD' }).expect(403);

      // Conteo de miembros por rol (Dueño: 1, Vendedor: 1)
      const counts = Object.fromEntries(
        ((await owner.get(rolesUrl).expect(200)).body.items as { name: string; membersCount: number }[]).map((r) => [r.name, r.membersCount]),
      );
      expect(counts).toMatchObject({ OWNER: 1, Vendedor: 1, Administrador: 0 });

      // Darle "Tiendas" al rol: el vendedor puede crear tiendas AL INSTANTE (sin volver a entrar)
      await owner.patch(`${rolesUrl}/${vendedor.id}`).send({ name: 'Vendedor', permissions: ['orders:read', 'shops:manage'] }).expect(204);
      await seller.post(`/tenants/${slug}/shops`).send({ name: 'Ahora sí', currencyCode: 'USD' }).expect(201);

      // En uso: no se puede borrar
      await owner.delete(`${rolesUrl}/${vendedor.id}`).expect(409);
    });
  });

  // Debe ir AL FINAL: agota el límite de login de esta IP para el resto del archivo.
  it('POST /auth/login responde 429 al superar el límite por IP', async () => {
    // Otros tests ya consumieron parte del límite: se envían intentos hasta recibir 429.
    const server = app.getHttpServer();
    const statuses: number[] = [];
    for (let i = 0; i <= AUTH_LIMITS.login.limit; i++) {
      const res = await request(server).post('/auth/login').send({ email: 'nadie@example.com', password: 'x' });
      statuses.push(res.status);
      if (res.status === 429) break;
    }
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.slice(0, -1).every((s) => s === 401)).toBe(true);

    // Cualquier otra ruta sigue respondiendo: el límite estricto es solo para el login.
    await request(server).get('/health').expect(200);
  });
});
