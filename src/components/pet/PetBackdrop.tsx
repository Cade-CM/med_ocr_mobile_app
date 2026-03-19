import React from 'react';
import { ImageBackground, StyleSheet, View } from 'react-native';

export type PetBackdropId =
  | 'home'
  | 'campfire'
  | 'outside'
  | 'portrait'
  | 'dungeon_full'
  | 'dungeon_floor'
  | 'dungeon_walls'
  | 'modern_overview'
  | 'modern_room_16'
  | 'modern_room_32'
  | 'modern_room_48';

export interface PetBackdropOption {
  id: PetBackdropId;
  label: string;
  group: 'Default' | 'Scenic' | 'Dungeon' | 'Modern';
  source: number | null;
  resizeMode?: 'cover' | 'contain';
  scale?: number;
}

export const BACKDROPS: PetBackdropOption[] = [
  { id: 'home', label: 'Room Only', group: 'Default', source: null },
  {
    id: 'campfire',
    label: 'Campfire',
    group: 'Scenic',
    source: require('../../../assets/Backgrounds/Campfire.jpeg'),
    resizeMode: 'cover',
    scale: 1.35,
  },
  {
    id: 'outside',
    label: 'Outside',
    group: 'Scenic',
    source: require('../../../assets/Backgrounds/Outside.jpg'),
    resizeMode: 'cover',
    scale: 1.18,
  },
  {
    id: 'portrait',
    label: 'Portrait',
    group: 'Scenic',
    source: require('../../../assets/unnamed (2).jpg'),
    resizeMode: 'cover',
    scale: 1.06,
  },
  {
    id: 'dungeon_full',
    label: 'Dungeon Full',
    group: 'Dungeon',
    source: require('../../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7.png'),
    resizeMode: 'cover',
    scale: 1.05,
  },
  {
    id: 'dungeon_floor',
    label: 'Dungeon Floor',
    group: 'Dungeon',
    source: require('../../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/atlas_floor-16x16.png'),
    resizeMode: 'cover',
    scale: 1.22,
  },
  {
    id: 'dungeon_walls',
    label: 'Dungeon Walls',
    group: 'Dungeon',
    source: require('../../../assets/0x72_DungeonTilesetII_v1.7/0x72_DungeonTilesetII_v1.7/atlas_walls_high-16x32.png'),
    resizeMode: 'cover',
    scale: 1.15,
  },
  {
    id: 'modern_overview',
    label: 'Modern Overview',
    group: 'Modern',
    source: require('../../../assets/Modern tiles_Free/free_overview.png'),
    resizeMode: 'cover',
    scale: 1.14,
  },
  {
    id: 'modern_room_16',
    label: 'Modern Room 16',
    group: 'Modern',
    source: require('../../../assets/Modern tiles_Free/Interiors_free/16x16/Room_Builder_free_16x16.png'),
    resizeMode: 'cover',
    scale: 1.2,
  },
  {
    id: 'modern_room_32',
    label: 'Modern Room 32',
    group: 'Modern',
    source: require('../../../assets/Modern tiles_Free/Interiors_free/32x32/Room_Builder_free_32x32.png'),
    resizeMode: 'cover',
    scale: 1.2,
  },
  {
    id: 'modern_room_48',
    label: 'Modern Room 48',
    group: 'Modern',
    source: require('../../../assets/Modern tiles_Free/Interiors_free/48x48/Room_Builder_free_48x48.png'),
    resizeMode: 'cover',
    scale: 1.2,
  },
];

export const BACKDROP_GROUPS = Array.from(new Set(BACKDROPS.map((b) => b.group)));

interface PetBackdropProps {
  id: PetBackdropId;
}

export function PetBackdrop({ id }: PetBackdropProps) {
  const selected = BACKDROPS.find((b) => b.id === id) ?? BACKDROPS[0];
  if (!selected.source || id === 'home') return null;

  return (
    <View style={[StyleSheet.absoluteFill, styles.host]}>
      <ImageBackground
        source={selected.source}
        style={StyleSheet.absoluteFill}
        resizeMode={selected.resizeMode ?? 'cover'}
        imageStyle={{ transform: [{ scale: selected.scale ?? 1.12 }] }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    backgroundColor: '#070a10',
  },
});
