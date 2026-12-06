CREATE TABLE "source_crawl_runs" (
	"source_id" uuid NOT NULL,
	"finished_at" timestamp with time zone NOT NULL,
	"succeeded" boolean NOT NULL,
	CONSTRAINT "source_crawl_runs_source_id_finished_at_pk" PRIMARY KEY("source_id","finished_at")
);
--> statement-breakpoint
ALTER TABLE "source_crawl_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "source_crawl_runs" ADD CONSTRAINT "source_crawl_runs_source_id_sources_source_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("source_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "source_crawl_runs_finished_at_idx" ON "source_crawl_runs" USING btree ("finished_at");
--> statement-breakpoint
INSERT INTO "source_crawl_runs" ("source_id", "finished_at", "succeeded")
SELECT "source_id", "last_crawled_at", "last_crawl_succeeded"
FROM "sources"
WHERE "last_crawled_at" IS NOT NULL AND "last_crawl_succeeded" IS NOT NULL
ON CONFLICT ("source_id", "finished_at") DO NOTHING;
