/**
 * AnimatedPet
 *
 * Composes PetSprite with Reanimated position + bounce layers.
 *
 * The animation stack (bottom → top):
 *   Animated.View [position: absolute, translateX/Y + scaleX flip]
 *     └─ Animated.View [idle bounce translateY]
 *          └─ Animated.View [tap reaction translateY + scale]
 *               └─ PetSprite (renders the correct frame via PetSpriteSheet)
 *
 * Sprite animation (IDLE vs WALK/RUN) is resolved inside PetSprite based
 * on `isMoving` — no extra props needed here.
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { SPECIES_DEFAULT_SIZE } from '../../constants/petSprites';
import { usePetAnimation, usePetReaction } from '../../hooks/usePetAnimation';
import type { Pet } from '../../types/pet';
import { PetSprite, type PetAnimationOverride } from './PetSprite';

interface AnimatedPetProps {
  pet: Pet;
  containerWidth: number;
  containerHeight: number;
  spriteSize?: number;
  enableMovement?: boolean;
  framed?: boolean;
  showName?: boolean;
  /** Force a specific sprite animation, bypassing the mood+movement logic */
  animationOverride?: PetAnimationOverride;
  ownerName?: string;
  showOwner?: boolean;
  onPress?: () => void;
}

export function AnimatedPet({
  pet,
  containerWidth,
  containerHeight,
  spriteSize,
  enableMovement = true,
  framed = true,
  showName = true,
  animationOverride,
  ownerName,
  showOwner = true,
  onPress,
}: AnimatedPetProps) {
  const effectiveSize = spriteSize ?? SPECIES_DEFAULT_SIZE[pet.species] ?? 96;

  const { animatedStyle, bounceStyle, isMoving } = usePetAnimation(
    pet,
    containerWidth,
    containerHeight,
    effectiveSize,
    enableMovement,
  );
  const { reactionStyle, triggerReaction } = usePetReaction();

  const handlePress = () => {
    triggerReaction();
    onPress?.();
  };

  return (
    <Animated.View style={[styles.absolute, animatedStyle]}>
      <Animated.View style={bounceStyle}>
        <Animated.View style={reactionStyle}>
          <PetSprite
            pet={pet}
            size={effectiveSize}
            framed={framed}
            showName={showName}
            isMoving={enableMovement && isMoving}
            animationOverride={animationOverride}
            ownerName={ownerName}
            showOwner={showOwner}
            onPress={handlePress}
          />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  absolute: {
    position: 'absolute',
  },
});
