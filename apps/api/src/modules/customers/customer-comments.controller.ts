import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Query, StreamableFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  COMMENT_ATTACHMENT_MAX_BYTES,
  COMMENT_REF_TYPES,
  type CommentRefOption,
  customerCommentSchema,
  type CustomerResponse,
  MAX_COMMENT_ATTACHMENTS,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { CustomerCommentsService } from './customer-comments.service.js';
import { CustomersService } from './customers.service.js';

const idSchema = z.coerce.number().int().positive();

/** Campos del comentario: en multipart `refs` llega como texto JSON; en JSON, como arreglo. */
const commentFieldsSchema = z.object({
  body: customerCommentSchema.shape.body.default(''),
  refs: z.preprocess((v) => {
    if (typeof v !== 'string') return v;
    try {
      return JSON.parse(v) as unknown;
    } catch {
      return v; // el arreglo lo rechaza con 400
    }
  }, customerCommentSchema.shape.refs),
});

/** multer lee el nombre del archivo como latin1; los navegadores lo mandan en UTF-8 ("cotización.pdf"). */
function utf8Name(name: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(name, 'latin1'));
  } catch {
    return name;
  }
}

const optionsQuerySchema = z.object({
  type: z.enum(COMMENT_REF_TYPES),
  q: z.string().trim().max(100).optional(),
});

/** Nombre del archivo en Content-Disposition: ASCII de respaldo + UTF-8 (RFC 6266/5987). */
function disposition(kind: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

@ApiTags('customers')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/customers/:customerId/comments')
export class CustomerCommentsController {
  constructor(
    private readonly comments: CustomerCommentsService,
    private readonly customers: CustomersService,
  ) {}

  // Rutas estáticas antes de las dinámicas (:commentId).
  @Get('options')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Buscador del comentario: @empleados (type=user) o #clientes, #productos, #variantes' })
  options(
    @CurrentTenant() tenant: TenantContext,
    @Param('customerId', { schema: idSchema }) customerId: number,
    @Query({ schema: optionsQuerySchema }) query: z.output<typeof optionsQuerySchema>,
  ): Promise<CommentRefOption[]> {
    return this.comments.options(tenant, customerId, query.type, query.q || undefined);
  }

  @Post()
  @RequirePermission('customers:write')
  // En memoria con límites de tamaño y cantidad: el tipo real se verifica por los bytes antes de guardar nada.
  @UseInterceptors(FilesInterceptor('files', MAX_COMMENT_ATTACHMENTS, { limits: { fileSize: COMMENT_ATTACHMENT_MAX_BYTES, files: MAX_COMMENT_ATTACHMENTS } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        body: { type: 'string' },
        refs: { type: 'string', description: 'JSON: [{ type, id, label }]' },
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      },
    },
  })
  @ApiOperation({ summary: 'Dejar un comentario interno en la cronología (con @menciones, #referencias y adjuntos; no va a Shopify)' })
  async add(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('customerId', { schema: idSchema }) customerId: number,
    @Body({ schema: commentFieldsSchema }) fields: z.output<typeof commentFieldsSchema>,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
  ): Promise<CustomerResponse> {
    const uploads = (files ?? []).map((f) => ({ buffer: f.buffer, size: f.size, originalname: utf8Name(f.originalname) }));
    await this.comments.add(tenant, auth.user.id, customerId, fields, uploads);
    return this.customers.get(tenant, customerId, auth.user.id);
  }

  @Delete(':commentId')
  @HttpCode(204)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Eliminar un comentario propio (y sus adjuntos)' })
  remove(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('customerId', { schema: idSchema }) customerId: number,
    @Param('commentId', { schema: idSchema }) commentId: number,
  ): Promise<void> {
    return this.comments.remove(tenant, auth.user.id, customerId, commentId);
  }

  @Get(':commentId/attachments/:attachmentId')
  @RequirePermission('customers:read')
  @Header('Cache-Control', 'private, max-age=31536000, immutable')
  // El navegador no "adivina" otro tipo, y el archivo no puede ejecutar nada si se abre directo.
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
  @ApiOperation({ summary: 'Archivo adjunto de un comentario (imágenes se muestran; el resto se descarga)' })
  async attachment(
    @CurrentTenant() tenant: TenantContext,
    @Param('customerId', { schema: idSchema }) customerId: number,
    @Param('commentId', { schema: idSchema }) commentId: number,
    @Param('attachmentId', { schema: idSchema }) attachmentId: number,
  ): Promise<StreamableFile> {
    const file = await this.comments.openAttachment(tenant, customerId, commentId, attachmentId);
    const kind = file.contentType.startsWith('image/') ? 'inline' : 'attachment';
    return new StreamableFile(file.stream, { type: file.contentType, length: file.size, disposition: disposition(kind, file.name) });
  }
}
