import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE } from '../../modules/identity/auth/session-cookie.js';

// Documentación OpenAPI en /docs (solo fuera de producción).
// Los esquemas Zod usados con @Body({ schema }) aparecen automáticamente.
export function setupSwagger(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Shopify ERP API')
    .setDescription(
      'API del ERP multitenant para administrar varias tiendas Shopify.\n\n' +
        '1. Inicia sesión con POST /auth/login (queda la cookie de sesión).\n' +
        '2. En las rutas /tenants/{tenant}/..., `tenant` es el slug de tu empresa (ej. yisuslab).',
    )
    .setVersion('0.1.0')
    .addCookieAuth(SESSION_COOKIE)
    .build();

  SwaggerModule.setup('docs', app, () => withPathParams(SwaggerModule.createDocument(app, config)), {
    swaggerOptions: { withCredentials: true, persistAuthorization: true },
  });
}

/**
 * Parámetros de ruta que leen los guards (no un @Param del handler, como {tenant} en TenantGuard):
 * Swagger no los conoce y no muestra dónde escribirlos (la llamada iría a /tenants/{tenant}/... literal).
 * Se agregan a toda ruta que los tenga y no los declare.
 */
function withPathParams(document: OpenAPIObject): OpenAPIObject {
  const described: Record<string, string> = {
    tenant: 'Slug de la empresa (ej. yisuslab). Lo ves en la URL del ERP: localhost:3000/{tenant}/all',
  };
  for (const [path, item] of Object.entries(document.paths)) {
    const names = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    for (const operation of [item.get, item.post, item.put, item.patch, item.delete]) {
      if (!operation) continue;
      operation.parameters ??= [];
      for (const name of names) {
        const declared = operation.parameters.some((p) => 'in' in p && p.in === 'path' && p.name === name);
        if (!declared) {
          operation.parameters.unshift({ name, in: 'path', required: true, schema: { type: 'string' }, description: described[name] });
        }
      }
    }
  }
  return document;
}
