/**
 * petSprites.ts
 *
 * Single source of truth for ALL pet sprite sheet configurations.
 *
 * Design rules (from the KnightSpriteViewer reference pattern):
 *   - One animation key → one SpriteAnimationDef (one PNG, one row)
 *   - cols/rows: set to 0 to let PetSpriteSheet auto-detect from the PNG size
 *   - frames: use 'all' to play every frame in the grid in order,
 *             or a number[] for custom subsequences
 *
 * Adding a new species:
 *   1. Add animation type + animation map (below)
 *   2. Add to resolveAnimation() switch
 *   3. Add to getMoodAnimation() switch
 *   4. Add species key to PetSpecies in types/pet.ts
 *   5. Add DB migration for the CHECK constraint
 */

import type { ImageSourcePropType } from 'react-native';
import type { PetMood, PetSpecies } from '../types/pet';

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

export interface SpriteAnimationDef {
  sheet: ImageSourcePropType;
  /** Width of one frame in source pixels */
  frameWidth: number;
  /** Height of one frame in source pixels */
  frameHeight: number;
  /** Columns in the sprite sheet. Set 0 to auto-detect. */
  cols: number;
  /** Rows in the sprite sheet. Set 0 to auto-detect. */
  rows: number;
  /** Frame indices to play, or 'all' for the full grid in order */
  frames: number[] | 'all';
  fps: number;
  loop: boolean;
}

export type SpeciesAnimationMap<K extends string> = Record<K, SpriteAnimationDef>;

// ============================================================================
// KNIGHT  (assets/Pets/knight/)  — 84×84 frames, known counts
// ============================================================================

export type KnightAnimationKey = 'IDLE' | 'WALK' | 'RUN' | 'HURT' | 'JUMP';

export const KNIGHT_ANIMATIONS: SpeciesAnimationMap<KnightAnimationKey> = {
  IDLE: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/knight_knightf_idle_anim.png'),
    frameWidth: 16, frameHeight: 28, cols: 4, rows: 1,
    frames: 'all', fps: 6, loop: true,
  },
  WALK: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/knight_knightf_run_anim.png'),
    frameWidth: 16, frameHeight: 28, cols: 4, rows: 1,
    frames: 'all', fps: 10, loop: true,
  },
  RUN: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/knight_knightf_run_anim.png'),
    frameWidth: 16, frameHeight: 28, cols: 4, rows: 1,
    frames: 'all', fps: 12, loop: true,
  },
  HURT: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/knight_knightf_idle_anim.png'),
    frameWidth: 16, frameHeight: 28, cols: 4, rows: 1,
    frames: [0], fps: 6, loop: false,
  },
  JUMP: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/knight_knightf_run_anim.png'),
    frameWidth: 16, frameHeight: 28, cols: 4, rows: 1,
    frames: [1, 2], fps: 10, loop: false,
  },
};

// ============================================================================
// DOG  (assets/Pets/Goldie_Dog_V3.png)  — 155×200 frames, 4 cols × 8 rows
// ============================================================================

export type DogAnimationKey = 'IDLE' | 'WALK' | 'SIT' | 'HAPPY';

export const DOG_ANIMATIONS: SpeciesAnimationMap<DogAnimationKey> = {
  IDLE: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/dog_goblin_idle_anim.png'),
    frameWidth: 16, frameHeight: 16, cols: 4, rows: 1,
    frames: 'all', fps: 5, loop: true,
  },
  WALK: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/dog_goblin_run_anim.png'),
    frameWidth: 16, frameHeight: 16, cols: 4, rows: 1,
    frames: 'all', fps: 10, loop: true,
  },
  SIT: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/dog_goblin_idle_anim.png'),
    frameWidth: 16, frameHeight: 16, cols: 4, rows: 1,
    frames: [0], fps: 5, loop: true,
  },
  HAPPY: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/dog_goblin_run_anim.png'),
    frameWidth: 16, frameHeight: 16, cols: 4, rows: 1,
    frames: [0, 1, 2, 3, 2, 1], fps: 10, loop: true,
  },
};

// ============================================================================
// SOLDIER  (Tiny RPG Character Asset Pack v1.02 — Soldier with shadows)
// Frame size: 96×96 px per frame, single-row sheets, cols auto-detected.
// ============================================================================

export type SoldierAnimationKey =
  | 'IDLE' | 'WALK' | 'ATTACK1' | 'ATTACK2' | 'ATTACK3' | 'HURT' | 'DEATH';

const SOLDIER_FRAME_W = 16;
const SOLDIER_FRAME_H = 28;

export const SOLDIER_ANIMATIONS: SpeciesAnimationMap<SoldierAnimationKey> = {
  IDLE: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_idle_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: 'all', fps: 6, loop: true,
  },
  WALK: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_run_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: 'all', fps: 10, loop: true,
  },
  ATTACK1: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_run_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: [0, 1, 2, 3], fps: 12, loop: false,
  },
  ATTACK2: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_run_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: [3, 2, 1, 0], fps: 12, loop: false,
  },
  ATTACK3: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_run_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: [1, 2, 3, 2, 1], fps: 12, loop: false,
  },
  HURT: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_idle_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: [0], fps: 6, loop: false,
  },
  DEATH: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/soldier_dwarfm_idle_anim.png'),
    frameWidth: SOLDIER_FRAME_W, frameHeight: SOLDIER_FRAME_H, cols: 4, rows: 1,
    frames: [3, 2, 1, 0], fps: 5, loop: false,
  },
};

// ============================================================================
// ORC  (Tiny RPG Character Asset Pack v1.02 — Orc with shadows)
// ============================================================================

export type OrcAnimationKey =
  | 'IDLE' | 'WALK' | 'ATTACK1' | 'ATTACK2' | 'HURT' | 'DEATH';

const ORC_FRAME_W = 16;
const ORC_FRAME_H = 23;

export const ORC_ANIMATIONS: SpeciesAnimationMap<OrcAnimationKey> = {
  IDLE: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/orc_orcwarrior_idle_anim.png'),
    frameWidth: ORC_FRAME_W, frameHeight: ORC_FRAME_H, cols: 4, rows: 1,
    frames: 'all', fps: 6, loop: true,
  },
  WALK: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/orc_orcwarrior_run_anim.png'),
    frameWidth: ORC_FRAME_W, frameHeight: ORC_FRAME_H, cols: 4, rows: 1,
    frames: 'all', fps: 10, loop: true,
  },
  ATTACK1: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/orc_orcwarrior_run_anim.png'),
    frameWidth: ORC_FRAME_W, frameHeight: ORC_FRAME_H, cols: 4, rows: 1,
    frames: [0, 1, 2, 3], fps: 12, loop: false,
  },
  ATTACK2: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/orc_orcwarrior_run_anim.png'),
    frameWidth: ORC_FRAME_W, frameHeight: ORC_FRAME_H, cols: 4, rows: 1,
    frames: [3, 2, 1, 0], fps: 12, loop: false,
  },
  HURT: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/orc_orcwarrior_idle_anim.png'),
    frameWidth: ORC_FRAME_W, frameHeight: ORC_FRAME_H, cols: 4, rows: 1,
    frames: [0], fps: 6, loop: false,
  },
  DEATH: {
    sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/orc_orcwarrior_idle_anim.png'),
    frameWidth: ORC_FRAME_W, frameHeight: ORC_FRAME_H, cols: 4, rows: 1,
    frames: [3, 2, 1, 0], fps: 5, loop: false,
  },
};

// ============================================================================
// MODERN TILE CHARACTERS  (LimeZu Modern Tiles Free — NON-COMMERCIAL ONLY)
//
// Confirmed frame geometry (measured from PNG binary headers):
//   idle_anim / run / sit:  384×32 px → 24 cols × 1 row of 16×32 px frames
//   phone:                  144×32 px →  9 cols × 1 row of 16×32 px frames
//
// Each character body spans TWO tile rows (16 px wide × 32 px tall).
// Using frameHeight:16 only draws the top half (head only). Must use 32.
//
// The 24 columns are 6 frames × 4 facing directions:
//   cols  0– 5 = face DOWN  ← we play only these (down-facing idle)
//   cols  6–11 = face LEFT
//   cols 12–17 = face RIGHT
//   cols 18–23 = face UP
// Phone has 3 frames × 3 directions (no UP): cols 0–2 = face DOWN.
//
// NOTE: Replace assets with licensed versions before commercial use.
// ============================================================================

export type ModernCharAnimationKey = 'IDLE' | 'WALK' | 'PHONE';

// Metro bundler requires static require() paths — no dynamic template literals.
export const ADAM_ANIMATIONS: SpeciesAnimationMap<ModernCharAnimationKey> = {
  IDLE:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/adam_elfm_idle_anim.png'), frameWidth: 16, frameHeight: 28, cols: 4, rows: 1, frames: 'all', fps: 6, loop: true  },
  WALK:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/adam_elfm_run_anim.png'),  frameWidth: 16, frameHeight: 28, cols: 4, rows: 1, frames: 'all', fps: 10, loop: true  },
  PHONE: { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/adam_elfm_run_anim.png'),  frameWidth: 16, frameHeight: 28, cols: 4, rows: 1, frames: [0, 1, 2], fps: 8, loop: false },
};

export const ALEX_ANIMATIONS: SpeciesAnimationMap<ModernCharAnimationKey> = {
  IDLE:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/alex_wizzardf_idle_anim.png'), frameWidth: 16, frameHeight: 28, cols: 4, rows: 1, frames: 'all', fps: 6, loop: true  },
  WALK:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/alex_wizzardf_run_anim.png'),  frameWidth: 16, frameHeight: 28, cols: 4, rows: 1, frames: 'all', fps: 10, loop: true  },
  PHONE: { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/alex_wizzardf_run_anim.png'),  frameWidth: 16, frameHeight: 28, cols: 4, rows: 1, frames: [0, 1, 2], fps: 8, loop: false },
};

export const AMELIA_ANIMATIONS: SpeciesAnimationMap<ModernCharAnimationKey> = {
  IDLE:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/amelia_doc_idle_anim.png'), frameWidth: 16, frameHeight: 23, cols: 4, rows: 1, frames: 'all', fps: 6, loop: true  },
  WALK:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/amelia_doc_run_anim.png'),  frameWidth: 16, frameHeight: 23, cols: 4, rows: 1, frames: 'all', fps: 10, loop: true  },
  PHONE: { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/amelia_doc_run_anim.png'),  frameWidth: 16, frameHeight: 23, cols: 4, rows: 1, frames: [0, 1, 2], fps: 8, loop: false },
};

export const BOB_ANIMATIONS: SpeciesAnimationMap<ModernCharAnimationKey> = {
  IDLE:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/bob_pumpkin_idle_anim.png'), frameWidth: 16, frameHeight: 23, cols: 4, rows: 1, frames: 'all', fps: 6, loop: true  },
  WALK:  { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/bob_pumpkin_run_anim.png'),  frameWidth: 16, frameHeight: 23, cols: 4, rows: 1, frames: 'all', fps: 10, loop: true  },
  PHONE: { sheet: require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/generated/bob_pumpkin_run_anim.png'),  frameWidth: 16, frameHeight: 23, cols: 4, rows: 1, frames: [0, 1, 2], fps: 8, loop: false },
};

// ============================================================================
// Tileset assets (for room scene)
// ============================================================================

export const TILESET_ROOM_BUILDER_16 = require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7.png');
export const TILESET_INTERIORS_16    = require('../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7.png');
export const TILESET_ROOM_BUILDER_32 = require('../../assets/Modern tiles_Free/Interiors_free/32x32/Room_Builder_free_32x32.png');
export const TILESET_INTERIORS_32    = require('../../assets/Modern tiles_Free/Interiors_free/32x32/Interiors_free_32x32.png');

/** Size of one tile in the 16px tilesets */
export const TILE_SIZE_16 = 16;
/** Size of one tile in the 32px tilesets */
export const TILE_SIZE_32 = 32;

// ============================================================================
// Animation resolution helpers
// ============================================================================

/**
 * Given a species + animation key string, return the SpriteAnimationDef.
 * All current species have sprite sheets; no emoji fallback remains.
 */
export function resolveAnimation(
  species: PetSpecies,
  animKey: string,
): SpriteAnimationDef | null {
  switch (species) {
    case 'knight': {
      const k = animKey as KnightAnimationKey;
      return KNIGHT_ANIMATIONS[k] ?? KNIGHT_ANIMATIONS.IDLE;
    }
    case 'dog': {
      const k = animKey as DogAnimationKey;
      return DOG_ANIMATIONS[k] ?? DOG_ANIMATIONS.IDLE;
    }
    case 'soldier': {
      const k = animKey as SoldierAnimationKey;
      return SOLDIER_ANIMATIONS[k] ?? SOLDIER_ANIMATIONS.IDLE;
    }
    case 'orc': {
      const k = animKey as OrcAnimationKey;
      return ORC_ANIMATIONS[k] ?? ORC_ANIMATIONS.IDLE;
    }
    case 'adam':   return ADAM_ANIMATIONS[animKey   as ModernCharAnimationKey] ?? ADAM_ANIMATIONS.IDLE;
    case 'alex':   return ALEX_ANIMATIONS[animKey   as ModernCharAnimationKey] ?? ALEX_ANIMATIONS.IDLE;
    case 'amelia': return AMELIA_ANIMATIONS[animKey as ModernCharAnimationKey] ?? AMELIA_ANIMATIONS.IDLE;
    case 'bob':    return BOB_ANIMATIONS[animKey    as ModernCharAnimationKey] ?? BOB_ANIMATIONS.IDLE;
    default:
      return null;
  }
}

/**
 * Map a species + mood → the idle/resting animation key.
 *
 * All species always show an IDLE sprite — the pet moves around the screen
 * via Reanimated position animations but the sprite never switches to WALK.
 * Tap reactions (getTapAnimation) provide the only non-idle animation.
 * `isMoving` is kept for potential future use but currently unused.
 */
export function getMoodAnimation(
  species: PetSpecies,
  mood: PetMood,
  _isMoving: boolean,  // reserved — not used; pets always show IDLE
): string {
  switch (species) {
    case 'knight':
      if (mood === 'critical') return 'HURT';
      return 'IDLE';

    case 'dog':
      if (mood === 'excellent') return 'HAPPY';
      if (mood === 'critical' || mood === 'sad') return 'SIT';
      return 'IDLE';

    case 'soldier':
      if (mood === 'critical') return 'HURT';
      return 'IDLE';

    case 'orc':
      if (mood === 'critical') return 'HURT';
      return 'IDLE';

    case 'adam':
    case 'alex':
    case 'amelia':
    case 'bob':
      // Modern chars only have IDLE and PHONE — always show IDLE at rest
      return 'IDLE';

    default:
      return 'IDLE';
  }
}

/**
 * One-shot animation played on tap.
 *  - knight:  JUMP  (heroic leap)
 *  - dog:     HAPPY (tail-wag burst)
 *  - soldier: ATTACK1 (sword slash)
 *  - orc:     ATTACK1 (axe swing)
 *  - modern:  PHONE  (pulls out phone — checking their meds!)
 */
export function getTapAnimation(species: PetSpecies): string | null {
  switch (species) {
    case 'knight':  return 'JUMP';
    case 'dog':     return 'HAPPY';
    case 'soldier': return 'ATTACK1';
    case 'orc':     return 'ATTACK1';
    case 'adam':
    case 'alex':
    case 'amelia':
    case 'bob':     return 'PHONE';
    default:        return null;
  }
}

// ============================================================================
// Per-species default display size (logical pixels)
//
// Sizes are tuned so each character's VISIBLE body appears roughly the same
// height as the Dog at size 96 (whose 155×200 px frame fills most of viewH).
//
// Soldier / Orc:  96×100 px frame, character occupies ~65% → needs ~152px to
//                 look the same height as Dog's ~100 px visible body.
// Knight:         84×84 px frame, fills ~80% → needs ~120 px.
// Modern chars:   16×16 px frame fills 100% → 80 px keeps them readable
//                 without overflowing small screens or group-field layouts.
// ============================================================================

export const SPECIES_DEFAULT_SIZE: Record<PetSpecies, number> = {
  dog:     72,
  knight:  72,
  soldier: 72,
  orc:     72,
  adam:    72,
  alex:    72,
  amelia:  72,
  bob:     72,
};

/** Duration (ms) to hold tap-reaction animation before reverting */
export const TAP_ANIMATION_DURATION_MS = 1400;
