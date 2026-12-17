// API pública del módulo de clientes.
export { CustomersModule } from './customers.module.js';
export { type CustomerForShopify, CustomersService } from './customers.service.js';
export { type CustomerSnapshot, CustomersRepository } from './customers.repository.js';
export {
  CompaniesRepository,
  type CompanyContactSnapshot,
  type CompanyLocationRow,
  type CompanyLocationSnapshot,
  type CompanyMemberSnapshot,
  type CompanySnapshot,
  type CompanyTree,
  type StoreCreditSnapshot,
} from './companies.repository.js';
export { type SegmentRow, type SegmentSnapshot, SegmentsRepository } from './segments.repository.js';
