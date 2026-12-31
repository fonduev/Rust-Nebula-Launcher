-- Non-sensitive Microsoft profile link metadata for Nebula Profiles.
-- Never stores OAuth access tokens, refresh tokens, Xbox UHS, or XSTS secrets.
ALTER TABLE IF EXISTS public.nebula_profiles
  ADD COLUMN IF NOT EXISTS linked_mc_uuid text,
  ADD COLUMN IF NOT EXISTS linked_mc_username text,
  ADD COLUMN IF NOT EXISTS linked_mc_verified boolean NOT NULL DEFAULT false;
