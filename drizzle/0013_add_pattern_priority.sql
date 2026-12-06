ALTER TABLE "public"."trends" ADD COLUMN IF NOT EXISTS "priority" varchar;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.trends'::regclass
      AND conname = 'trends_priority_check'
  ) THEN
    ALTER TABLE "public"."trends" ADD CONSTRAINT "trends_priority_check"
      CHECK ("priority" IN ('High', 'Moderate', 'Unassessed'));
  END IF;
END;
$$;
