import { Inject, Injectable } from '@nestjs/common';
import { type CommentRef, likePattern } from '@erp/contracts';
import { and, asc, desc, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../shared/database/database.module.js';
import { products, productVariants } from '../catalog/infrastructure/persistence/catalog.schema.js';
import { tenantUsers, users } from '../identity/identity.schema.js';
import { customerCommentAttachments, customerComments, customers } from './customers.schema.js';

export type NewAttachment = { fileName: string; contentType: string; size: number; storageKey: string };

const OPTIONS_LIMIT = 20;
const personName = sql<string>`trim(concat_ws(' ', ${users.firstName}, ${users.lastName}))`;

/** Comentarios del equipo en la cronología del cliente, sus adjuntos y los buscadores de @ y #. */
@Injectable()
export class CustomerCommentsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Lo más reciente primero. */
  list(customerId: number, limit: number) {
    return this.db
      .select({
        id: customerComments.id,
        at: customerComments.createdAt,
        body: customerComments.body,
        refs: customerComments.refs,
        userId: customerComments.userId,
        user: sql<string | null>`nullif(${personName}, '')`,
      })
      .from(customerComments)
      .leftJoin(users, eq(users.id, customerComments.userId))
      .where(eq(customerComments.customerId, customerId))
      .orderBy(desc(customerComments.createdAt), desc(customerComments.id))
      .limit(limit);
  }

  attachmentsOf(commentIds: number[]) {
    if (commentIds.length === 0) return Promise.resolve([]);
    return this.db
      .select({
        id: customerCommentAttachments.id,
        commentId: customerCommentAttachments.commentId,
        name: customerCommentAttachments.fileName,
        contentType: customerCommentAttachments.contentType,
        size: customerCommentAttachments.size,
      })
      .from(customerCommentAttachments)
      .where(inArray(customerCommentAttachments.commentId, commentIds))
      .orderBy(asc(customerCommentAttachments.id));
  }

  async insert(tenantId: number, customerId: number, userId: number, body: string, refs: CommentRef[], files: NewAttachment[], tx: Tx): Promise<number> {
    const [row] = await tx.insert(customerComments).values({ tenantId, customerId, userId, body, refs }).returning({ id: customerComments.id });
    if (files.length) await tx.insert(customerCommentAttachments).values(files.map((f) => ({ ...f, tenantId, commentId: row.id })));
    return row.id;
  }

  async find(customerId: number, commentId: number) {
    const [row] = await this.db
      .select({ id: customerComments.id, userId: customerComments.userId })
      .from(customerComments)
      .where(and(eq(customerComments.customerId, customerId), eq(customerComments.id, commentId)));
    return row;
  }

  /** Borra el comentario (y sus adjuntos por cascada); devuelve las claves de archivo para borrarlas del almacenamiento. */
  async delete(commentId: number): Promise<string[]> {
    return this.db.transaction(async (tx) => {
      const files = await tx
        .select({ key: customerCommentAttachments.storageKey })
        .from(customerCommentAttachments)
        .where(eq(customerCommentAttachments.commentId, commentId));
      await tx.delete(customerComments).where(eq(customerComments.id, commentId));
      return files.map((f) => f.key);
    });
  }

  async attachment(customerId: number, commentId: number, attachmentId: number) {
    const [row] = await this.db
      .select({
        name: customerCommentAttachments.fileName,
        contentType: customerCommentAttachments.contentType,
        storageKey: customerCommentAttachments.storageKey,
      })
      .from(customerCommentAttachments)
      .innerJoin(customerComments, eq(customerComments.id, customerCommentAttachments.commentId))
      .where(
        and(
          eq(customerCommentAttachments.id, attachmentId),
          eq(customerCommentAttachments.commentId, commentId),
          eq(customerComments.customerId, customerId),
        ),
      );
    return row;
  }

  // ---------- buscadores de @ y # ----------

  /** Empleados activos de la empresa (para @mencionar). */
  members(tenantId: number, q: string | undefined) {
    const filters: (SQL | undefined)[] = [eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.status, 'active')];
    if (q) filters.push(sql`${personName} ilike ${likePattern(q)}`);
    return this.db
      .select({ id: users.id, label: personName, detail: sql<string | null>`null` })
      .from(tenantUsers)
      .innerJoin(users, eq(users.id, tenantUsers.userId))
      .where(and(...filters))
      .orderBy(asc(users.firstName), asc(users.lastName))
      .limit(OPTIONS_LIMIT);
  }

  /** Clientes visibles para quien busca (los de sus tiendas y los solo del ERP). */
  customers(tenantId: number, allowedShopIds: number[] | null, q: string | undefined) {
    const filters: (SQL | undefined)[] = [eq(customers.tenantId, tenantId), isNull(customers.deletedAt)];
    if (allowedShopIds) filters.push(or(isNull(customers.shopId), allowedShopIds.length ? inArray(customers.shopId, allowedShopIds) : sql`false`));
    if (q) {
      const p = likePattern(q);
      filters.push(sql`(${customers.displayName} ilike ${p} or ${customers.email} ilike ${p})`);
    }
    return this.db
      .select({ id: customers.id, label: customers.displayName, detail: customers.email })
      .from(customers)
      .where(and(...filters))
      .orderBy(asc(customers.displayName))
      .limit(OPTIONS_LIMIT);
  }

  products(tenantId: number, q: string | undefined) {
    const filters: (SQL | undefined)[] = [eq(products.tenantId, tenantId), isNull(products.deletedAt)];
    if (q) filters.push(sql`${products.title} ilike ${likePattern(q)}`);
    return this.db
      .select({ id: products.id, label: products.title, detail: sql<string | null>`null` })
      .from(products)
      .where(and(...filters))
      .orderBy(asc(products.title))
      .limit(OPTIONS_LIMIT);
  }

  /** "Producto - Variante" (o solo el producto si es la variante única) con su SKU. */
  variants(tenantId: number, q: string | undefined) {
    const label = sql<string>`case when ${productVariants.title} = 'Default Title' then ${products.title} else ${products.title} || ' - ' || ${productVariants.title} end`;
    const filters: (SQL | undefined)[] = [eq(productVariants.tenantId, tenantId), isNull(productVariants.deletedAt), isNull(products.deletedAt)];
    if (q) {
      const p = likePattern(q);
      filters.push(sql`(${label} ilike ${p} or ${productVariants.sku} ilike ${p})`);
    }
    return this.db
      .select({ id: productVariants.id, label, detail: productVariants.sku, productId: productVariants.productId })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(...filters))
      .orderBy(asc(products.title), asc(productVariants.id))
      .limit(OPTIONS_LIMIT);
  }

  // ---------- validación de referencias ----------

  /** De los ids pedidos, cuáles existen en la empresa (y son visibles, en clientes). */
  async existing(tenantId: number, allowedShopIds: number[] | null, type: CommentRef['type'], ids: number[]): Promise<Map<number, number | null>> {
    if (ids.length === 0) return new Map();
    if (type === 'user') {
      const rows = await this.db
        .select({ id: tenantUsers.userId })
        .from(tenantUsers)
        .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.status, 'active'), inArray(tenantUsers.userId, ids)));
      return new Map(rows.map((r) => [r.id, null]));
    }
    if (type === 'customer') {
      const visible = allowedShopIds
        ? or(isNull(customers.shopId), allowedShopIds.length ? inArray(customers.shopId, allowedShopIds) : sql`false`)
        : undefined;
      const rows = await this.db
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.tenantId, tenantId), isNull(customers.deletedAt), inArray(customers.id, ids), visible));
      return new Map(rows.map((r) => [r.id, null]));
    }
    if (type === 'product') {
      const rows = await this.db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.tenantId, tenantId), isNull(products.deletedAt), inArray(products.id, ids)));
      return new Map(rows.map((r) => [r.id, null]));
    }
    const rows = await this.db
      .select({ id: productVariants.id, productId: productVariants.productId })
      .from(productVariants)
      .where(and(eq(productVariants.tenantId, tenantId), isNull(productVariants.deletedAt), inArray(productVariants.id, ids)));
    return new Map(rows.map((r) => [r.id, r.productId]));
  }
}
