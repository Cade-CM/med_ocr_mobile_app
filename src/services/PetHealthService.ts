/**
 * Pet Health Service
 * Calculates and updates pet stats based on medication adherence.
 * Pet health = medication adherence, gamifying consistent medication taking.
 */

import { supabase } from '@config/supabase';
import { requireUserKey } from '@services/AuthService';
import { logger } from '@utils/logger';
import type {
  Pet,
  PetStats,
  MedicationStats,
  PetMood,
  PetSpecies,
  PetAccessory,
} from '../types/pet';
import { STREAK_UNLOCKS } from '../types/pet';

// ---------------------------------------------------------------------------
// Adherence → Stats mapping
// ---------------------------------------------------------------------------

const MOOD_THRESHOLDS: Array<{ min: number; mood: PetMood; health: [number, number]; happiness: [number, number]; energy: [number, number] }> = [
  { min: 95, mood: 'excellent', health: [95, 100], happiness: [95, 100], energy: [90, 100] },
  { min: 80, mood: 'good',      health: [80, 94],  happiness: [75, 90],  energy: [70,  90] },
  { min: 60, mood: 'okay',      health: [60, 79],  happiness: [55, 74],  energy: [50,  70] },
  { min: 40, mood: 'sad',       health: [40, 59],  happiness: [35, 54],  energy: [30,  55] },
  { min:  0, mood: 'critical',  health: [0,  39],  happiness: [0,  34],  energy: [0,   35] },
];

function lerp(from: number, to: number, t: number): number {
  return Math.round(from + (to - from) * t);
}

// ---------------------------------------------------------------------------
// PetHealthService
// ---------------------------------------------------------------------------

export class PetHealthService {
  /**
   * Calculate pet stats from medication adherence data.
   * Pure function — no side effects.
   */
  static calculatePetStats(stats: MedicationStats): PetStats {
    const rate = stats.adherenceRate7Day;
    const threshold = MOOD_THRESHOLDS.find(t => rate >= t.min) ?? MOOD_THRESHOLDS[MOOD_THRESHOLDS.length - 1];

    // Interpolate within the band so stats move smoothly, not in jumps
    const bandStart = MOOD_THRESHOLDS.find(t => t.min <= rate && rate < (MOOD_THRESHOLDS[MOOD_THRESHOLDS.indexOf(t) - 1]?.min ?? 101))
      ?? threshold;
    const bandWidth = (MOOD_THRESHOLDS[MOOD_THRESHOLDS.indexOf(bandStart) - 1]?.min ?? 101) - bandStart.min;
    const t = bandWidth > 0 ? (rate - bandStart.min) / bandWidth : 1;

    const health    = lerp(threshold.health[0],    threshold.health[1],    t);
    const happiness = lerp(threshold.happiness[0], threshold.happiness[1], t)
                      - stats.missedDoses * 2; // -2 per missed dose
    const energy    = lerp(threshold.energy[0],    threshold.energy[1],    t);

    // Compute unlocked accessories from streak
    const accessories: PetAccessory[] = STREAK_UNLOCKS
      .filter(u => stats.streakDays >= u.days)
      .map(u => u.accessory);

    return {
      health:     Math.min(100, Math.max(0, health)),
      happiness:  Math.min(100, Math.max(0, happiness)),
      energy:     Math.min(100, Math.max(0, energy)),
      mood:       threshold.mood,
      streak_days: stats.streakDays,
    };
  }

  /**
   * Query Supabase for medication adherence stats over the last 7 days + 24 hours.
   */
  static async getMedicationStats(userKey: string): Promise<MedicationStats> {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const oneDayAgo    = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

    // Fetch all relevant events in last 7 days
    const { data: events, error } = await supabase
      .from('med_events')
      .select('event_type, event_time')
      .eq('user_key', userKey)
      .gte('event_time', sevenDaysAgo)
      .order('event_time', { ascending: false });

    if (error) {
      logger.error('PetHealthService: getMedicationStats error', error);
      // Return neutral stats on error
      return { takenLast7Days: 0, scheduledLast7Days: 1, adherenceRate7Day: 80, takenLast24Hours: 0, scheduledLast24Hours: 1, missedDoses: 0, streakDays: 0 };
    }

    const evts = events ?? [];
    const taken7       = evts.filter(e => e.event_type === 'taken').length;
    const missed7      = evts.filter(e => e.event_type === 'missed').length;
    const scheduled7   = taken7 + missed7 || 1; // prevent division by zero

    const last24       = evts.filter(e => e.event_time >= oneDayAgo);
    const taken24      = last24.filter(e => e.event_type === 'taken').length;
    const missed24     = last24.filter(e => e.event_type === 'missed').length;
    const scheduled24  = taken24 + missed24 || 1;

    const adherenceRate7Day = (taken7 / scheduled7) * 100;

    // Streak: count consecutive days with 100% adherence going back from today
    const streakDays = await PetHealthService.calculateStreak(userKey);

    return {
      takenLast7Days:      taken7,
      scheduledLast7Days:  scheduled7,
      adherenceRate7Day:   Math.min(100, adherenceRate7Day),
      takenLast24Hours:    taken24,
      scheduledLast24Hours: scheduled24,
      missedDoses:         missed7,
      streakDays,
    };
  }

  /** Calculate consecutive perfect-adherence days (no missed doses per day). */
  private static async calculateStreak(userKey: string): Promise<number> {
    try {
      const { data, error } = await supabase
        .from('med_events')
        .select('event_type, event_time')
        .eq('user_key', userKey)
        .in('event_type', ['taken', 'missed'])
        .order('event_time', { ascending: false })
        .limit(200);

      if (error || !data) return 0;

      // Group events by local date
      const byDay: Record<string, { taken: number; missed: number }> = {};
      for (const e of data) {
        const day = e.event_time.slice(0, 10); // YYYY-MM-DD
        if (!byDay[day]) byDay[day] = { taken: 0, missed: 0 };
        if (e.event_type === 'taken')  byDay[day].taken++;
        if (e.event_type === 'missed') byDay[day].missed++;
      }

      const sortedDays = Object.keys(byDay).sort().reverse();
      let streak = 0;
      for (const day of sortedDays) {
        const { taken, missed } = byDay[day];
        // Perfect day = at least one taken and zero missed
        if (taken > 0 && missed === 0) {
          streak++;
        } else {
          break;
        }
      }
      return streak;
    } catch {
      return 0;
    }
  }

  /**
   * Fetch and recalculate pet health for a user, then persist to Supabase.
   */
  static async updatePetHealth(userKey: string): Promise<PetStats | null> {
    try {
      const stats    = await PetHealthService.getMedicationStats(userKey);
      const petStats = PetHealthService.calculatePetStats(stats);

      const { error } = await supabase
        .from('pets')
        .update({
          health:      petStats.health,
          happiness:   petStats.happiness,
          energy:      petStats.energy,
          mood:        petStats.mood,
          streak_days: petStats.streak_days,
          last_health_update: new Date().toISOString(),
        })
        .eq('user_key', userKey);

      if (error) {
        logger.error('PetHealthService: updatePetHealth error', error);
        return null;
      }

      logger.debug('PetHealthService: pet health updated', { mood: petStats.mood });
      return petStats;
    } catch (err) {
      logger.error('PetHealthService: updatePetHealth threw', err);
      return null;
    }
  }

  /**
   * Create a new pet for a user (called during onboarding).
   */
  static async createPet(userKey: string, name: string, species: PetSpecies): Promise<Pet | null> {
    try {
      // Get initial stats (might be a new user with no events)
      let initialStats: PetStats = { health: 100, happiness: 100, energy: 100, mood: 'excellent', streak_days: 0 };
      try {
        const medStats = await PetHealthService.getMedicationStats(userKey);
        initialStats = PetHealthService.calculatePetStats(medStats);
      } catch {
        // new user, keep defaults
      }

      const { data, error } = await supabase
        .from('pets')
        .insert({
          user_key:   userKey,
          name:       name.trim(),
          species,
          health:     initialStats.health,
          happiness:  initialStats.happiness,
          energy:     initialStats.energy,
          mood:       initialStats.mood,
          position_x: 0.2 + Math.random() * 0.6,
          position_y: 0.3 + Math.random() * 0.4,
          accessories: [],
          streak_days: initialStats.streak_days,
        })
        .select()
        .single();

      if (error) {
        logger.error('PetHealthService: createPet error', error);
        return null;
      }

      logger.info('PetHealthService: pet created');
      return data as Pet;
    } catch (err) {
      logger.error('PetHealthService: createPet threw', err);
      return null;
    }
  }

  /**
   * Get a user's pet from Supabase.
   */
  static async getPetByUserId(userKey: string): Promise<Pet | null> {
    try {
      const { data, error } = await supabase
        .from('pets')
        .select('*')
        .eq('user_key', userKey)
        .maybeSingle();

      if (error) {
        logger.error('PetHealthService: getPetByUserId error', error);
        return null;
      }
      return data as Pet | null;
    } catch (err) {
      logger.error('PetHealthService: getPetByUserId threw', err);
      return null;
    }
  }

  /**
   * Get all pets belonging to members of a given group.
   * Joins user info for display names.
   */
  static async getGroupPets(groupId: string): Promise<Pet[]> {
    try {
      // Get user_keys for group members
      const { data: members, error: membersError } = await supabase
        .from('group_members')
        .select('user_key')
        .eq('group_id', groupId);

      if (membersError || !members?.length) return [];

      const userKeys = members.map(m => m.user_key);

      // Fetch pets for those users + join user display names
      const { data: pets, error: petsError } = await supabase
        .from('pets')
        .select(`
          *,
          users!pets_user_key_fkey (
            id,
            display_name,
            first_name
          )
        `)
        .in('user_key', userKeys);

      if (petsError) {
        logger.error('PetHealthService: getGroupPets error', petsError);
        return [];
      }

      return (pets ?? []).map(p => ({
        ...p,
        user: p.users ?? undefined,
      })) as Pet[];
    } catch (err) {
      logger.error('PetHealthService: getGroupPets threw', err);
      return [];
    }
  }

  /**
   * Update pet position (called when pet wanders on-screen).
   * Low-frequency — only called when user leaves/enters the field view.
   */
  static async updatePetPosition(petId: string, x: number, y: number): Promise<void> {
    try {
      await supabase
        .from('pets')
        .update({ position_x: x, position_y: y })
        .eq('id', petId);
    } catch (err) {
      logger.error('PetHealthService: updatePetPosition threw', err);
    }
  }

  /**
   * Update the species for an existing pet.
   * Used when user wants to switch pet type after onboarding.
   */
  static async updatePetSpecies(petId: string, species: PetSpecies): Promise<boolean> {
    try {
      const { error } = await supabase
        .from('pets')
        .update({ species })
        .eq('id', petId);

      if (error) {
        logger.error('PetHealthService: updatePetSpecies error', error);
        return false;
      }
      return true;
    } catch (err) {
      logger.error('PetHealthService: updatePetSpecies threw', err);
      return false;
    }
  }
}
