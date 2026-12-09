CREATE TABLE "pattern_views" (
	"user_id" uuid NOT NULL,
	"trend_id" uuid NOT NULL,
	CONSTRAINT "pattern_views_user_id_trend_id_pk" PRIMARY KEY("user_id","trend_id")
);
--> statement-breakpoint
ALTER TABLE "pattern_views" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pattern_views" ADD CONSTRAINT "pattern_views_user_id_users_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pattern_views" ADD CONSTRAINT "pattern_views_trend_id_trends_trend_id_fk" FOREIGN KEY ("trend_id") REFERENCES "public"."trends"("trend_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pattern_views_trend_id_idx" ON "pattern_views" USING btree ("trend_id");
--> statement-breakpoint
-- Preserve the pattern views still present in the old, bounded visit history.
INSERT INTO "pattern_views" ("user_id", "trend_id")
SELECT u."user_id", t."trend_id"
FROM "users" u
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(u."recently_accessed"::jsonb) = 'array'
    THEN u."recently_accessed"::jsonb ELSE '[]'::jsonb END
) AS visits(entry)
JOIN "trends" t ON t."trend_id" = CASE
  WHEN visits.entry->>'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    THEN (visits.entry->>'id')::uuid END
WHERE visits.entry->>'kind' = 'pattern'
ON CONFLICT DO NOTHING;