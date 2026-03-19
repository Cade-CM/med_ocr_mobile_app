/**
 * Pet Interaction Service
 * Handles social interactions between users' pets.
 * Sends push notifications and applies happiness boosts.
 */

import { supabase } from '@config/supabase';
import { requireUserKey } from '@services/AuthService';
import { logger } from '@utils/logger';
import * as Notifications from 'expo-notifications';
import type { PetInteraction, InteractionType } from '../types/pet';
import { INTERACTION_MESSAGES } from '../types/pet';

export class PetInteractionService {
  /**
   * Send an interaction to a pet. Applies a happiness boost (max +2, once per user per pet per day).
   */
  static async sendInteraction(
    petId: string,
    type: InteractionType,
  ): Promise<PetInteraction | null> {
    try {
      const fromUserKey = await requireUserKey();

      // Check spam: max 1 boost per user per pet per calendar day
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const { data: existing } = await supabase
        .from('pet_interactions')
        .select('id')
        .eq('from_user_key', fromUserKey)
        .eq('to_pet_id', petId)
        .gte('created_at', todayStart.toISOString())
        .maybeSingle();

      // Insert the interaction regardless (for history), but only boost if first today
      const { data: interaction, error } = await supabase
        .from('pet_interactions')
        .insert({ from_user_key: fromUserKey, to_pet_id: petId, interaction_type: type })
        .select()
        .single();

      if (error) {
        logger.error('PetInteractionService: sendInteraction error', error);
        return null;
      }

      // Apply happiness boost if first interaction today
      if (!existing) {
        await PetInteractionService.applyHappinessBoost(petId);
      }

      // Send push notification to pet owner
      await PetInteractionService.sendInteractionNotification(petId, fromUserKey, type);

      return interaction as PetInteraction;
    } catch (err) {
      logger.error('PetInteractionService: sendInteraction threw', err);
      return null;
    }
  }

  /** Apply a +2 happiness boost to the pet, capped at 100. */
  private static async applyHappinessBoost(petId: string): Promise<void> {
    try {
      // Read current happiness
      const { data: pet } = await supabase
        .from('pets')
        .select('happiness')
        .eq('id', petId)
        .maybeSingle();

      if (!pet) return;

      const newHappiness = Math.min(100, (pet.happiness as number) + 2);
      await supabase
        .from('pets')
        .update({ happiness: newHappiness })
        .eq('id', petId);
    } catch (err) {
      logger.error('PetInteractionService: applyHappinessBoost threw', err);
    }
  }

  /** Send a push notification to the pet owner. */
  private static async sendInteractionNotification(
    petId: string,
    fromUserKey: string,
    type: InteractionType,
  ): Promise<void> {
    try {
      // Get pet info (name + owner expo push token via user settings)
      const { data: petRow } = await supabase
        .from('pets')
        .select('name, user_key')
        .eq('id', petId)
        .maybeSingle();

      if (!petRow) return;

      // Get sender's display name
      const { data: sender } = await supabase
        .from('users')
        .select('display_name, first_name')
        .eq('id', fromUserKey)
        .maybeSingle();

      const senderName = (sender as any)?.display_name
        || (sender as any)?.first_name
        || 'A friend';

      const petName = petRow.name as string;
      const message = INTERACTION_MESSAGES[type];

      // Get push token from user_settings
      const { data: settings } = await supabase
        .from('user_settings')
        .select('push_token')
        .eq('user_key', petRow.user_key as string)
        .maybeSingle();

      const pushToken = (settings as any)?.push_token as string | undefined;

      if (pushToken?.startsWith('ExponentPushToken')) {
        // Send via Expo Push API
        await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: pushToken,
            title: `💚 ${petName} got some love!`,
            body: `${senderName}: "${message}"`,
            data: { type: 'pet_interaction', petId, interactionType: type },
          }),
        });
      }

      logger.debug('PetInteractionService: notification sent');
    } catch (err) {
      logger.error('PetInteractionService: sendInteractionNotification threw', err);
    }
  }

  /**
   * Get the last N interactions sent to a specific pet.
   */
  static async getInteractionHistory(
    petId: string,
    limit = 20,
  ): Promise<PetInteraction[]> {
    try {
      const { data, error } = await supabase
        .from('pet_interactions')
        .select(`
          id,
          from_user_key,
          to_pet_id,
          interaction_type,
          created_at,
          users!pet_interactions_from_user_key_fkey (
            display_name,
            first_name
          )
        `)
        .eq('to_pet_id', petId)
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        logger.error('PetInteractionService: getInteractionHistory error', error);
        return [];
      }

      return (data ?? []).map(row => ({
        ...row,
        sender: (row as any).users ?? undefined,
      })) as PetInteraction[];
    } catch (err) {
      logger.error('PetInteractionService: getInteractionHistory threw', err);
      return [];
    }
  }
}
