-- Run after migration 0013. Rerun to surface the same fixtures on the next visit.
INSERT INTO public.trends (trend_id, title, description, emerged_at, priority)
VALUES
  ('46f54c0c-419a-43a8-b7bf-ca1284e33cb1', '[UI test] High-priority pattern', 'Synthetic record for testing the pattern badge.', now(), 'High'),
  ('46f54c0c-419a-43a8-b7bf-ca1284e33cb2', '[UI test] Moderate-priority pattern', 'Synthetic record for testing the pattern badge.', now(), 'Moderate'),
  ('46f54c0c-419a-43a8-b7bf-ca1284e33cb3', '[UI test] Unassessed pattern', 'Synthetic record for testing the pattern badge.', now(), 'Unassessed')
ON CONFLICT (trend_id) DO UPDATE
SET emerged_at = excluded.emerged_at,
    priority = excluded.priority
WHERE trends.title = excluded.title
RETURNING title, priority, emerged_at;
