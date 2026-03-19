/**
 * TileAtlasViewer
 *
 * Developer tool: renders every tile in a tileset with its index number
 * overlaid. Use this to identify the correct tile IDs for RoomScene.
 *
 * Usage in any screen (temporarily):
 *   import { TILESET_ROOM_BUILDER_16, TILE_SIZE_16 } from '../../constants/petSprites';
 *   import { TileAtlasViewer } from '../../components/pet/TileAtlasViewer';
 *
 *   <TileAtlasViewer
 *     sheet={TILESET_ROOM_BUILDER_16}
 *     tileSize={TILE_SIZE_16}
 *     displaySize={40}
 *     label="Room Builder"
 *   />
 *
 * Scroll through the grid, note the index numbers, then update the T and F
 * constants in RoomScene.tsx accordingly.
 */

import React from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';
import { TileSprite } from './TileSprite';

interface TileAtlasViewerProps {
  sheet: ImageSourcePropType;
  tileSize: number;
  /** How big to render each tile cell */
  displaySize?: number;
  /** Label shown in the header */
  label?: string;
}

export function TileAtlasViewer({
  sheet,
  tileSize,
  displaySize = 40,
  label = 'Tile Atlas',
}: TileAtlasViewerProps) {
  const src        = Image.resolveAssetSource(sheet);
  const pxW        = src?.width  ?? 0;
  const pxH        = src?.height ?? 0;
  const cols       = pxW > 0 ? Math.max(1, Math.floor(pxW / tileSize)) : 1;
  const rows       = pxH > 0 ? Math.max(1, Math.floor(pxH / tileSize)) : 1;
  const totalTiles = cols * rows;

  return (
    <View style={styles.container}>
      <Text style={styles.header}>
        {label} — {pxW}×{pxH}px — {cols} cols × {rows} rows — {totalTiles} tiles
      </Text>
      <ScrollView>
        <View style={[styles.grid, { width: cols * (displaySize + 2) + 8 }]}>
          {Array.from({ length: totalTiles }, (_, i) => (
            <TileSprite
              key={i}
              sheet={sheet}
              tileIndex={i}
              tileSize={tileSize}
              displaySize={displaySize}
              cols={cols}
              showIndex
              style={styles.cell}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a2e' },
  header: {
    color: '#e0e0e0',
    fontSize: 11,
    padding: 8,
    fontFamily: 'monospace',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 4,
  },
  cell: {
    margin: 1,
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.15)',
  },
});
