CREATE TABLE "shopify_product_pushes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shopify_product_pushes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"shop_id" bigint NOT NULL,
	"product_id" bigint NOT NULL,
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
ALTER TABLE "shopify_product_pushes" ADD CONSTRAINT "shopify_product_pushes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopify_product_pushes" ADD CONSTRAINT "shopify_product_pushes_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shopify_product_pushes_shop_product_uq" ON "shopify_product_pushes" USING btree ("shop_id","product_id");--> statement-breakpoint
CREATE INDEX "shopify_product_pushes_due_idx" ON "shopify_product_pushes" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "shopify_product_pushes_tenant_product_idx" ON "shopify_product_pushes" USING btree ("tenant_id","product_id");