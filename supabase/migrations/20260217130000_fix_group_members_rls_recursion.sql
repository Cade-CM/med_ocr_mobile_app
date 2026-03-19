-- ============================================================================
-- Fix recursive RLS on group_members
-- Error observed: 42P17 infinite recursion detected in policy for relation "group_members"
-- ============================================================================

-- A SECURITY DEFINER helper avoids recursive policy evaluation while checking
-- whether auth.uid() is already a member of a target group.
CREATE OR REPLACE FUNCTION public.is_member_of_group(target_group_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.group_members gm
    WHERE gm.group_id = target_group_id
      AND gm.user_key = auth.uid()
  );
$$;

-- Replace recursive policies with function-based checks.
DROP POLICY IF EXISTS "members_select" ON public.group_members;
CREATE POLICY "members_select"
  ON public.group_members FOR SELECT
  USING (
    user_key = auth.uid()
    OR public.is_member_of_group(group_id)
  );

DROP POLICY IF EXISTS "groups_select" ON public.user_groups;
CREATE POLICY "groups_select"
  ON public.user_groups FOR SELECT
  USING (
    created_by = auth.uid()
    OR public.is_member_of_group(id)
  );

