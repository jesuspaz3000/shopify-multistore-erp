CREATE TABLE "shopify_company_pushes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shopify_company_pushes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"shop_id" bigint NOT NULL,
	"company_id" bigint NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"claimed_revision" integer,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"last_error" text,
	"pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "companies_shop_gid_uq";--> statement-breakpoint
DROP INDEX "company_contact_roles_contact_gid_uq";--> statement-breakpoint
DROP INDEX "company_contacts_shop_gid_uq";--> statement-breakpoint
DROP INDEX "company_locations_shop_gid_uq";--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "shop_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "shopify_gid" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company_contact_role_assignments" ALTER COLUMN "shopify_gid" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company_contact_role_assignments" ALTER COLUMN "role_gid" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company_contacts" ALTER COLUMN "shop_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company_contacts" ALTER COLUMN "shopify_gid" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ALTER COLUMN "shop_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ALTER COLUMN "shopify_gid" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "main_contact_id" bigint;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "origin" varchar(10) DEFAULT 'SHOPIFY' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "created_by_user_id" bigint;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "orders_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "total_spent" numeric(18, 4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "currency_code" varchar(3);--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "company_contact_role_assignments" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "company_contacts" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "payment_terms_template_gid" varchar(100);--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "checkout_to_draft" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "editable_shipping_address" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "tax_registration_id" varchar(100);--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "tax_exempt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "orders_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "total_spent" numeric(18, 4) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_locations" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shopify_company_pushes" ADD CONSTRAINT "shopify_company_pushes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopify_company_pushes" ADD CONSTRAINT "shopify_company_pushes_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shopify_company_pushes_company_uq" ON "shopify_company_pushes" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "shopify_company_pushes_due_idx" ON "shopify_company_pushes" USING btree ("status","next_attempt_at");--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "company_contact_roles_contact_location_uq" ON "company_contact_role_assignments" USING btree ("contact_id","location_id") WHERE "company_contact_role_assignments"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_contacts_company_customer_uq" ON "company_contacts" USING btree ("company_id","customer_id") WHERE "company_contacts"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_shop_gid_uq" ON "companies" USING btree ("shop_id","shopify_gid") WHERE "companies"."shopify_gid" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_contact_roles_contact_gid_uq" ON "company_contact_role_assignments" USING btree ("contact_id","shopify_gid") WHERE "company_contact_role_assignments"."shopify_gid" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_contacts_shop_gid_uq" ON "company_contacts" USING btree ("shop_id","shopify_gid") WHERE "company_contacts"."shopify_gid" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "company_locations_shop_gid_uq" ON "company_locations" USING btree ("shop_id","shopify_gid") WHERE "company_locations"."shopify_gid" is not null;--> statement-breakpoint
-- Contacto principal que ya venía de Shopify (por GID) -> main_contact_id.
UPDATE "companies" SET "main_contact_id" = cc."id" FROM "company_contacts" cc WHERE cc."company_id" = "companies"."id" AND cc."shopify_gid" = "companies"."main_contact_gid";