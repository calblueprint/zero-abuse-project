-- These tables were first applied to the shared database from the #89 branch,
-- so every statement is written to be safe where they already exist.
CREATE EXTENSION IF NOT EXISTS "vector";--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "item_articles" (
	"article_id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_id" uuid,
	"source_id" uuid NOT NULL,
	"url" text NOT NULL,
	"url_key" text NOT NULL,
	"content_hash" text NOT NULL,
	"title" text,
	"author" text,
	"published_at" timestamp with time zone,
	"article_text" text NOT NULL,
	"extraction" jsonb,
	"match_status" text NOT NULL,
	"match_reasoning" text,
	"match_candidates" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_articles_match_status_check" CHECK ("item_articles"."match_status" IN ('new_item', 'source_updated', 'duplicate_content', 'matched', 'pending_review', 'superseded')),
	CONSTRAINT "item_articles_content_hash_check" CHECK ("item_articles"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "item_articles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "item_embeddings" (
	"item_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"content" text NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "item_embeddings_item_id_kind_pk" PRIMARY KEY("item_id","kind"),
	CONSTRAINT "item_embeddings_kind_check" CHECK ("item_embeddings"."kind" IN ('title', 'summary', 'facts'))
);
--> statement-breakpoint
ALTER TABLE "item_embeddings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "itel_items" ADD COLUMN IF NOT EXISTS "source_urls" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "itel_items" ADD COLUMN IF NOT EXISTS "description" text;--> statement-breakpoint
ALTER TABLE "itel_items" ADD COLUMN IF NOT EXISTS "identifying_facts" jsonb;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_articles_item_id_itel_items_item_id_fk') THEN
		ALTER TABLE "item_articles" ADD CONSTRAINT "item_articles_item_id_itel_items_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itel_items"("item_id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_articles_source_id_sources_source_id_fk') THEN
		ALTER TABLE "item_articles" ADD CONSTRAINT "item_articles_source_id_sources_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("source_id") ON DELETE no action ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'item_embeddings_item_id_itel_items_item_id_fk') THEN
		ALTER TABLE "item_embeddings" ADD CONSTRAINT "item_embeddings_item_id_itel_items_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."itel_items"("item_id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "item_articles_url_key_content_hash_unique" ON "item_articles" USING btree ("url_key","content_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "item_articles_content_hash_idx" ON "item_articles" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "item_articles_item_id_idx" ON "item_articles" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "item_embeddings_embedding_idx" ON "item_embeddings" USING hnsw ("embedding" vector_cosine_ops);