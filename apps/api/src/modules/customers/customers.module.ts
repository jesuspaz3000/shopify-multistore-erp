import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { CustomersController } from './customers.controller.js';
import { CustomersRepository } from './customers.repository.js';
import { CustomersService } from './customers.service.js';

/**
 * Clientes de las tiendas (espejo de los Customer de Shopify, con sus direcciones y suscripciones) y los creados
 * solo en el ERP. La misma persona en varias tiendas se une en customer_profiles (por email o teléfono).
 * La importación y el envío a Shopify viven en el módulo shopify (usan CustomersService y CustomersRepository).
 */
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule],
  controllers: [CustomersController],
  providers: [CustomersRepository, CustomersService],
  exports: [CustomersService, CustomersRepository],
})
export class CustomersModule {}
