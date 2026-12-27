-- Run this SQL in your Supabase SQL Editor to set up BoliAI accent contributions.
-- Every submission is saved as 'pending' and nothing is public until you approve it.

CREATE TABLE IF NOT EXISTS public.contributions (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  city TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  consent_given BOOLEAN NOT NULL DEFAULT FALSE,
  phrases JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_contributions_status_city
  ON public.contributions (status, lower(city));

-- Enable Row Level Security (only backend service_role / sb_secret_ key writes/reads;
-- public clients have no direct access).
ALTER TABLE public.contributions ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.contributions TO service_role;

-- Storage setup (do this in Supabase Dashboard -> Storage):
-- 1. Create a PRIVATE bucket named: accent-contributions
-- 2. Keep "Public bucket" OFF.
-- 3. The backend uploads clips there and generates short-lived signed URLs
--    only for rows where status = 'approved'.
--
-- To approve a contribution:
--   UPDATE public.contributions SET status = 'approved' WHERE id = '<uuid>';
-- To remove a contribution on request:
--   DELETE FROM public.contributions WHERE id = '<uuid>';
--   (and delete its folder in Storage -> accent-contributions -> pending/<uuid>/)
