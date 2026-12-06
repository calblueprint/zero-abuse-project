-- Written to be safe on databases that already have these changes.
DO $$
BEGIN
  IF to_regclass('public.item_sources') IS NULL THEN
    CREATE TABLE "item_sources" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
      "item_id" uuid NOT NULL,
      "source_id" uuid,
      "url" varchar NOT NULL,
      "title" varchar,
      "description" text,
      "doc_type" varchar,
      "format" varchar DEFAULT 'web' NOT NULL,
      "published_at" timestamp with time zone,
      "added_at" timestamp with time zone DEFAULT now() NOT NULL,
      "added_by" uuid,
      CONSTRAINT "item_sources_format_check" CHECK ("format" IN ('web', 'pdf')),
      CONSTRAINT "item_sources_item_id_itel_items_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itel_items"("item_id") ON DELETE cascade ON UPDATE no action,
      CONSTRAINT "item_sources_source_id_sources_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("source_id") ON DELETE set null ON UPDATE no action,
      CONSTRAINT "item_sources_added_by_users_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."users"("user_id") ON DELETE set null ON UPDATE no action
    );
    ALTER TABLE "item_sources" ENABLE ROW LEVEL SECURITY;
    CREATE UNIQUE INDEX "item_sources_item_url_unique" ON "item_sources" USING btree ("item_id","url");
    CREATE INDEX "item_sources_url_idx" ON "item_sources" USING btree ("url");

    -- Each incident's current source becomes its first document.
    INSERT INTO "item_sources" ("item_id", "source_id", "url", "title", "published_at", "added_at")
    SELECT "item_id", "source_id", "source_url", "title", "published_at", coalesce("added_at", now())
    FROM "itel_items"
    ON CONFLICT ("item_id", "url") DO NOTHING;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trends' AND column_name = 'updated_at'
  ) THEN
    ALTER TABLE "trends" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
    -- Existing patterns were last updated when they surfaced.
    UPDATE "trends" SET "updated_at" = "emerged_at";
  END IF;
END;
$$;
--> statement-breakpoint
ALTER TABLE "trends" DROP CONSTRAINT IF EXISTS "trends_priority_check";--> statement-breakpoint
ALTER TABLE "trends" ADD CONSTRAINT "trends_priority_check" CHECK ("trends"."priority" IN ('High', 'Moderate', 'Low', 'Unassessed'));
