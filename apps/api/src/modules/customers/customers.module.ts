import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { StorageModule } from '../../shared/storage/storage.module.js';
import { CompaniesController } from './companies.controller.js';
import { CompaniesRepository } from './companies.repository.js';
import { CompaniesService } from './companies.service.js';
import { CustomerCommentsController } from './customer-comments.controller.js';
import { CustomerCommentsRepository } from './customer-comments.repository.js';
import { CustomerCommentsService } from './customer-comments.service.js';
import { CustomersController } from './customers.controller.js';
import { CustomersRepository } from './customers.repository.js';
import { CustomersService } from './customers.service.js';
import { SegmentsController } from './segments.controller.js';
import { SegmentsRepository } from './segments.repository.js';
import { SegmentsService } from './segments.service.js';

/**
 * Clientes de las tiendas (espejo de los Customer de Shopify, con sus direcciones y suscripciones) y los creados
 * solo en el ERP. La misma persona en varias tiendas se une en customer_profiles (por email o teléfono).
 * La importación y el envío a Shopify viven en el módulo shopify (usan CustomersService y CustomersRepository).
 */
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule, StorageModule],
  controllers: [CustomersController, CustomerCommentsController, SegmentsController, CompaniesController],
  providers: [CustomersRepository, CompaniesRepository, CompaniesService, CustomersService, CustomerCommentsRepository, CustomerCommentsService, SegmentsRepository, SegmentsService],
  exports: [CustomersService, CustomersRepository, CompaniesRepository, SegmentsRepository],
})
export class CustomersModule {}
