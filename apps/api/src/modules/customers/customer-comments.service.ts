import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  COMMENT_ATTACHMENT_MAX_BYTES,
  COMMENT_REF_TYPES,
  type CommentRef,
  type CommentRefOption,
  type CommentRefType,
  commentRefText,
  type CustomerCommentInput,
  type CustomerCommentView,
  MAX_COMMENT_ATTACHMENTS,
} from '@erp/contracts';
import type { TenantContext } from '../../shared/http/request-context.js';
import { MediaStorage } from '../../shared/storage/media-storage.js';
import { hasPermission } from '../identity/index.js';
import { cleanFileName, sniffAttachment } from './comment-attachment.js';
import { CustomerCommentsRepository, type NewAttachment } from './customer-comments.repository.js';
import { CustomersRepository } from './customers.repository.js';

export type UploadedAttachment = { buffer: Buffer; originalname: string; size: number };
export type TimelineComment = { at: Date; user: string | null; comment: CustomerCommentView };

const NOT_FOUND = 'Cliente no encontrado';

/**
 * Comentarios internos del equipo en la cronología del cliente (no van a Shopify ni cambian la versión del cliente):
 * texto con @menciones y #referencias, y archivos adjuntos.
 */
@Injectable()
export class CustomerCommentsService {
  private readonly logger = new Logger(CustomerCommentsService.name);

  constructor(
    private readonly repo: CustomerCommentsRepository,
    private readonly customers: CustomersRepository,
    private readonly storage: MediaStorage,
  ) {}

  /** Para la cronología; `userId`: quien mira (sus comentarios los puede borrar). */
  async forTimeline(customerId: number, userId: number | null, limit: number): Promise<TimelineComment[]> {
    const rows = await this.repo.list(customerId, limit);
    const files = await this.repo.attachmentsOf(rows.map((r) => r.id));
    return rows.map((r) => ({
      at: r.at,
      user: r.user,
      comment: {
        id: r.id,
        body: r.body,
        mine: userId !== null && r.userId === userId,
        refs: r.refs,
        attachments: files
          .filter((f) => f.commentId === r.id)
          .map((f) => ({ id: f.id, name: f.name, contentType: f.contentType, size: f.size, isImage: f.contentType.startsWith('image/') })),
      },
    }));
  }

  async add(tenant: TenantContext, userId: number, customerId: number, input: CustomerCommentInput, uploads: UploadedAttachment[]): Promise<void> {
    await this.assertVisible(tenant, customerId);
    if (!input.body && uploads.length === 0) throw new BadRequestException('Escribe un comentario o adjunta un archivo');
    if (uploads.length > MAX_COMMENT_ATTACHMENTS) throw new BadRequestException(`Máximo ${MAX_COMMENT_ATTACHMENTS} archivos por comentario`);
    const refs = await this.validRefs(tenant, input.body, input.refs);

    const files: (NewAttachment & { data: Buffer })[] = uploads.map((u) => {
      if (u.size > COMMENT_ATTACHMENT_MAX_BYTES) throw new BadRequestException(`"${u.originalname}" supera los 20 MB`);
      const kind = sniffAttachment(u.buffer, u.originalname);
      if (!kind) throw new BadRequestException(`"${u.originalname}" no es un tipo permitido (imágenes, PDF, Word, Excel, PowerPoint, TXT o CSV)`);
      return {
        data: u.buffer,
        fileName: cleanFileName(u.originalname, kind.ext),
        contentType: kind.contentType,
        size: u.size,
        storageKey: `${tenant.tenantId}/comments/${randomUUID()}.${kind.ext}`,
      };
    });

    // Primero los archivos; si la base de datos falla, se borran (no quedan huérfanos).
    for (const f of files) await this.storage.put(f.storageKey, f.data, f.contentType);
    try {
      await this.repo.transaction((tx) =>
        this.repo.insert(
          tenant.tenantId,
          customerId,
          userId,
          input.body,
          refs,
          files.map((f) => ({ fileName: f.fileName, contentType: f.contentType, size: f.size, storageKey: f.storageKey })),
          tx,
        ),
      );
    } catch (e) {
      await this.removeFiles(files.map((f) => f.storageKey));
      throw e;
    }
  }

  /** Cada uno borra solo sus comentarios (como en Shopify); sus adjuntos se borran también. */
  async remove(tenant: TenantContext, userId: number, customerId: number, commentId: number): Promise<void> {
    await this.assertVisible(tenant, customerId);
    const comment = await this.repo.find(customerId, commentId);
    if (!comment) throw new NotFoundException('El comentario no existe');
    if (comment.userId !== userId) throw new ForbiddenException('Solo puedes eliminar tus comentarios');
    await this.removeFiles(await this.repo.delete(commentId));
  }

  async openAttachment(
    tenant: TenantContext,
    customerId: number,
    commentId: number,
    attachmentId: number,
  ): Promise<{ stream: Readable; size: number; name: string; contentType: string }> {
    await this.assertVisible(tenant, customerId);
    const row = await this.repo.attachment(customerId, commentId, attachmentId);
    const file = row && (await this.storage.open(row.storageKey));
    if (!row || !file) throw new NotFoundException('El archivo no existe');
    return { ...file, name: row.name, contentType: row.contentType };
  }

  /** Opciones de los buscadores: @ (empleados) y # (clientes, productos, variantes). */
  async options(tenant: TenantContext, customerId: number, type: CommentRefType, q: string | undefined): Promise<CommentRefOption[]> {
    await this.assertVisible(tenant, customerId);
    switch (type) {
      case 'user':
        return this.repo.members(tenant.tenantId, q);
      case 'customer':
        return this.repo.customers(tenant.tenantId, tenant.allowedShopIds, q);
      case 'product':
        this.assertCatalog(tenant);
        return this.repo.products(tenant.tenantId, q);
      case 'variant':
        this.assertCatalog(tenant);
        return this.repo.variants(tenant.tenantId, q);
    }
  }

  /**
   * Solo quedan las referencias que siguen en el texto (`@Nombre`, `#Producto`) y que existen en la empresa;
   * sin repetir. Así un enlace nunca apunta a otra empresa ni a algo que se borró del texto.
   */
  private async validRefs(tenant: TenantContext, body: string, refs: CommentRef[]): Promise<CommentRef[]> {
    const inText = refs.filter((r, i) => body.includes(commentRefText(r)) && refs.findIndex((o) => o.type === r.type && o.id === r.id) === i);
    const valid: CommentRef[] = [];
    for (const type of COMMENT_REF_TYPES) {
      const ofType = inText.filter((r) => r.type === type);
      if (ofType.length === 0) continue;
      if ((type === 'product' || type === 'variant') && !hasPermission(tenant.permissions, 'catalog:read')) continue;
      const found = await this.repo.existing(
        tenant.tenantId,
        tenant.allowedShopIds,
        type,
        ofType.map((r) => r.id),
      );
      for (const r of ofType) {
        if (!found.has(r.id)) continue;
        const productId = found.get(r.id);
        valid.push({ type, id: r.id, label: r.label, ...(productId ? { productId } : {}) });
      }
    }
    return valid;
  }

  private assertCatalog(tenant: TenantContext): void {
    if (!hasPermission(tenant.permissions, 'catalog:read')) throw new ForbiddenException('Tu rol no permite ver los productos');
  }

  /** Un usuario limitado a ciertas tiendas no ve los clientes de las demás (404: no se revela). */
  private async assertVisible(tenant: TenantContext, customerId: number): Promise<void> {
    const row = await this.customers.findById(tenant.tenantId, customerId);
    if (!row || (row.shopId && tenant.allowedShopIds && !tenant.allowedShopIds.includes(row.shopId))) throw new NotFoundException(NOT_FOUND);
  }

  private async removeFiles(keys: string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.storage.delete(key);
      } catch (e) {
        this.logger.warn('No se pudo borrar un adjunto', { key, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
}
