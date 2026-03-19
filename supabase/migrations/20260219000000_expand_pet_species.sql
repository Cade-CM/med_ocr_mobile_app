-- ============================================================================
-- Migration: 20260219000000_expand_pet_species.sql
--
-- Expands the pets.species CHECK constraint to include new sprite-sheet
-- species added in this release:
--   - soldier  (Tiny RPG Character Asset Pack v1.02 — non-commercial free)
--   - orc      (Tiny RPG Character Asset Pack v1.02 — non-commercial free)
--   - adam / alex / amelia / bob  (LimeZu Modern Tiles — non-commercial free)
--
-- NOTE: Replace free-version assets with commercially licensed equivalents
-- before any paid distribution of the app.
--
-- Apply via: supabase db push  OR  Supabase Dashboard > SQL editor
-- ============================================================================

-- Drop the old constraint
ALTER TABLE public.pets
  DROP CONSTRAINT IF EXISTS pets_species_check;

-- Add the expanded constraint with all valid species
ALTER TABLE public.pets
  ADD CONSTRAINT pets_species_check CHECK (
    species IN (
      -- Original emoji-fallback species
      'bunny', 'cat', 'dragon',
      -- Sprite-sheet species
      'dog', 'knight',
      -- Tiny RPG characters (v1.02, non-commercial free)
      'soldier', 'orc',
      -- LimeZu Modern Tiles characters (free version, non-commercial only)
      'adam', 'alex', 'amelia', 'bob'
    )
  );
