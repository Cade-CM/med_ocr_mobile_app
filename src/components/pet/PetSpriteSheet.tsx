/**
 * PetSpriteSheet (Skia)
 *
 * Replaces the old overflow:hidden / View-pan approach with a Skia Canvas.
 * Benefits:
 *   - Nearest-neighbour sampling → crisp pixel art, no blurring when upscaled
 *   - Native canvas clipping → no nested Views with overflow:hidden
 *   - Single GPU texture per sprite sheet (useImage caches by source)
 *
 * How it works:
 *   The full sprite sheet is drawn onto a Canvas sized to one frame.
 *   By offsetting the image by -(col × frameDisplayW, row × frameDisplayH),
 *   the target frame lands at (0,0) and the Canvas clips everything else away.
 *
 * Frame cycling stays on the JS thread (setInterval) — 8–12 fps is well
 * within budget for pixel art and avoids Reanimated shared-value overhead
 * for a simple counter.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import {
  Canvas,
  FilterMode,
  Image as SkImage,
  MipmapMode,
  useImage,
} from '@shopify/react-native-skia';
import type { SpriteAnimationDef } from '../../constants/petSprites';

export interface PetSpriteSheetProps {
  animation: SpriteAnimationDef;
  /**
   * Target display width in logical pixels.
   * Height is scaled proportionally from frameHeight/frameWidth.
   */
  size: number;
  style?: ViewStyle;
}

// Nearest-neighbour: essential for pixel art — prevents bilinear blurring
const PIXEL_SAMPLING = { filter: FilterMode.Nearest, mipmap: MipmapMode.None } as const;

export function PetSpriteSheet({ animation, size, style }: PetSpriteSheetProps) {
  const { sheet, frameWidth, frameHeight, fps, loop } = animation;

  // Load the Skia image. useImage caches by source, so multiple components
  // sharing the same sheet reference only load the PNG once.
  const image = useImage(sheet as any); // sheet is always a require() number

  // ---------------------------------------------------------------------------
  // Grid resolution — use declared values; fall back to image-based detection
  // ---------------------------------------------------------------------------
  const resolvedCols = useMemo(() => {
    if (animation.cols > 0) return animation.cols;
    if (image && frameWidth > 0) return Math.max(1, Math.floor(image.width() / frameWidth));
    return 1;
  }, [animation.cols, image, frameWidth]);

  const resolvedRows = useMemo(() => {
    if (animation.rows > 0) return animation.rows;
    if (image && frameHeight > 0) return Math.max(1, Math.floor(image.height() / frameHeight));
    return 1;
  }, [animation.rows, image, frameHeight]);

  // ---------------------------------------------------------------------------
  // Frame list
  // ---------------------------------------------------------------------------
  const frames = useMemo<number[]>(() => {
    const total = resolvedCols * resolvedRows;
    return animation.frames === 'all'
      ? Array.from({ length: total }, (_, i) => i)
      : animation.frames;
  }, [animation.frames, resolvedCols, resolvedRows]);

  // ---------------------------------------------------------------------------
  // Frame cycling (JS-thread setInterval — adequate for 8–12 fps pixel art)
  // ---------------------------------------------------------------------------
  const [frameIndex, setFrameIndex] = useState(0);
  const doneRef = useRef(false);

  // Reset when the animation definition changes
  useEffect(() => {
    setFrameIndex(0);
    doneRef.current = false;
  }, [animation]);

  useEffect(() => {
    if (frames.length <= 1) return;
    const intervalMs = Math.max(16, Math.round(1000 / Math.max(1, fps)));

    const id = setInterval(() => {
      setFrameIndex((prev) => {
        if (doneRef.current) return prev;
        const next = prev + 1;
        if (next >= frames.length) {
          if (!loop) {
            doneRef.current = true;
            clearInterval(id);
            return prev; // hold last frame
          }
          return 0;
        }
        return next;
      });
    }, intervalMs);

    return () => clearInterval(id);
  }, [animation, frames.length, fps, loop]);

  // ---------------------------------------------------------------------------
  // Geometry
  // ---------------------------------------------------------------------------
  const scale = frameWidth > 0 ? size / frameWidth : 1;

  // Canvas / viewport size = one frame's display size
  const viewW = size;                                // frameWidth  × scale
  const viewH = Math.round(frameHeight * scale);     // frameHeight × scale

  const rawIdx    = frames[Math.min(frameIndex, frames.length - 1)] ?? 0;
  const col       = rawIdx % resolvedCols;
  const row       = Math.floor(rawIdx / resolvedCols);

  // Offset the entire sheet so the target frame aligns with canvas origin (0,0)
  const imgX = -col * viewW;
  const imgY = -row * viewH;

  // Full sheet in display pixels
  const sheetW = image ? image.width()  * scale : viewW;
  const sheetH = image ? image.height() * scale : viewH;

  return (
    <View style={[styles.root, style]}>
      <Canvas style={{ width: viewW, height: viewH }}>
        {image ? (
          <SkImage
            image={image}
            x={imgX}
            y={imgY}
            width={sheetW}
            height={sheetH}
            fit="fill"
            sampling={PIXEL_SAMPLING}
          />
        ) : null}
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center' },
});
