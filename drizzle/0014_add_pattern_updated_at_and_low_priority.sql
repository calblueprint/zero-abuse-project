-- Written to be safe on databases that already have these changes.
DO $$
BEGIN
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
