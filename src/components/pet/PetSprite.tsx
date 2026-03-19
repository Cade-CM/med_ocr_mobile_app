/**
 * PetSprite
 *
 * Renders the correct sprite sheet + animation for a pet based on its
 * species, mood, and movement state. Falls back to an emoji for species
 * that don't have sprite sheets yet.
 *
 * Animation resolution order:
 *   1. tapAnimation (brief reaction, e.g. JUMP / HAPPY) — highest priority
 *   2. animationOverride from parent (e.g. force IDLE on the home screen)
 *   3. getMoodAnimation() from constants — mood + isMoving → animation key
 */

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  SPECIES_DEFAULT_SIZE,
  TAP_ANIMATION_DURATION_MS,
  getMoodAnimation,
  getTapAnimation,
  resolveAnimation,
} from '../../constants/petSprites';
import type { Pet } from '../../types/pet';
import { SPECIES_EMOJI } from '../../types/pet';
import { PetSpriteSheet } from './PetSpriteSheet';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PetAnimationOverride = 'IDLE' | 'WALK' | 'RUN' | 'HURT' | 'JUMP' | 'HAPPY' | 'SIT';

export interface PetSpriteProps {
  pet: Pet;
  size?: number;
  /** Show the card frame around the sprite */
  framed?: boolean;
  showName?: boolean;
  /** Whether the pet is currently moving in the field */
  isMoving?: boolean;
  /** Force a specific animation key, bypassing mood logic */
  animationOverride?: PetAnimationOverride;
  ownerName?: string;
  showOwner?: boolean;
  onPress?: () => void;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function PetSprite({
  pet,
  size,          // defaults per-species via SPECIES_DEFAULT_SIZE below
  framed = true,
  showName = true,
  isMoving = false,
  animationOverride,
  ownerName,
  showOwner = true,
  onPress,
}: PetSpriteProps) {
  const displaySize = size ?? SPECIES_DEFAULT_SIZE[pet.species] ?? 96;

  const [tapAnimKey, setTapAnimKey] = useState<string | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handlePress = () => {
    const tapKey = getTapAnimation(pet.species);
    if (tapKey) {
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      setTapAnimKey(tapKey);
      tapTimerRef.current = setTimeout(() => {
        setTapAnimKey(null);
        tapTimerRef.current = null;
      }, TAP_ANIMATION_DURATION_MS);
    }
    onPress?.();
  };

  // Resolve which animation key to use
  const animKey =
    tapAnimKey ??
    animationOverride ??
    getMoodAnimation(pet.species, pet.mood, isMoving);

  const animDef = resolveAnimation(pet.species, animKey);

  const spriteEl = animDef ? (
    <PetSpriteSheet animation={animDef} size={displaySize} />
  ) : (
    <View style={[styles.emojiFallback, { width: displaySize, height: displaySize }]}>
      <Text style={{ fontSize: Math.max(24, Math.round(displaySize * 0.52)) }}>
        {SPECIES_EMOJI[pet.species]}
      </Text>
    </View>
  );

  return (
    <Pressable
      onPress={handlePress}
      hitSlop={8}
      style={[styles.container, framed && styles.framed]}
    >
      {spriteEl}
      {showName ? <Text style={styles.name}>{pet.name}</Text> : null}
      {showOwner && ownerName ? <Text style={styles.owner}>{ownerName}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
  framed: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.88)',
    // Subtle drop shadow for the card
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  emojiFallback: {
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: '800',
    color: '#111827',
    letterSpacing: 0.2,
  },
  owner: {
    marginTop: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#6b7280',
  },
});
