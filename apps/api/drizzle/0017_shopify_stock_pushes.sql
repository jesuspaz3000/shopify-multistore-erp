CREATE TABLE "shopify_stock_pushes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shopify_stock_pushes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"shop_id" bigint NOT NULL,
	"adjustment_id" bigint NOT NULL,
	"inventory_item_id" bigint NOT NULL,
	"location_id" bigint NOT NULL,
	"delta" integer NOT NULL,
	"reason" varchar(40) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"last_error" text,
	"shopify_group_gid" varchar(255),
	"pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "shopify_stock_pushes" ADD CONSTRAINT "shopify_stock_pushes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopify_stock_pushes" ADD CONSTRAINT "shopify_stock_pushes_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "shopify_stock_pushes_shop_adjustment_uq" ON "shopify_stock_pushes" USING btree ("shop_id","adjustment_id");--> statement-breakpoint
CREATE INDEX "shopify_stock_pushes_due_idx" ON "shopify_stock_pushes" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "shopify_stock_pushes_tenant_adjustment_idx" ON "shopify_stock_pushes" USING btree ("tenant_id","adjustment_id");