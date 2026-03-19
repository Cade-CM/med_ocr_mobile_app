/**
 * TileSprite (Skia)
 *
 * Renders a single tile from a tileset atlas using a Skia Canvas.
 * Replaces the old overflow:hidden / View-pan approach.
 *
 * Benefits over the old implementation:
 *   - Nearest-neighbour sampling → crisp pixel art at any display size
 *   - Native GPU clipping — no nested Views with overflow:hidden
 *   - useImage caches by source, so tiles sharing a sheet share one texture
 *
 * How it works:
 *   The full tileset image is drawn offset so the target tile lands at (0,0),
 *   and the Canvas (sized to displaySize × displaySize) clips everything else.
 *
 * Tile indices are 0-based, row-major (left→right, top→bottom).
 */

import React, { useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type ViewStyle,
} from 'react-native';
import {
  Canvas,
  FilterMode,
  Image as SkImage,
  MipmapMode,
  useImage,
} from '@shopify/react-native-skia';

const PIXEL_SAMPLING = { filter: FilterMode.Nearest, mipmap: MipmapMode.None } as const;

export interface TileSpriteProps {
  sheet: ImageSourcePropType;
  /** 0-based tile index (row-major) */
  tileIndex: number;
  /** Width/height of one tile in the source image (px) */
  tileSize: number;
  /** Rendered size (logical px). Tiles are upscaled to this square. */
  displaySize: number;
  /** Override for column count. 0 = auto-detect from image width. */
  cols?: number;
  style?: ViewStyle;
  /** Dev-mode: overlay the tile index for layout debugging */
  showIndex?: boolean;
}

export function TileSprite({
  sheet,
  tileIndex,
  tileSize,
  displaySize,
  cols: colsProp = 0,
  style,
  showIndex = false,
}: TileSpriteProps) {
  // Load the tileset as a shared Skia texture (cached by source reference)
  const image = useImage(sheet as any); // sheet is always a require() number

  // Resolve column count: prefer explicit prop, then image-width detection
  const resolvedCols = useMemo(() => {
    if (colsProp > 0) return colsProp;
    if (image && tileSize > 0) return Math.max(1, Math.floor(image.width() / tileSize));
    return 1;
  }, [colsProp, image, tileSize]);

  const scale      = tileSize > 0 ? displaySize / tileSize : 1;
  const col        = tileIndex % resolvedCols;
  const row        = Math.floor(tileIndex / resolvedCols);

  // Offset the full sheet so the target tile sits at canvas origin (0,0)
  const imgX = -col * displaySize;
  const imgY = -row * displaySize;

  // Full sheet in display pixels
  const sheetW = image ? image.width()  * scale : displaySize;
  const sheetH = image ? image.height() * scale : displaySize;

  return (
    <View style={[styles.cell, { width: displaySize, height: displaySize }, style]}>
      <Canvas style={{ width: displaySize, height: displaySize }}>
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
      {showIndex && (
        <View style={styles.indexBadge}>
          <Text style={styles.indexText}>{tileIndex}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cell:       { position: 'relative' },
  indexBadge: {
    position: 'absolute', bottom: 1, right: 1,
    backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 2, paddingHorizontal: 2,
  },
  indexText: { color: '#fff', fontSize: 7, fontWeight: '700' },
});
