import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { CollectionOption } from '@erp/contracts';
import type { Tx } from '../../../shared/database/database.module.js';
import { isUniqueViolation } from '../../../shared/database/pg-errors.js';
import type { TenantContext } from '../../../shared/http/request-context.js';
import { AuditService } from '../../audit/audit.service.js';
import { nextAvailableSlug, slugify } from '../../identity/slug.js';
import { CollectionsRepository } from './collections.repository.js';

/** Colecciones de la empresa. Por ahora: listarlas, crear manuales y asignarlas a productos. */
@Injectable()
export class CollectionsService {
  constructor(
    private readonly repo: CollectionsRepository,
    private readonly audit: AuditService,
  ) {}

  list(tenant: TenantContext): Promise<CollectionOption[]> {
    return this.repo.options(tenant.tenantId);
  }

  /** Colección manual nueva; su URL (handle) se genera del nombre sin repetir. */
  async create(tenant: TenantContext, userId: number, title: string): Promise<CollectionOption> {
    try {
      return await this.repo.transaction(async (tx) => {
        const base = slugify(title) || 'coleccion';
        const handle = nextAvailableSlug(base, await this.repo.takenHandles(tenant.tenantId, base, tx));
        const created = await this.repo.insert({ tenantId: tenant.tenantId, title, handle, type: 'MANUAL' }, tx);
        await this.audit.record(
          { tenantId: tenant.tenantId, userId, source: 'ERP_USER', entityType: 'Collection', entityId: created.id, action: 'CREATE', changes: { new: { title, handle } } },
          tx,
        );
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error, 'collections_tenant_handle_uq')) throw new ConflictException('Se creó otra colección con el mismo nombre al mismo tiempo. Intenta nuevamente.');
      throw error;
    }
  }

  /** Asigna las colecciones manuales del producto (rechaza las ajenas y las automáticas). */
  async setProductCollections(tenantId: number, productId: number, ids: number[], tx: Tx): Promise<void> {
    const found = await this.repo.byIds(tenantId, ids, tx);
    if (found.length !== ids.length) throw new BadRequestException('Alguna colección no existe (recarga la página)');
    const smart = found.find((c) => c.type === 'SMART');
    if (smart) throw new BadRequestException(`"${smart.title}" es automática: Shopify agrega los productos según sus reglas`);
    await this.repo.setManual(tenantId, productId, ids, tx);
  }

  ofProduct(tenantId: number, productId: number): Promise<CollectionOption[]> {
    return this.repo.ofProduct(tenantId, productId);
  }
}
