-- ============================================================================
-- Pet Gamification System
-- Migration: 20260217000000_create_pet_system.sql
--
-- Creates 4 tables:
--   pets            - One pet per user, health driven by medication adherence
--   pet_interactions - Interaction log between users (social encouragement)
--   user_groups     - Groups for shared pet field view
--   group_members   - Many-to-many: users <-> groups
--
-- RLS:  Users see only their own pet + pets of group members
-- Apply via: supabase db push  OR  Supabase Dashboard > SQL editor
-- ============================================================================

-- ---------------------------------------------------------------------------
-- PETS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pets (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_key        uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name            text        NOT NULL,
  species         text        NOT NULL,
  health          integer     NOT NULL DEFAULT 100,
  happiness       integer     NOT NULL DEFAULT 100,
  energy          integer     NOT NULL DEFAULT 100,
  mood            text        NOT NULL DEFAULT 'excellent',
  position_x      numeric(5,4) NOT NULL DEFAULT 0.5,
  position_y      numeric(5,4) NOT NULL DEFAULT 0.5,
  accessories     jsonb       NOT NULL DEFAULT '[]'::jsonb,
  streak_days     integer     NOT NULL DEFAULT 0,
  last_health_update timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),

  -- Each user gets exactly one pet
  CONSTRAINT pets_user_key_unique UNIQUE (user_key),

  -- Name must be 3-15 characters
  CONSTRAINT pets_name_length CHECK (char_length(name) BETWEEN 3 AND 15),

  -- Valid species
  CONSTRAINT pets_species_check CHECK (species IN ('bunny', 'cat', 'dog', 'dragon')),

  -- Stats must be 0-100
  CONSTRAINT pets_health_range CHECK (health BETWEEN 0 AND 100),
  CONSTRAINT pets_happiness_range CHECK (happiness BETWEEN 0 AND 100),
  CONSTRAINT pets_energy_range CHECK (energy BETWEEN 0 AND 100),

  -- Valid mood values
  CONSTRAINT pets_mood_check CHECK (mood IN ('excellent', 'good', 'okay', 'sad', 'critical')),

  -- Position normalized 0-1
  CONSTRAINT pets_position_x_range CHECK (position_x BETWEEN 0 AND 1),
  CONSTRAINT pets_position_y_range CHECK (position_y BETWEEN 0 AND 1)
);

-- Indexes for pets
CREATE INDEX IF NOT EXISTS idx_pets_user_key ON public.pets (user_key);
CREATE INDEX IF NOT EXISTS idx_pets_health_update ON public.pets (last_health_update);

-- ---------------------------------------------------------------------------
-- PET INTERACTIONS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pet_interactions (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_key   uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  to_pet_id       uuid        NOT NULL REFERENCES public.pets(id) ON DELETE CASCADE,
  interaction_type text       NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),

  -- Valid interaction types
  CONSTRAINT pet_interactions_type_check
    CHECK (interaction_type IN ('good_job', 'encourage', 'high_five', 'send_love'))
);

-- Indexes for pet_interactions
CREATE INDEX IF NOT EXISTS idx_interactions_to_pet
  ON public.pet_interactions (to_pet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_interactions_from_user
  ON public.pet_interactions (from_user_key, created_at DESC);
-- Used for spam prevention: max 1 happiness boost per user per pet per day
CREATE INDEX IF NOT EXISTS idx_interactions_spam_check
  ON public.pet_interactions (from_user_key, to_pet_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- USER GROUPS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_groups (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text        NOT NULL,
  invite_code     text        NOT NULL,
  created_by      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now(),

  -- Invite codes must be unique (8 chars, uppercase alphanumeric)
  CONSTRAINT user_groups_invite_code_unique UNIQUE (invite_code),
  CONSTRAINT user_groups_name_length CHECK (char_length(name) BETWEEN 1 AND 50),
  CONSTRAINT user_groups_invite_code_format
    CHECK (invite_code ~ '^[A-Z0-9]{8}$')
);

-- Indexes for user_groups
CREATE INDEX IF NOT EXISTS idx_groups_invite_code ON public.user_groups (invite_code);
CREATE INDEX IF NOT EXISTS idx_groups_created_by ON public.user_groups (created_by);

-- ---------------------------------------------------------------------------
-- GROUP MEMBERS
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.group_members (
  group_id        uuid        NOT NULL REFERENCES public.user_groups(id) ON DELETE CASCADE,
  user_key        uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at       timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (group_id, user_key)
);

-- Indexes for group_members
CREATE INDEX IF NOT EXISTS idx_group_members_user
  ON public.group_members (user_key);
CREATE INDEX IF NOT EXISTS idx_group_members_group
  ON public.group_members (group_id);

-- ---------------------------------------------------------------------------
-- UPDATED_AT TRIGGER (auto-update pets.updated_at)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_pets_updated_at ON public.pets;
CREATE TRIGGER set_pets_updated_at
  BEFORE UPDATE ON public.pets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ---------------------------------------------------------------------------

ALTER TABLE public.pets           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pet_interactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_groups    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members  ENABLE ROW LEVEL SECURITY;

-- Helper: returns true if the current user is in the same group as target_user_key
CREATE OR REPLACE FUNCTION public.is_group_member_of(target_user_key uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm1
    JOIN public.group_members gm2 ON gm1.group_id = gm2.group_id
    WHERE gm1.user_key = auth.uid()
      AND gm2.user_key = target_user_key
  );
$$;

-- PETS policies --

-- Own pet: full CRUD
CREATE POLICY "pets_select_own"
  ON public.pets FOR SELECT
  USING (user_key = auth.uid());

CREATE POLICY "pets_select_group_members"
  ON public.pets FOR SELECT
  USING (public.is_group_member_of(user_key));

CREATE POLICY "pets_insert_own"
  ON public.pets FOR INSERT
  WITH CHECK (user_key = auth.uid());

CREATE POLICY "pets_update_own"
  ON public.pets FOR UPDATE
  USING (user_key = auth.uid())
  WITH CHECK (user_key = auth.uid());

CREATE POLICY "pets_delete_own"
  ON public.pets FOR DELETE
  USING (user_key = auth.uid());

-- PET_INTERACTIONS policies --

-- Anyone can see interactions sent to pets they can see
CREATE POLICY "interactions_select"
  ON public.pet_interactions FOR SELECT
  USING (
    from_user_key = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.pets p
      WHERE p.id = to_pet_id
        AND (p.user_key = auth.uid() OR public.is_group_member_of(p.user_key))
    )
  );

-- Can only send interactions to group members' pets (not your own)
CREATE POLICY "interactions_insert"
  ON public.pet_interactions FOR INSERT
  WITH CHECK (
    from_user_key = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.pets p
      WHERE p.id = to_pet_id
        AND p.user_key != auth.uid()
        AND public.is_group_member_of(p.user_key)
    )
  );

-- USER_GROUPS policies --

-- Members can see groups they belong to
CREATE POLICY "groups_select"
  ON public.user_groups FOR SELECT
  USING (
    created_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = id AND gm.user_key = auth.uid()
    )
  );

CREATE POLICY "groups_insert"
  ON public.user_groups FOR INSERT
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "groups_update"
  ON public.user_groups FOR UPDATE
  USING (created_by = auth.uid())
  WITH CHECK (created_by = auth.uid());

CREATE POLICY "groups_delete"
  ON public.user_groups FOR DELETE
  USING (created_by = auth.uid());

-- GROUP_MEMBERS policies --

-- See members of groups you belong to
CREATE POLICY "members_select"
  ON public.group_members FOR SELECT
  USING (
    user_key = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = group_id AND gm.user_key = auth.uid()
    )
  );

-- Anyone can join (insert with their own user_key)
CREATE POLICY "members_insert"
  ON public.group_members FOR INSERT
  WITH CHECK (user_key = auth.uid());

-- Can only leave (delete) your own membership
CREATE POLICY "members_delete"
  ON public.group_members FOR DELETE
  USING (user_key = auth.uid());
