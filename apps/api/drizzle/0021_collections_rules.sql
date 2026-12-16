CREATE TABLE "collection_rules" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "collection_rules_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"collection_id" bigint NOT NULL,
	"position" integer NOT NULL,
	"field" varchar(40) NOT NULL,
	"relation" varchar(20) NOT NULL,
	"values" text[] DEFAULT '{}'::text[] NOT NULL,
	"values_match" varchar(3) DEFAULT 'ANY' NOT NULL,
	"unit" varchar(10),
	"include_descendants" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shopify_collection_pushes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "shopify_collection_pushes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"shop_id" bigint NOT NULL,
	"collection_id" bigint NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"claimed_revision" integer,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"last_error" text,
	"image_media_id" bigint,
	"pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "image_media_id" bigint;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "match_type" varchar(3) DEFAULT 'ALL' NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "shopify_managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "sort_order" varchar(20);--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "seo_title" varchar(255);--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "seo_description" text;--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "template_suffix" varchar(100);--> statement-breakpoint
ALTER TABLE "collections" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "product_collections" ADD COLUMN "selected" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "product_collections" ADD COLUMN "position" integer;--> statement-breakpoint
ALTER TABLE "collection_rules" ADD CONSTRAINT "collection_rules_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_rules" ADD CONSTRAINT "collection_rules_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopify_collection_pushes" ADD CONSTRAINT "shopify_collection_pushes_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopify_collection_pushes" ADD CONSTRAINT "shopify_collection_pushes_shop_id_shops_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shops"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_rules_collection_position_uq" ON "collection_rules" USING btree ("collection_id","position");--> statement-breakpoint
CREATE INDEX "collection_rules_tenant_field_idx" ON "collection_rules" USING btree ("tenant_id","field");--> statement-breakpoint
CREATE UNIQUE INDEX "shopify_collection_pushes_shop_collection_uq" ON "shopify_collection_pushes" USING btree ("shop_id","collection_id");--> statement-breakpoint
CREATE INDEX "shopify_collection_pushes_due_idx" ON "shopify_collection_pushes" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "shopify_collection_pushes_tenant_collection_idx" ON "shopify_collection_pushes" USING btree ("tenant_id","collection_id");--> statement-breakpoint
ALTER TABLE "collections" ADD CONSTRAINT "collections_image_media_id_media_id_fk" FOREIGN KEY ("image_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Reglas guardadas como JSON (modelo anterior de Shopify) -> collection_rules.
INSERT INTO "collection_rules" ("tenant_id", "collection_id", "position", "field", "relation", "values", "values_match", "unit", "include_descendants")
SELECT c.tenant_id, c.id, r.ord, m.field,
	CASE WHEN r.rule->>'relation' = 'NOT_CONTAINS' THEN 'DOES_NOT_CONTAIN' ELSE r.rule->>'relation' END,
	CASE WHEN r.rule->>'relation' IN ('IS_SET', 'IS_NOT_SET') THEN '{}'::text[]
		WHEN m.field = 'PRODUCT_CATEGORY' AND r.rule->>'condition' NOT LIKE 'gid:%' THEN ARRAY['gid://shopify/TaxonomyCategory/' || (r.rule->>'condition')]
		ELSE ARRAY[r.rule->>'condition'] END,
	CASE WHEN r.rule->>'relation' IN ('NOT_EQUALS', 'NOT_CONTAINS') THEN 'ALL' ELSE 'ANY' END,
	NULL,
	r.rule->>'column' <> 'PRODUCT_CATEGORY_ID'
FROM "collections" c
CROSS JOIN LATERAL jsonb_array_elements(c.rule_set->'rules') WITH ORDINALITY AS r(rule, ord)
JOIN (VALUES ('TAG', 'PRODUCT_TAG'), ('TITLE', 'PRODUCT_TITLE'), ('TYPE', 'PRODUCT_TYPE'), ('VENDOR', 'PRODUCT_VENDOR'),
	('PRODUCT_CATEGORY_ID', 'PRODUCT_CATEGORY'), ('PRODUCT_CATEGORY_ID_WITH_DESCENDANTS', 'PRODUCT_CATEGORY'),
	('VARIANT_TITLE', 'VARIANT_TITLE'), ('VARIANT_PRICE', 'VARIANT_PRICE'), ('VARIANT_COMPARE_AT_PRICE', 'VARIANT_COMPARE_AT_PRICE'),
	('VARIANT_INVENTORY', 'VARIANT_INVENTORY')) AS m(col, field) ON m.col = r.rule->>'column'
WHERE c.type = 'SMART';
--> statement-breakpoint
-- Con alguna regla que el ERP no sabe editar: la decide Shopify (se completa sola en la próxima sincronización).
UPDATE "collections" c SET "shopify_managed" = true
WHERE c.type = 'SMART' AND jsonb_array_length(coalesce(c.rule_set->'rules', '[]'::jsonb)) <> (SELECT count(*) FROM "collection_rules" r WHERE r.collection_id = c.id);
--> statement-breakpoint
UPDATE "collections" SET "match_type" = 'ANY' WHERE (rule_set->>'appliedDisjunctively')::boolean;
--> statement-breakpoint
UPDATE "product_collections" pc SET "selected" = false FROM "collections" c WHERE c.id = pc.collection_id AND c.type = 'SMART';
