/**
 * TileDevScreen
 *
 * Developer tool: browse the active dungeon atlas and identify tile indices
 * for RoomScene.tsx mappings.
 *
 * Navigation: Settings → AsyncStorage Debug button area (or PetHomeScreen dev button)
 *
 * How to use:
 *  1. Open this screen in the app
 *  2. Scroll through the atlas and note index numbers
 *  3. Update sprite col/row values in src/components/pet/RoomScene.tsx
 */

import React from 'react';
import {
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  TILE_SIZE_16,
  TILESET_ROOM_BUILDER_16,
} from '../../constants/petSprites';
import { TileAtlasViewer } from '../../components/pet/TileAtlasViewer';

export default function TileDevScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.hint}>
        Tap a tile to see its index. Use col = index % 32, row = floor(index / 32).
      </Text>

      <TileAtlasViewer
        sheet={TILESET_ROOM_BUILDER_16}
        tileSize={TILE_SIZE_16}
        displaySize={48}
        label="0x72_DungeonTilesetII_v1.7  (32 cols × 32 rows)"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#1a1a2e' },
  hint: {
    color: '#aaa',
    fontSize: 10,
    fontFamily: 'monospace',
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#111',
  },
});
