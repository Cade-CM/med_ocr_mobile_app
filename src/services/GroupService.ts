/**
 * Group Service
 * Manages user groups for the shared pet field view.
 * Groups let friends/family see each other's pets.
 */

import { supabase } from '@config/supabase';
import { requireUserKey } from '@services/AuthService';
import { logger } from '@utils/logger';
import type { UserGroup, GroupMember } from '../types/pet';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Generate a random 8-character uppercase alphanumeric invite code */
function generateInviteCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

// ---------------------------------------------------------------------------
// GroupService
// ---------------------------------------------------------------------------

export class GroupService {
  /**
   * Create a new group. Auto-generates a unique 8-char invite code.
   * The creator is automatically added as a member.
   */
  static async createGroup(name: string): Promise<UserGroup | null> {
    try {
      const userKey = await requireUserKey();

      // Try up to 5 times in case invite code collides (very unlikely)
      for (let attempt = 0; attempt < 5; attempt++) {
        const inviteCode = generateInviteCode();

        const { data: group, error: groupError } = await supabase
          .from('user_groups')
          .insert({ name: name.trim(), invite_code: inviteCode, created_by: userKey })
          .select()
          .single();

        if (groupError) {
          if (groupError.code === '23505') continue; // unique violation — retry
          logger.error('GroupService: createGroup error', groupError);
          return null;
        }

        // Auto-add creator as member
        await supabase
          .from('group_members')
          .insert({ group_id: group.id, user_key: userKey });

        logger.info('GroupService: group created');
        return group as UserGroup;
      }

      logger.error('GroupService: createGroup — exhausted invite code attempts');
      return null;
    } catch (err) {
      logger.error('GroupService: createGroup threw', err);
      return null;
    }
  }

  /**
   * Join a group using an 8-character invite code.
   */
  static async joinGroupByCode(inviteCode: string): Promise<UserGroup | null> {
    try {
      const userKey = await requireUserKey();
      const code = inviteCode.trim().toUpperCase();

      // Find the group
      const { data: group, error: groupError } = await supabase
        .from('user_groups')
        .select('*')
        .eq('invite_code', code)
        .maybeSingle();

      if (groupError) {
        logger.error('GroupService: joinGroupByCode lookup error', groupError);
        return null;
      }
      if (!group) return null; // invalid code

      // Check if already a member
      const { data: existing } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('group_id', group.id)
        .eq('user_key', userKey)
        .maybeSingle();

      if (existing) return group as UserGroup; // already a member — idempotent

      return await GroupService.joinGroup(group.id, userKey) ? (group as UserGroup) : null;
    } catch (err) {
      logger.error('GroupService: joinGroupByCode threw', err);
      return null;
    }
  }

  /**
   * Add a user to a group by IDs (internal helper).
   */
  static async joinGroup(groupId: string, userKey: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('group_members')
        .insert({ group_id: groupId, user_key: userKey });

      if (error) {
        logger.error('GroupService: joinGroup error', error);
        return false;
      }
      return true;
    } catch (err) {
      logger.error('GroupService: joinGroup threw', err);
      return false;
    }
  }

  /**
   * Get all groups the current user belongs to, with member count.
   */
  static async getUserGroups(): Promise<UserGroup[]> {
    try {
      const userKey = await requireUserKey();

      const { data: memberships, error: memError } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('user_key', userKey);

      if (memError || !memberships?.length) return [];

      const groupIds = memberships.map(m => m.group_id);

      const { data: groups, error: groupsError } = await supabase
        .from('user_groups')
        .select('*')
        .in('id', groupIds);

      if (groupsError) {
        logger.error('GroupService: getUserGroups error', groupsError);
        return [];
      }

      // Attach member counts
      const counts = await Promise.all(
        (groups ?? []).map(async g => {
          const { count } = await supabase
            .from('group_members')
            .select('*', { count: 'exact', head: true })
            .eq('group_id', g.id);
          return { ...g, member_count: count ?? 0 };
        })
      );

      return counts as UserGroup[];
    } catch (err) {
      logger.error('GroupService: getUserGroups threw', err);
      return [];
    }
  }

  /**
   * Get all members of a group with their user info and pet.
   */
  static async getGroupMembers(groupId: string): Promise<GroupMember[]> {
    try {
      const { data, error } = await supabase
        .from('group_members')
        .select(`
          group_id,
          user_key,
          joined_at,
          users!group_members_user_key_fkey (
            id,
            display_name,
            first_name
          ),
          pets!pets_user_key_fkey (*)
        `)
        .eq('group_id', groupId);

      if (error) {
        logger.error('GroupService: getGroupMembers error', error);
        return [];
      }

      return (data ?? []).map(m => ({
        group_id: m.group_id,
        user_key: m.user_key,
        joined_at: m.joined_at,
        user: (m as any).users ?? undefined,
        pet: (m as any).pets ?? undefined,
      })) as GroupMember[];
    } catch (err) {
      logger.error('GroupService: getGroupMembers threw', err);
      return [];
    }
  }

  /**
   * Remove the current user from a group.
   */
  static async leaveGroup(groupId: string): Promise<boolean> {
    try {
      const userKey = await requireUserKey();
      const { error } = await supabase
        .from('group_members')
        .delete()
        .eq('group_id', groupId)
        .eq('user_key', userKey);

      if (error) {
        logger.error('GroupService: leaveGroup error', error);
        return false;
      }
      return true;
    } catch (err) {
      logger.error('GroupService: leaveGroup threw', err);
      return false;
    }
  }

  /**
   * Delete a group (only the creator can do this — enforced by RLS).
   */
  static async deleteGroup(groupId: string): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('user_groups')
        .delete()
        .eq('id', groupId);

      if (error) {
        logger.error('GroupService: deleteGroup error', error);
        return false;
      }
      return true;
    } catch (err) {
      logger.error('GroupService: deleteGroup threw', err);
      return false;
    }
  }

  /**
   * Subscribe to real-time pet updates for all pets in a group.
   * Returns a Supabase channel — caller must call .unsubscribe() on cleanup.
   */
  static subscribeToGroupPets(
    groupId: string,
    onUpdate: (payload: unknown) => void
  ) {
    return supabase
      .channel(`group-pets-${groupId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pets' },
        onUpdate
      )
      .subscribe();
  }
}
