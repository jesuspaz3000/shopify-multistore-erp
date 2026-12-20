import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { SyncController } from './sync.controller.js';
import { SyncRepository } from './sync.repository.js';
import { SyncService } from './sync.service.js';

/**
 * Página de sincronización: muestra la última revisión Shopify -> ERP de cada tienda y las colas de envío
 * ERP -> Shopify (los procesos que envían y revisan viven en el módulo shopify), y deja reintentar o descartar
 * los envíos con error. Las tablas de sincronización están en infrastructure/persistence/sync.schema.ts.
 */
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule],
  controllers: [SyncController],
  providers: [SyncRepository, SyncService],
  exports: [SyncService],
})
export class SyncModule {}
