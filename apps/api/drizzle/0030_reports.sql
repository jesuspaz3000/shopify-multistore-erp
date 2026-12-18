CREATE TABLE "report_explorations" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "report_explorations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" bigint NOT NULL,
	"name" varchar(120) NOT NULL,
	"query" text NOT NULL,
	"created_by_user_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "report_user_states" (
	"tenant_id" bigint NOT NULL,
	"user_id" bigint NOT NULL,
	"report_key" varchar(60) NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"last_viewed_at" timestamp with time zone,
	CONSTRAINT "report_user_states_tenant_id_user_id_report_key_pk" PRIMARY KEY("tenant_id","user_id","report_key")
);
--> statement-breakpoint
ALTER TABLE "report_explorations" ADD CONSTRAINT "report_explorations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_explorations" ADD CONSTRAINT "report_explorations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_user_states" ADD CONSTRAINT "report_user_states_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_user_states" ADD CONSTRAINT "report_user_states_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "report_explorations_name_uq" ON "report_explorations" USING btree ("tenant_id",lower("name"));