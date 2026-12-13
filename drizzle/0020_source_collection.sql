ALTER TABLE "sources" ADD COLUMN "collection_method" varchar DEFAULT 'crawl' NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "collection_url" text;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "collection_config" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD COLUMN "content_policy" varchar DEFAULT 'full_text' NOT NULL;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_collection_method_check" CHECK ("sources"."collection_method" IN ('crawl', 'feed', 'sitemap', 'api'));--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_content_policy_check" CHECK ("sources"."content_policy" IN ('full_text', 'summary_only'));