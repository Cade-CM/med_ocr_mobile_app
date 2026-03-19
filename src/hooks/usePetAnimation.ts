/**
 * usePetAnimation
 *
 * Drives per-pet position, bounce, flip-direction, and movement state using
 * react-native-reanimated v3 shared values for 60 fps native-thread animation.
 *
 * Returns `isMoving` so callers can switch the sprite sheet to a walk/run
 * animation while the pet is travelling between positions.
 *
 * Movement frequency is mood-driven (same as a Tamagotchi energy level):
 *   excellent → moves every 3 s  (energetic)
 *   good      → every 5 s
 *   okay      → every 9 s
 *   sad       → every 18 s  (sluggish)
 *   critical  → every 30 s  (barely moves)
 *
 * Bounce amplitude also degrades with mood so a sad pet barely bobs.
 */

import { useEffect, useRef, useState } from 'react';
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import type { Pet, PetMood } from '../types/pet';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SPRING = { damping: 14, stiffness: 90, mass: 0.8 } as const;

/** Interval between position moves, keyed by mood */
const MOVE_INTERVAL_MS: Record<PetMood, number> = {
  excellent: 3_000,
  good:      5_000,
  okay:      9_000,
  sad:       18_000,
  critical:  30_000,
};

/** Duration of a single position-spring animation (used to mark moving state) */
const MOVE_SPRING_DURATION_MS = 900;

/** Idle bounce height in logical pixels, keyed by mood */
const BOUNCE_AMPLITUDE: Record<PetMood, number> = {
  excellent: 9,
  good:      6,
  okay:      3,
  sad:       1,
  critical:  0,
};

/** Bounce period in ms — faster when energetic */
const BOUNCE_PERIOD_MS: Record<PetMood, number> = {
  excellent: 600,
  good:      750,
  okay:      900,
  sad:       1100,
  critical:  1400,
};

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface PetAnimationValues {
  animatedStyle: ReturnType<typeof useAnimatedStyle>;
  bounceStyle: ReturnType<typeof useAnimatedStyle>;
  /** True while the pet is actively moving to a new position */
  isMoving: boolean;
}

export function usePetAnimation(
  pet: Pet,
  containerWidth: number,
  containerHeight: number,
  petSize = 96,
  enableMovement = true,
): PetAnimationValues {
  const MARGIN = petSize / 2 + 8;

  const translateX = useSharedValue(pet.position_x * Math.max(0, containerWidth  - petSize));
  const translateY = useSharedValue(pet.position_y * Math.max(0, containerHeight - petSize));
  const scaleX     = useSharedValue(1);  // -1 = facing left
  const bounceY    = useSharedValue(0);

  // JS-side moving flag (drives sprite animation switch)
  const [isMoving, setIsMoving] = useState(false);
  const movingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef    = useRef<ReturnType<typeof setInterval> | null>(null);

  // ---------------------------------------------------------------------------
  // Centre pet when movement is disabled
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!enableMovement && containerWidth > 0 && containerHeight > 0) {
      const cx = (containerWidth  - petSize) / 2;
      const cy = (containerHeight - petSize) / 2;
      translateX.value = withTiming(cx, { duration: 300 });
      translateY.value = withTiming(cy, { duration: 300 });
      setIsMoving(false);
    }
  }, [enableMovement, containerWidth, containerHeight]);

  // ---------------------------------------------------------------------------
  // Idle bounce — amplitude + speed tied to mood
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const amplitude = BOUNCE_AMPLITUDE[pet.mood] ?? 0;
    const halfPeriod = Math.round((BOUNCE_PERIOD_MS[pet.mood] ?? 800) / 2);

    if (amplitude === 0) {
      bounceY.value = withTiming(0, { duration: 300 });
      return;
    }

    bounceY.value = withRepeat(
      withSequence(
        withTiming(-amplitude, { duration: halfPeriod, easing: Easing.out(Easing.quad) }),
        withTiming(0,          { duration: halfPeriod, easing: Easing.in(Easing.quad)  }),
      ),
      -1,   // infinite
      false,
    );
  }, [pet.mood]);

  // ---------------------------------------------------------------------------
  // Position movement — interval driven by mood
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!enableMovement) return;
    if (containerWidth === 0 || containerHeight === 0) return;

    const intervalMs = MOVE_INTERVAL_MS[pet.mood] ?? 10_000;

    const move = () => {
      const maxX = Math.max(MARGIN, containerWidth  - MARGIN - petSize);
      const maxY = Math.max(MARGIN, containerHeight - MARGIN - petSize);

      const newX = Math.random() * maxX;
      const newY = Math.random() * maxY;

      // Flip sprite to face direction of travel
      const deltaX = newX - translateX.value;
      scaleX.value = withTiming(deltaX < 0 ? -1 : 1, { duration: 80 });

      translateX.value = withSpring(newX, SPRING);
      translateY.value = withSpring(newY, SPRING);

      // Mark moving for the spring travel duration
      setIsMoving(true);
      if (movingTimerRef.current) clearTimeout(movingTimerRef.current);
      movingTimerRef.current = setTimeout(() => setIsMoving(false), MOVE_SPRING_DURATION_MS);
    };

    // Small random delay on first move so multiple pets don't all start together
    const initTimer = setTimeout(move, Math.random() * 2000 + 500);
    intervalRef.current = setInterval(move, intervalMs);

    return () => {
      clearTimeout(initTimer);
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (movingTimerRef.current) clearTimeout(movingTimerRef.current);
    };
  }, [pet.mood, containerWidth, containerHeight, enableMovement]);

  // ---------------------------------------------------------------------------
  // Animated styles
  // ---------------------------------------------------------------------------
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scaleX: scaleX.value },
    ],
  }));

  const bounceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: bounceY.value }],
  }));

  return { animatedStyle, bounceStyle, isMoving };
}

// ---------------------------------------------------------------------------
// One-shot tap reaction
// ---------------------------------------------------------------------------

/**
 * Returns an animated style + trigger fn.
 * Call triggerReaction() after a tap for a satisfying bounce-pop.
 */
export function usePetReaction() {
  const reactionY     = useSharedValue(0);
  const reactionScale = useSharedValue(1);

  const triggerReaction = () => {
    reactionY.value = withSequence(
      withTiming(-26, { duration: 130, easing: Easing.out(Easing.quad) }),
      withSpring(0,   { damping: 8, stiffness: 130 }),
    );
    reactionScale.value = withSequence(
      withTiming(1.35, { duration: 100 }),
      withSpring(1,    { damping: 10, stiffness: 110 }),
    );
  };

  const reactionStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: reactionY.value },
      { scale:      reactionScale.value },
    ],
  }));

  return { reactionStyle, triggerReaction };
}
