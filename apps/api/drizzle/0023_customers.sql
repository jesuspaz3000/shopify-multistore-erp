CREATE TABLE "shopify_customer_pushes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shopify_customer_pushes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"shop_id" bigint NOT NULL,
	"customer_id" bigint NOT NULL,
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
CREATE TABLE "customer_addresses" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "customer_addresses_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"customer_id" bigint NOT NULL,
	"shopify_gid" varchar(255),
	"first_name" varchar(100),
	"last_name" varchar(100),
	"company" varchar(255),
	"address1" varchar(255),
	"address2" varchar(255),
	"city" varchar(100),
	"province" varchar(100),
	"province_code" varchar(10),
	"country" varchar(100),
	"country_code" varchar(2),
	"zip" varchar(20),
	"phone" varchar(50)
);
--> statement-breakpoint
CREATE TABLE "customer_email_marketing_consent" (
	"customer_id" bigint PRIMARY KEY NOT NULL,
	"tenant_id" bigint NOT NULL,
	"marketing_state" varchar(20) NOT NULL,
	"marketing_opt_in_level" varchar(20),
	"consent_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "customer_profiles" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "customer_profiles_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"primary_email" varchar(255),
	"primary_phone" varchar(50),
	"first_name" varchar(100),
	"last_name" varchar(100),
	"tax_id" varchar(50),
	"merge_method" varchar(20) DEFAULT 'auto_email' NOT NULL,
	"lifetime_orders" integer DEFAULT 0 NOT NULL,
	"lifetime_spent" numeric(18, 4) DEFAULT '0' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_sms_marketing_consent" (
	"customer_id" bigint PRIMARY KEY NOT NULL,
	"tenant_id" bigint NOT NULL,
	"marketing_state" varchar(20) NOT NULL,
	"marketing_opt_in_level" varchar(20),
	"consent_collected_from" varchar(20),
	"consent_updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "customers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"customer_profile_id" bigint,
	"shop_id" bigint,
	"shopify_gid" varchar(255),
	"shopify_legacy_id" bigint,
	"email" varchar(255),
	"phone" varchar(50),
	"first_name" varchar(100),
	"last_name" varchar(100),
	"display_name" varchar(255) NOT NULL,
	"locale" varchar(20),
	"state" varchar(20) DEFAULT 'DISABLED' NOT NULL,
	"verified_email" boolean DEFAULT false NOT NULL,
	"tax_exempt" boolean DEFAULT false NOT NULL,
	"tax_exemptions" text[],
	"tags" text[] DEFAULT '{}' NOT NULL,
	"note" text,
	"number_of_orders" integer DEFAULT 0 NOT NULL,
	"amount_spent" numeric(18, 4) DEFAULT '0' NOT NULL,
	"amount_spent_currency" varchar(3) NOT NULL,
	"default_address_id" bigint,
	"shopify_updated_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shopify_customer_pushes" ADD CONSTRAINT "shopify_customer_pushes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopify_customer_pushes" ADD CONSTRAINT "shopify_customer_pushes_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_email_marketing_consent" ADD CONSTRAINT "customer_email_marketing_consent_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_email_marketing_consent" ADD CONSTRAINT "customer_email_marketing_consent_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sms_marketing_consent" ADD CONSTRAINT "customer_sms_marketing_consent_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sms_marketing_consent" ADD CONSTRAINT "customer_sms_marketing_consent_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_customer_profile_id_customer_profiles_id_fk" FOREIGN KEY ("customer_profile_id") REFERENCES "public"."customer_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shopify_customer_pushes_customer_uq" ON "shopify_customer_pushes" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "shopify_customer_pushes_due_idx" ON "shopify_customer_pushes" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "shopify_customer_pushes_tenant_customer_idx" ON "shopify_customer_pushes" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "customer_addresses_tenant_customer_idx" ON "customer_addresses" USING btree ("tenant_id","customer_id");--> statement-breakpoint
CREATE INDEX "customer_profiles_tenant_email_idx" ON "customer_profiles" USING btree ("tenant_id","primary_email");--> statement-breakpoint
CREATE INDEX "customer_profiles_tenant_phone_idx" ON "customer_profiles" USING btree ("tenant_id","primary_phone");--> statement-breakpoint
CREATE INDEX "customer_profiles_tenant_tax_idx" ON "customer_profiles" USING btree ("tenant_id","tax_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_shop_gid_uq" ON "customers" USING btree ("shop_id","shopify_gid");--> statement-breakpoint
CREATE INDEX "customers_tenant_shop_idx" ON "customers" USING btree ("tenant_id","shop_id");--> statement-breakpoint
CREATE INDEX "customers_tenant_email_idx" ON "customers" USING btree ("tenant_id","email");--> statement-breakpoint
CREATE INDEX "customers_tenant_profile_idx" ON "customers" USING btree ("tenant_id","customer_profile_id");--> statement-breakpoint
CREATE INDEX "customers_tenant_deleted_idx" ON "customers" USING btree ("tenant_id","deleted_at");