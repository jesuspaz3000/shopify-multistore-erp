import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.schema.js';
import { type CollectionForShopify, CollectionsService } from '../../catalog/collections/collections.service.js';
import { MediaService } from '../../catalog/media/media.service.js';
import { ShopifyImportRepository } from '../import/shopify-import.repository.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { parseSources, sameConditions, toConditionInput } from './collection-source.mapper.js';
import {
  COLLECTION_CREATE_MUTATION,
  COLLECTION_DELETE_MUTATION,
  COLLECTION_PRODUCTS_QUERY,
  COLLECTION_QUERY,
  COLLECTION_UPDATE_MUTATION,
  type ProductIdPage,
  PUBLICATIONS_QUERY,
  PUBLISH_MUTATION,
  type SavedCollection,
  type ShopifyCollection,
  SOURCE_SELECTIONS_QUERY,
  STAGED_UPLOAD_MUTATION,
  type StagedUploadPayload,
  type UserErrors,
} from './shopify-collection.queries.js';
import { type CollectionPushRow, ShopifyCollectionPushRepository } from './shopify-collection-push.repository.js';

/** Shopify rechazó el envío: se guarda su mensaje y se reintenta más tarde. */
export class ShopifyCollectionRejected extends Error {}

type Target = { tenantId: number; shopId: number };
type Created = { gid: string; imageMediaId: number | null; note: string | null };

const BATCH = 20;
const MAX_ATTEMPTS = 6;
/** Productos elegidos por llamada. */
const SELECTIONS = 250;
const UPLOAD_TIMEOUT_MS = 60_000;

const messages = (errors: UserErrors) => errors.map((e) => e.message).join('; ');
const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
const selection = (gids: string[]) => gids.map((productId) => ({ productId }));

/** Envía a Shopify las colecciones creadas, cambiadas o eliminadas en el ERP (cola shopify_collection_pushes). */
@Injectable()
export class ShopifyCollectionPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifyCollectionPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: ShopifyCollectionPushRepository,
    private readonly links: ShopifyImportRepository,
    private readonly collections: CollectionsService,
    private readonly media: MediaService,
    private readonly connection: ShopifyConnectionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    const every = this.config.get('SHOPIFY_STOCK_PUSH_INTERVAL_MS', { infer: true });
    if (every > 0) {
      this.timer = setInterval(() => void this.processDue(), every);
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Procesa los envíos que tocan ahora. Devuelve cuántos procesó. */
  async processDue(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (;;) {
        const rows = await this.repo.claimDue(BATCH);
        for (const row of rows) await this.push(row);
        processed += rows.length;
        if (rows.length < BATCH) break;
      }
    } catch (error) {
      this.logger.error('Falló el envío de colecciones a Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async push(row: CollectionPushRow): Promise<void> {
    try {
      const collection = await this.collections.forShopify(row.tenantId, row.collectionId);
      const link = await this.repo.link(row.shopId, row.collectionId);
      if (!collection || (collection.row.deletedAt && !link)) return await this.repo.markSkipped(row, 'La colección se eliminó en el ERP');
      if (collection.row.deletedAt) return await this.remove(row, link!.gid);
      if (!link) {
        const { imageMediaId, note } = await this.create(row, collection);
        return await this.repo.transaction((tx) => this.repo.markDone(row, imageMediaId, note, tx));
      }
      await this.update(row, collection, link);
    } catch (error) {
      // Tienda desconectada, Shopify caído o limitando, red, o datos que Shopify no aceptó: se reintenta más tarde.
      const message = error instanceof Error ? error.message : 'Error desconocido';
      if (!(error instanceof HttpException) && !(error instanceof ShopifyCollectionRejected)) {
        this.logger.error(`Envío de la colección ${row.collectionId} falló`, error instanceof Error ? error.stack : error);
      }
      await this.repo.markFailed(row, message, MAX_ATTEMPTS);
    }
  }

  /** Crea la colección en la tienda si aún no está (la usa también el envío de productos) y devuelve su GID. */
  async ensure(target: Target, collectionId: number): Promise<string | undefined> {
    const link = await this.repo.link(target.shopId, collectionId);
    if (link) return link.gid;
    const collection = await this.collections.forShopify(target.tenantId, collectionId);
    return collection && !collection.row.deletedAt ? (await this.create(target, collection)).gid : undefined;
  }

  private async create(target: Target, { row, conditions, productIds }: CollectionForShopify): Promise<Created> {
    const currency = await this.repo.shopCurrency(target.shopId);
    const products = await this.selectedGids(target.shopId, productIds);
    const image = row.imageMediaId ? await this.uploadImage(target, row.imageMediaId) : undefined;
    const [first = [], ...rest] = chunks(products, SELECTIONS);
    const saved = await this.save(target, COLLECTION_CREATE_MUTATION, 'collectionCreate', {
      ...this.details(row),
      ...(image ? { image } : {}),
      // Siempre con su fuente: así después se le pueden agregar condiciones y productos.
      sources: [
        {
          source: {
            title: row.title,
            targetType: 'PRODUCTS',
            inclusion: { matchType: row.matchType, conditions: conditions.map((c) => toConditionInput(c, currency)), selections: selection(first) },
          },
        },
      ],
    });
    // El vínculo se guarda enseguida: si algo falla después, el reintento actualiza esta misma colección.
    await this.link(target, row.id, saved, new Date(saved.updatedAt));
    if (rest.length > 0) await this.updateMembership(target, saved.id, { row, conditions, productIds });
    return { gid: saved.id, imageMediaId: image ? row.imageMediaId : null, note: await this.publish(target, saved.id) };
  }

  private async update(
    push: CollectionPushRow,
    collection: CollectionForShopify,
    link: { gid: string; shopifyUpdatedAt: Date | null; remoteUrl: string | null },
  ): Promise<void> {
    const { row } = collection;
    // Importada antes de que el ERP guardara SEO, orden e imagen: lo que aquí está vacío no borra lo de Shopify.
    const complete = !!link.shopifyUpdatedAt && link.shopifyUpdatedAt.getTime() > 0;
    if (!row.shopifyManaged) await this.updateMembership(push, link.gid, collection);

    let image: Record<string, unknown> = {};
    const sameImage = row.imageMediaId !== null && row.imageMediaId === push.imageMediaId;
    if (row.imageMediaId && !sameImage) {
      const uploaded = await this.uploadImage(push, row.imageMediaId);
      if (uploaded) image = { image: uploaded };
    } else if (!row.imageMediaId && link.remoteUrl) image = { image: null };

    const details = this.details(row);
    if (!complete && !row.sortOrder) delete details.sortOrder;
    if (!complete && !row.seoTitle && !row.seoDescription) delete details.seo;
    const saved = await this.save(push, COLLECTION_UPDATE_MUTATION, 'collectionUpdate', { id: link.gid, ...details, redirectNewHandle: true, ...image });
    await this.link(push, row.id, saved, complete ? new Date(saved.updatedAt) : undefined);
    await this.repo.transaction((tx) => this.repo.markDone(push, row.imageMediaId, null, tx));
  }

  /**
   * Deja en la tienda las condiciones y los productos elegidos del ERP, enviando solo las diferencias. Los
   * productos que el ERP no conoce (no importados) no se quitan.
   */
  private async updateMembership(target: Target, gid: string, { row, conditions, productIds }: CollectionForShopify): Promise<void> {
    const { collection: remote } = await this.connection.graphql<{ collection: ShopifyCollection | null }>(target.tenantId, target.shopId, COLLECTION_QUERY, { id: gid });
    if (!remote) throw new ShopifyCollectionRejected('Shopify: la colección ya no existe en la tienda');
    const current = parseSources(remote.sources);
    if (current.shopifyManaged) return; // se complicó en Shopify después: no se pisa

    const wanted = await this.selectedGids(target.shopId, productIds);
    const selected = await this.remoteSelections(target, remote, current);
    const toAdd = wanted.filter((g) => !selected.has(g));
    const extra = [...selected].filter((g) => !wanted.includes(g));
    const known = await this.repo.knownProductGids(target.shopId, extra);
    const toRemove = extra.filter((g) => known.has(g));
    const currency = await this.repo.shopCurrency(target.shopId);
    const inputs = conditions.map((c) => toConditionInput(c, currency));

    if (!current.sourceId) {
      if (inputs.length === 0 && toAdd.length === 0) return;
      const [first = [], ...rest] = chunks(toAdd, SELECTIONS);
      const inclusion = { matchType: row.matchType, conditions: inputs, selections: selection(first) };
      await this.save(target, COLLECTION_UPDATE_MUTATION, 'collectionUpdate', {
        id: gid,
        sourcesToCreate: [{ source: { title: row.title, targetType: 'PRODUCTS', inclusion } }],
      });
      // Ya con fuente: otra vuelta agrega el resto.
      if (rest.length > 0) await this.updateMembership(target, gid, { row, conditions, productIds });
      return;
    }

    const patches: Record<string, unknown>[] = [];
    if (!sameConditions(current, { matchType: row.matchType, conditions })) {
      patches.push({ matchType: row.matchType, conditionsToDelete: current.conditionIds, conditionsToCreate: inputs });
    }
    for (const gids of chunks(toRemove, SELECTIONS)) patches.push({ selectionsToRemove: selection(gids) });
    for (const gids of chunks(toAdd, SELECTIONS)) patches.push({ selectionsToAdd: selection(gids) });
    for (const inclusion of patches) {
      await this.save(target, COLLECTION_UPDATE_MUTATION, 'collectionUpdate', {
        id: gid,
        sourcesToUpdate: [{ condition: { id: current.sourceId, inclusion } }],
      });
    }
  }

  /** Productos elegidos a mano en la tienda (en una manual, todos los que tiene). */
  private async remoteSelections(target: Target, remote: ShopifyCollection, current: ReturnType<typeof parseSources>): Promise<Set<string>> {
    const result = new Set<string>();
    if (current.conditions.length === 0) {
      let page: ProductIdPage | undefined = remote.products;
      while (page) {
        for (const p of page.nodes) result.add(p.id);
        page = page.pageInfo.hasNextPage
          ? (
              await this.connection.graphql<{ collection: { products: ProductIdPage } | null }>(target.tenantId, target.shopId, COLLECTION_PRODUCTS_QUERY, {
                id: remote.id,
                after: page.pageInfo.endCursor,
              })
            ).collection?.products
          : undefined;
      }
      return result;
    }
    let page = current.selections;
    while (page) {
      for (const s of page.nodes) result.add(s.product.id);
      page = page.pageInfo.hasNextPage
        ? (
            await this.connection.graphql<{ node: { inclusion: { selections: NonNullable<typeof page> } } | null }>(
              target.tenantId,
              target.shopId,
              SOURCE_SELECTIONS_QUERY,
              { id: current.sourceId, after: page.pageInfo.endCursor },
            )
          ).node?.inclusion.selections
        : undefined;
    }
    return result;
  }

  private async remove(push: CollectionPushRow, gid: string): Promise<void> {
    const { collectionDelete: result } = await this.connection.graphql<{ collectionDelete: { deletedCollectionId: string | null; userErrors: UserErrors } }>(
      push.tenantId,
      push.shopId,
      COLLECTION_DELETE_MUTATION,
      { input: { id: gid } },
    );
    // Ya no existía en la tienda: el resultado es el mismo.
    if (!result.deletedCollectionId && !result.userErrors.every((e) => /not exist|not found|no existe/i.test(e.message))) {
      throw new ShopifyCollectionRejected(`Shopify: ${messages(result.userErrors)}`);
    }
    await this.repo.transaction(async (tx) => {
      await this.repo.unlink(push.shopId, push.collectionId, tx);
      await this.repo.markDone(push, null, null, tx);
    });
  }

  private details(row: CollectionForShopify['row']): Record<string, unknown> {
    return {
      title: row.title,
      descriptionHtml: row.descriptionHtml ?? '',
      handle: row.handle,
      sortOrder: row.sortOrder ?? 'BEST_SELLING',
      seo: { title: row.seoTitle, description: row.seoDescription },
    };
  }

  /** Ejecuta collectionCreate o collectionUpdate; lanza si Shopify lo rechaza. */
  private async save(target: Target, mutation: string, name: 'collectionCreate' | 'collectionUpdate', collection: Record<string, unknown>) {
    const data = await this.connection.graphql<Record<string, SavedCollection>>(target.tenantId, target.shopId, mutation, { collection });
    const result = data[name];
    if (result.userErrors.length > 0 || !result.collection) {
      throw new ShopifyCollectionRejected(`Shopify: ${messages(result.userErrors) || 'no devolvió la colección'}`);
    }
    return result.collection;
  }

  private async link(target: Target, erpId: number, saved: NonNullable<SavedCollection['collection']>, shopifyUpdatedAt: Date | undefined) {
    await this.repo.transaction((tx) =>
      this.links.upsertLinks(
        target.tenantId,
        target.shopId,
        [
          {
            resourceType: 'COLLECTION',
            erpId,
            shopifyGid: saved.id,
            shopifyUpdatedAt,
            remoteUrl: saved.image?.url,
          },
        ],
        tx,
      ),
    );
  }

  /** GIDs de los productos elegidos que están en la tienda, en orden. */
  private async selectedGids(shopId: number, productIds: number[]): Promise<string[]> {
    const gids = await this.repo.productGids(shopId, productIds);
    return productIds.flatMap((id) => gids.get(id) ?? []);
  }

  /** Publica la colección recién creada en los canales de venta de la tienda (como al crearla en Shopify). */
  private async publish(target: Target, gid: string): Promise<string | null> {
    const failed = (reason: string) => `Se creó en Shopify, pero no se pudo publicar en sus canales de venta: ${reason}`;
    try {
      const { publications } = await this.connection.graphql<{ publications: { nodes: { id: string }[] } }>(target.tenantId, target.shopId, PUBLICATIONS_QUERY);
      if (publications.nodes.length === 0) return null;
      const { publishablePublish: result } = await this.connection.graphql<{ publishablePublish: { userErrors: UserErrors } }>(
        target.tenantId,
        target.shopId,
        PUBLISH_MUTATION,
        { id: gid, input: publications.nodes.map((p) => ({ publicationId: p.id })) },
      );
      return result.userErrors.length > 0 ? failed(messages(result.userErrors)) : null;
    } catch (error) {
      return failed(error instanceof Error ? error.message : 'error desconocido');
    }
  }

  /** Sube la imagen del ERP al almacenamiento temporal de Shopify y devuelve el ImageInput. */
  private async uploadImage(target: Target, mediaId: number): Promise<{ src: string; altText: string | null } | undefined> {
    const file = await this.media.read(target.tenantId, mediaId);
    if (!file) return undefined;
    const { stagedUploadsCreate: staged } = await this.connection.graphql<StagedUploadPayload>(target.tenantId, target.shopId, STAGED_UPLOAD_MUTATION, {
      input: [{ resource: 'COLLECTION_IMAGE', filename: file.filename, mimeType: file.mimeType, httpMethod: 'POST', fileSize: String(file.data.length) }],
    });
    const upload = staged.stagedTargets?.[0];
    if (!upload) throw new ShopifyCollectionRejected(`Shopify: no se pudo subir la imagen: ${messages(staged.userErrors)}`);
    const form = new FormData();
    for (const { name, value } of upload.parameters) form.append(name, value);
    form.append('file', new Blob([new Uint8Array(file.data)], { type: file.mimeType }), file.filename);
    const res = await fetch(upload.url, { method: 'POST', body: form, signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) });
    if (!res.ok) throw new ShopifyCollectionRejected(`No se pudo subir la imagen a Shopify (respondió ${res.status})`);
    return { src: upload.resourceUrl, altText: file.alt };
  }
}
