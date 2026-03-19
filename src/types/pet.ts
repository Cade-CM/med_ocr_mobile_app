/**
 * Pet Gamification Type Definitions
 *
 * Central type definitions for the pet system. All services, components,
 * and screens import from here to keep types consistent.
 */

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export type PetSpecies =
  // Animated sprite-sheet species
  | 'dog' | 'knight'
  // Tiny RPG Character Asset Pack v1.02 (free, non-commercial)
  | 'soldier' | 'orc'
  // LimeZu Modern Tiles Characters (free version — NON-COMMERCIAL ONLY)
  | 'adam' | 'alex' | 'amelia' | 'bob';

export type PetMood = 'excellent' | 'good' | 'okay' | 'sad' | 'critical';

export type PetAnimationType =
  | 'idle'
  | 'walking'
  | 'hopping'
  | 'sleeping'
  | 'reaction';

export type InteractionType =
  | 'good_job'
  | 'encourage'
  | 'high_five'
  | 'send_love';

export type PetAccessory = 'hat' | 'glasses' | 'crown' | 'sparkles';

// ---------------------------------------------------------------------------
// Core Data Models (match Supabase schema)
// ---------------------------------------------------------------------------

export interface Pet {
  id: string;
  user_key: string;
  name: string;
  species: PetSpecies;
  health: number;      // 0-100
  happiness: number;   // 0-100
  energy: number;      // 0-100
  mood: PetMood;
  position_x: number;  // 0-1 normalized
  position_y: number;  // 0-1 normalized
  accessories: PetAccessory[];
  streak_days: number;
  last_health_update: string;
  created_at: string;
  updated_at: string;
  /** Joined from users table when fetching group pets */
  user?: {
    id: string;
    display_name?: string;
    first_name?: string;
    avatar_url?: string;
  };
}

export interface PetInteraction {
  id: string;
  from_user_key: string;
  to_pet_id: string;
  interaction_type: InteractionType;
  created_at: string;
  /** Joined sender info */
  sender?: {
    display_name?: string;
    first_name?: string;
  };
}

export interface UserGroup {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
  created_at: string;
  member_count?: number;
}

export interface GroupMember {
  group_id: string;
  user_key: string;
  joined_at: string;
  user?: {
    display_name?: string;
    first_name?: string;
    avatar_url?: string;
  };
  pet?: Pet;
}

// ---------------------------------------------------------------------------
// Calculated / Derived Types
// ---------------------------------------------------------------------------

/** Medication adherence stats used to compute pet health */
export interface MedicationStats {
  /** Doses taken in last 7 days */
  takenLast7Days: number;
  /** Total doses scheduled in last 7 days */
  scheduledLast7Days: number;
  /** 7-day adherence rate (0-100) */
  adherenceRate7Day: number;
  /** Doses taken in last 24 hours */
  takenLast24Hours: number;
  /** Total doses scheduled in last 24 hours */
  scheduledLast24Hours: number;
  /** How many doses missed in last 7 days */
  missedDoses: number;
  /** Current consecutive perfect days */
  streakDays: number;
}

/** Calculated pet stats before writing to DB */
export interface PetStats {
  health: number;
  happiness: number;
  energy: number;
  mood: PetMood;
  streak_days: number;
}

// ---------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------

export interface PetAnimationState {
  type: PetAnimationType;
  direction: 'left' | 'right';
  speed: number;
}

// ---------------------------------------------------------------------------
// Interaction display helpers
// ---------------------------------------------------------------------------

export const INTERACTION_LABELS: Record<InteractionType, string> = {
  good_job:  '👍 Good Job!',
  encourage: '💪 Keep Going!',
  high_five: '🙌 High Five',
  send_love: '❤️ Send Love',
};

export const INTERACTION_MESSAGES: Record<InteractionType, string> = {
  good_job:  'Good Job!',
  encourage: 'Keep Going!',
  high_five: 'High Five!',
  send_love: 'Sending Love!',
};

export const SPECIES_EMOJI: Record<PetSpecies, string> = {
  dog:     '🐶',
  knight:  '🛡️',
  soldier: '⚔️',
  orc:     '👹',
  adam:    '🧑',
  alex:    '🧑‍💻',
  amelia:  '👩',
  bob:     '👨',
};

export const SPECIES_LABELS: Record<PetSpecies, string> = {
  dog:     'Goblin',
  knight:  'Knight F',
  soldier: 'Dwarf M',
  orc:     'Orc Warrior',
  adam:    'Elf M',
  alex:    'Wizzard F',
  amelia:  'Doc',
  bob:     'Pumpkin Dude',
};

export const MOOD_COLORS: Record<PetMood, string> = {
  excellent: '#10b981',  // mint green
  good:      '#6366f1',  // indigo
  okay:      '#f59e0b',  // warm orange
  sad:       '#f97316',  // orange-red
  critical:  '#ef4444',  // soft red
};

export const MOOD_LABELS: Record<PetMood, string> = {
  excellent: 'Excellent',
  good:      'Good',
  okay:      'Okay',
  sad:       'Sad',
  critical:  'Critical',
};

// ---------------------------------------------------------------------------
// Streak-unlock thresholds (days → accessory)
// ---------------------------------------------------------------------------
export const STREAK_UNLOCKS: Array<{ days: number; accessory: PetAccessory; label: string }> = [
  { days:  7, accessory: 'hat',      label: 'Hat (7-day streak)'      },
  { days: 14, accessory: 'glasses',  label: 'Glasses (14-day streak)' },
  { days: 30, accessory: 'crown',    label: 'Crown (30-day streak)'   },
  { days: 60, accessory: 'sparkles', label: 'Sparkles (60-day streak)'},
];
