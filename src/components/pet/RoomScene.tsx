import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Canvas,
  FilterMode,
  Group,
  MipmapMode,
  Picture,
  Skia,
  useImage,
  type SkImage,
  type SkPicture,
} from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import {
  TILESET_INTERIORS_16,
  TILESET_ROOM_BUILDER_16,
} from '../../constants/petSprites';
import type { Pet } from '../../types/pet';
import { PetSprite } from './PetSprite';

export const TILE = 16;
const DEFAULT_RENDER_SCALE = 3;
const CATALOG_PANEL_HEIGHT = 126;
const ROOM_LAYOUT_STORAGE_KEY = 'pet_room_layout_v1';
const PLAYER_TILE_SIZE = 1.0;
export const ROOM_COLS = 9;
export const ROOM_ROWS = 7;

type SheetName = 'room' | 'interiors';
type ObjectLayer = 'floor' | 'object' | 'wall' | 'ui';
type SpriteAnchor = 'bottom' | 'topleft';

export interface SpriteRef {
  sheet: SheetName;
  col: number;
  row: number;
  w?: number;
  h?: number;
}

export interface RoomTilemap {
  cols: number;
  rows: number;
  floor: Array<SpriteRef | null>;
  border: Array<SpriteRef | null>;
}

export interface PlacedObject {
  id: string;
  itemId?: string;
  sprite: SpriteRef;
  x: number;
  y: number;
  z: ObjectLayer;
  anchor?: SpriteAnchor;
  flipX?: boolean;
}

interface ObjectInteractionState {
  spriteOverride?: SpriteRef;
}

interface CatalogItem {
  id: string;
  label: string;
  sprite: SpriteRef;
  z: ObjectLayer;
  anchor: SpriteAnchor;
  flipX?: boolean;
}

interface PositionedSprite {
  sprite: SpriteRef;
  col: number;
  row: number;
}

const ROOM_SPRITES = {
  floorA: { sheet: 'room', col: 1, row: 4 } as SpriteRef, // floor_1
  floorB: { sheet: 'room', col: 2, row: 4 } as SpriteRef, // floor_2
  floorC: { sheet: 'room', col: 3, row: 4 } as SpriteRef, // floor_3
  wallTop: { sheet: 'room', col: 2, row: 0 } as SpriteRef, // wall_top_mid
  wallBottom: { sheet: 'room', col: 2, row: 1 } as SpriteRef, // wall_mid
  wallLeft: { sheet: 'room', col: 1, row: 1 } as SpriteRef, // wall_left
  wallRight: { sheet: 'room', col: 3, row: 1 } as SpriteRef, // wall_right
  cornerTL: { sheet: 'room', col: 1, row: 0 } as SpriteRef, // wall_top_left
  cornerTR: { sheet: 'room', col: 3, row: 0 } as SpriteRef, // wall_top_right
  cornerBL: { sheet: 'room', col: 0, row: 10 } as SpriteRef, // wall_outer_front_left
  cornerBR: { sheet: 'room', col: 1, row: 10 } as SpriteRef, // wall_outer_front_right
};

const CATALOG_ITEMS: CatalogItem[] = [
  {
    id: 'chest',
    label: 'Chest',
    sprite: { sheet: 'interiors', col: 19, row: 26, w: 1, h: 1 },
    z: 'object',
    anchor: 'topleft',
  },
  {
    id: 'potion',
    label: 'Potion',
    sprite: { sheet: 'interiors', col: 18, row: 22, w: 1, h: 1 },
    z: 'object',
    anchor: 'topleft',
  },
  {
    id: 'skull',
    label: 'Skull',
    sprite: { sheet: 'interiors', col: 18, row: 27, w: 1, h: 1 },
    z: 'object',
    anchor: 'topleft',
  },
  {
    id: 'door',
    label: 'Door',
    sprite: { sheet: 'interiors', col: 2, row: 15, w: 2, h: 2 },
    z: 'object',
    anchor: 'bottom',
  },
  {
    id: 'column',
    label: 'Column',
    sprite: { sheet: 'interiors', col: 5, row: 5, w: 1, h: 3 },
    z: 'object',
    anchor: 'bottom',
  },
];

const DEFAULT_OBJECTS: PlacedObject[] = [
  {
    id: 'obj-door-1',
    itemId: 'door',
    sprite: { sheet: 'interiors', col: 2, row: 15, w: 2, h: 2 },
    x: 1,
    y: 2,
    z: 'object',
    anchor: 'bottom',
  },
  {
    id: 'obj-column-1',
    itemId: 'column',
    sprite: { sheet: 'interiors', col: 5, row: 5, w: 1, h: 3 },
    x: 5,
    y: 3,
    z: 'object',
    anchor: 'bottom',
  },
  {
    id: 'obj-chest-1',
    itemId: 'chest',
    sprite: { sheet: 'interiors', col: 19, row: 26, w: 1, h: 1 },
    x: 7,
    y: 4,
    z: 'object',
    anchor: 'topleft',
  },
  {
    id: 'obj-potion-1',
    itemId: 'potion',
    sprite: { sheet: 'interiors', col: 18, row: 22, w: 1, h: 1 },
    x: 6,
    y: 4,
    z: 'object',
    anchor: 'topleft',
  },
  {
    id: 'obj-skull-1',
    itemId: 'skull',
    sprite: { sheet: 'interiors', col: 18, row: 27, w: 1, h: 1 },
    x: 2,
    y: 4,
    z: 'object',
    anchor: 'topleft',
  },
];

function spriteKey(sprite: SpriteRef, renderScale: number): string {
  return `${sprite.sheet}:${sprite.col}:${sprite.row}:${sprite.w ?? 1}:${sprite.h ?? 1}:${renderScale}`;
}

function objectWidthTiles(obj: PlacedObject): number {
  return obj.sprite.w ?? 1;
}

function objectHeightTiles(obj: PlacedObject): number {
  return obj.sprite.h ?? 1;
}

function objectTopLeftY(obj: PlacedObject): number {
  const h = objectHeightTiles(obj);
  if (obj.anchor === 'bottom') return obj.y - (h - 1);
  return obj.y;
}

function objectTopLeftX(obj: PlacedObject): number {
  return obj.x;
}

function feetYForSort(obj: PlacedObject): number {
  const h = objectHeightTiles(obj);
  return objectTopLeftY(obj) + h;
}

function createDefaultTilemap(cols = ROOM_COLS, rows = ROOM_ROWS): RoomTilemap {
  const floor: Array<SpriteRef | null> = Array.from({ length: cols * rows }, () => null);
  const border: Array<SpriteRef | null> = Array.from({ length: cols * rows }, () => null);

  const setTile = (
    layer: Array<SpriteRef | null>,
    x: number,
    y: number,
    sprite: SpriteRef | null,
  ) => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return;
    layer[y * cols + x] = sprite;
  };

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const variant = (x + y) % 3;
      setTile(
        floor,
        x,
        y,
        variant === 0 ? ROOM_SPRITES.floorA : variant === 1 ? ROOM_SPRITES.floorB : ROOM_SPRITES.floorC,
      );
    }
  }

  for (let x = 0; x < cols; x += 1) {
    setTile(border, x, 0, ROOM_SPRITES.wallTop);
    setTile(border, x, rows - 1, ROOM_SPRITES.wallBottom);
  }

  for (let y = 0; y < rows; y += 1) {
    setTile(border, 0, y, ROOM_SPRITES.wallLeft);
    setTile(border, cols - 1, y, ROOM_SPRITES.wallRight);
  }

  setTile(border, 0, 0, ROOM_SPRITES.cornerTL);
  setTile(border, cols - 1, 0, ROOM_SPRITES.cornerTR);
  setTile(border, 0, rows - 1, ROOM_SPRITES.cornerBL);
  setTile(border, cols - 1, rows - 1, ROOM_SPRITES.cornerBR);

  return { cols, rows, floor, border };
}

function indexedLayer(layer: Array<SpriteRef | null>, cols: number): PositionedSprite[] {
  const result: PositionedSprite[] = [];
  for (let i = 0; i < layer.length; i += 1) {
    const sprite = layer[i];
    if (!sprite) continue;
    result.push({ sprite, col: i % cols, row: Math.floor(i / cols) });
  }
  return result;
}

function makeSpritePicture(
  image: SkImage,
  sprite: SpriteRef,
  renderScale: number,
): SkPicture {
  const wTiles = sprite.w ?? 1;
  const hTiles = sprite.h ?? 1;
  const srcRect = Skia.XYWHRect(
    sprite.col * TILE,
    sprite.row * TILE,
    wTiles * TILE,
    hTiles * TILE,
  );
  const dstRect = Skia.XYWHRect(0, 0, wTiles * TILE * renderScale, hTiles * TILE * renderScale);

  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(dstRect);
  canvas.drawImageRectOptions(
    image,
    srcRect,
    dstRect,
    FilterMode.Nearest,
    MipmapMode.None,
    null,
  );

  return recorder.finishRecordingAsPicture();
}

function clampObjectPlacement(
  x: number,
  y: number,
  obj: PlacedObject,
  cols: number,
  rows: number,
): { x: number; y: number } {
  const w = objectWidthTiles(obj);
  const h = objectHeightTiles(obj);

  const clampedX = Math.max(0, Math.min(cols - w, x));

  if (obj.anchor === 'bottom') {
    const minY = h - 1;
    const maxY = rows - 1;
    return {
      x: clampedX,
      y: Math.max(minY, Math.min(maxY, y)),
    };
  }

  return {
    x: clampedX,
    y: Math.max(0, Math.min(rows - h, y)),
  };
}

function placementYFromTap(tileY: number, obj: PlacedObject): number {
  if (obj.anchor === 'bottom') return tileY;
  return tileY;
}

function screenToWorld(
  screenX: number,
  screenY: number,
  tx: number,
  ty: number,
  scale: number,
): { x: number; y: number } {
  return {
    x: (screenX - tx) / scale,
    y: (screenY - ty) / scale,
  };
}

interface RoomSceneProps {
  style?: ViewStyle;
  isEditing?: boolean;
  saveVersion?: number;
  onSaveComplete?: () => void;
  pet?: Pet | null;
}

export const ROOM_WIDTH = ROOM_COLS * TILE * DEFAULT_RENDER_SCALE;
export const ROOM_HEIGHT = ROOM_ROWS * TILE * DEFAULT_RENDER_SCALE;

export function RoomScene({
  style,
  isEditing = false,
  saveVersion = 0,
  onSaveComplete,
  pet = null,
}: RoomSceneProps) {
  const roomImage = useImage(TILESET_ROOM_BUILDER_16 as number);
  const interiorsImage = useImage(TILESET_INTERIORS_16 as number);

  const [tilemap] = useState<RoomTilemap>(() => createDefaultTilemap());
  const [objects, setObjects] = useState<PlacedObject[]>(DEFAULT_OBJECTS);
  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedCatalogItemId, setSelectedCatalogItemId] = useState<string>(CATALOG_ITEMS[0].id);
  const [playerIsMoving, setPlayerIsMoving] = useState(false);
  const [playerFacing, setPlayerFacing] = useState<'left' | 'right'>('right');
  const [interactionStates, setInteractionStates] = useState<Record<string, ObjectInteractionState>>({});
  const playerTileRef = useRef({ x: Math.floor(ROOM_COLS / 2), y: ROOM_ROWS - 3 });
  const [playerDepthY, setPlayerDepthY] = useState(playerTileRef.current.y);
  const playerIsMovingRef = useRef(false);

  const initializedCamera = useRef(false);
  const cameraStateRef = useRef({ tx: 0, ty: 0, scale: 1 });

  const renderScale = DEFAULT_RENDER_SCALE;
  const tilePx = TILE * renderScale;
  const playerSpritePx = Math.round(tilePx * PLAYER_TILE_SIZE);

  const selectedCatalogItem = useMemo(
    () => CATALOG_ITEMS.find((item) => item.id === selectedCatalogItemId) ?? CATALOG_ITEMS[0],
    [selectedCatalogItemId],
  );

  const floorSprites = useMemo(
    () => indexedLayer(tilemap.floor, tilemap.cols),
    [tilemap.cols, tilemap.floor],
  );

  const borderSprites = useMemo(
    () => indexedLayer(tilemap.border, tilemap.cols),
    [tilemap.border, tilemap.cols],
  );

  const sortedObjects = useMemo(() => {
    const zRank: Record<ObjectLayer, number> = {
      floor: 0,
      object: 1,
      wall: 2,
      ui: 3,
    };

    return [...objects].sort((a, b) => {
      const zDiff = zRank[a.z] - zRank[b.z];
      if (zDiff !== 0) return zDiff;

      const feetA = feetYForSort(a);
      const feetB = feetYForSort(b);
      if (feetA !== feetB) return feetA - feetB;

      return a.id.localeCompare(b.id);
    });
  }, [objects]);

  const frontOccluders = useMemo(() => (
    sortedObjects.filter((obj) => (
      (obj.anchor === 'bottom') &&
      objectHeightTiles(obj) > 1 &&
      // Only occlude when pet is behind the object's base row.
      playerDepthY < obj.y
    ))
  ), [playerDepthY, sortedObjects]);

  const selectedObject = useMemo(
    () => objects.find((obj) => obj.id === selectedObjectId) ?? null,
    [objects, selectedObjectId],
  );
  const selectedObjectRef = useRef<PlacedObject | null>(null);

  const pictureCache = useMemo(() => new Map<string, SkPicture>(), [roomImage, interiorsImage, renderScale]);

  const getSpritePicture = useCallback((sprite: SpriteRef): SkPicture | null => {
    const key = spriteKey(sprite, renderScale);
    const cached = pictureCache.get(key);
    if (cached) return cached;

    const image = sprite.sheet === 'room' ? roomImage : interiorsImage;
    if (!image) return null;

    const picture = makeSpritePicture(image, sprite, renderScale);
    pictureCache.set(key, picture);
    return picture;
  }, [interiorsImage, pictureCache, renderScale, roomImage]);

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const cameraScale = useSharedValue(1);
  const playerRenderX = useSharedValue(playerTileRef.current.x * tilePx);
  const playerRenderY = useSharedValue((playerTileRef.current.y + 1) * tilePx - playerSpritePx);
  const playerFacingScale = useSharedValue(1);

  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);
  const dragMode = useSharedValue(0);

  const selectedSharedX = useSharedValue(0);
  const selectedSharedY = useSharedValue(0);
  const selectedSharedW = useSharedValue(1);
  const selectedSharedH = useSharedValue(1);
  const selectedSharedBottom = useSharedValue(0);
  const selectedExists = useSharedValue(0);

  const dragDx = useSharedValue(0);
  const dragDy = useSharedValue(0);
  const handleDragStartRef = useRef<{ x: number; y: number; obj: PlacedObject } | null>(null);
  const [layoutHydrated, setLayoutHydrated] = useState(false);

  const setCameraSnapshot = useCallback((tx: number, ty: number, scale: number) => {
    cameraStateRef.current = { tx, ty, scale };
  }, []);
  const objectAnimationTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const autoTargetIdRef = useRef<string | null>(null);
  const roamTargetRef = useRef<{ x: number; y: number } | null>(null);
  const idleUntilRef = useRef(0);
  const lookStepsRef = useRef(0);
  const lookNextAtRef = useRef(0);
  const movementModeRef = useRef<'casual' | 'mild' | 'sprint'>('casual');
  const waitModeRef = useRef<'short' | 'medium' | 'long'>('medium');
  const nextMoveAtRef = useRef(0);

  useEffect(() => {
    selectedObjectRef.current = selectedObject;
  }, [selectedObject]);

  useEffect(() => {
    return () => {
      Object.values(objectAnimationTimersRef.current).forEach((timer) => clearTimeout(timer));
      objectAnimationTimersRef.current = {};
    };
  }, []);

  const triggerObjectInteraction = useCallback((obj: PlacedObject) => {
    if (obj.itemId === 'chest') {
      const openSprite: SpriteRef = { ...obj.sprite, col: obj.sprite.col + 1 };
      setInteractionStates((prev) => ({
        ...prev,
        [obj.id]: { spriteOverride: openSprite },
      }));

      const existing = objectAnimationTimersRef.current[obj.id];
      if (existing) clearTimeout(existing);
      objectAnimationTimersRef.current[obj.id] = setTimeout(() => {
        setInteractionStates((prev) => {
          if (!prev[obj.id]) return prev;
          const next = { ...prev };
          delete next[obj.id];
          return next;
        });
        delete objectAnimationTimersRef.current[obj.id];
      }, 900);
    }
  }, []);

  useEffect(() => {
    if (isEditing || !pet) {
      autoTargetIdRef.current = null;
      roamTargetRef.current = null;
      idleUntilRef.current = 0;
      nextMoveAtRef.current = 0;
      lookStepsRef.current = 0;
      lookNextAtRef.current = 0;
      if (playerIsMovingRef.current) {
        playerIsMovingRef.current = false;
        setPlayerIsMoving(false);
      }
      return;
    }

    const interactionAnchor = (obj: PlacedObject) => ({
      x: obj.x + Math.floor((objectWidthTiles(obj) - 1) / 2),
      y: obj.y,
    });
    const setMoving = (next: boolean) => {
      if (playerIsMovingRef.current === next) return;
      playerIsMovingRef.current = next;
      setPlayerIsMoving(next);
    };
    const isWalkableTile = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= tilemap.cols || y >= tilemap.rows) return false;

      // Border tiles are wall tiles in this room and are not walkable.
      if (x === 0 || y === 0 || x === tilemap.cols - 1 || y >= tilemap.rows - 2) return false;

      for (const obj of objects) {
        if (!(obj.z === 'object' || obj.z === 'wall')) continue;

        const w = objectWidthTiles(obj);
        if (obj.anchor === 'bottom') {
          // For tall bottom-anchored sprites (pillar/door), only the base row blocks movement.
          if (y === obj.y && x >= obj.x && x < obj.x + w) return false;
          continue;
        }

        const h = objectHeightTiles(obj);
        const topY = objectTopLeftY(obj);
        if (x >= obj.x && x < obj.x + w && y >= topY && y < topY + h) return false;
      }

      return true;
    };

    const chooseBehaviorTarget = () => {
      const roll = Math.random();
      movementModeRef.current = roll < 0.65 ? 'casual' : roll < 0.95 ? 'mild' : 'sprint';

      const chestPool = objects.filter((obj) => (obj.z === 'object' || obj.z === 'wall') && obj.itemId === 'chest');
      if (chestPool.length > 0 && Math.random() < 0.35) {
        const target = chestPool[Math.floor(Math.random() * chestPool.length)];
        autoTargetIdRef.current = target.id;
        roamTargetRef.current = null;
        return;
      }

      autoTargetIdRef.current = null;
      for (let i = 0; i < 32; i += 1) {
        const tx = Math.floor(Math.random() * tilemap.cols);
        const ty = Math.floor(Math.random() * tilemap.rows);
        if (isWalkableTile(tx, ty)) {
          roamTargetRef.current = { x: tx, y: ty };
          return;
        }
      }

      roamTargetRef.current = { ...playerTileRef.current };
    };

    const isBehindTallBottomObject = (x: number, y: number): boolean => {
      for (const obj of objects) {
        if (obj.anchor !== 'bottom') continue;
        if (objectHeightTiles(obj) <= 1) continue;
        const w = objectWidthTiles(obj);
        const inX = x >= obj.x && x < obj.x + w;
        if (!inX) continue;
        if (y < obj.y) return true;
      }
      return false;
    };

    const chooseWaitMode = () => {
      const roll = Math.random();
      waitModeRef.current = roll < 0.25 ? 'short' : roll < 0.75 ? 'medium' : 'long';
    };

    const resolveWaitMs = () => {
      const mode = waitModeRef.current;
      if (mode === 'short') return 500 + Math.floor(Math.random() * 700);
      if (mode === 'long') return 3000 + Math.floor(Math.random() * 2600);
      return 1400 + Math.floor(Math.random() * 1400);
    };

    const tick = setInterval(() => {
      const now = Date.now();
      const current = playerTileRef.current;

      if (now < idleUntilRef.current) {
        setMoving(false);
        if (lookStepsRef.current > 0 && now >= lookNextAtRef.current) {
          setPlayerFacing((prev) => (prev === 'left' ? 'right' : 'left'));
          lookStepsRef.current -= 1;
          lookNextAtRef.current = now + 280 + Math.floor(Math.random() * 220);
        }
        return;
      }

      if (now < nextMoveAtRef.current) {
        setMoving(true);
        return;
      }

      if (!autoTargetIdRef.current && !roamTargetRef.current) {
        chooseBehaviorTarget();
      }

      const targetObj = autoTargetIdRef.current
        ? objects.find((obj) => obj.id === autoTargetIdRef.current) ?? null
        : null;
      const targetTile = targetObj
        ? interactionAnchor(targetObj)
        : roamTargetRef.current;
      if (!targetTile) {
        setMoving(false);
        chooseBehaviorTarget();
        return;
      }

      const dx = targetTile.x - current.x;
      const dy = targetTile.y - current.y;
      const near = targetObj ? (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) : (dx === 0 && dy === 0);

      if (near) {
        if (isBehindTallBottomObject(current.x, current.y)) {
          autoTargetIdRef.current = null;
          roamTargetRef.current = null;
          setMoving(false);
          return;
        }

        if (targetObj) {
          triggerObjectInteraction(targetObj);
        }
        autoTargetIdRef.current = null;
        roamTargetRef.current = null;
        setMoving(false);
        chooseWaitMode();
        idleUntilRef.current = now + resolveWaitMs();
        if (Math.random() < 0.7) {
          lookStepsRef.current = 1 + Math.floor(Math.random() * 3);
          lookNextAtRef.current = now + 220 + Math.floor(Math.random() * 220);
        } else {
          lookStepsRef.current = 0;
        }
        return;
      }

      const stepX = dx === 0 ? 0 : dx > 0 ? 1 : -1;
      const stepY = dy === 0 ? 0 : dy > 0 ? 1 : -1;
      const moveOnX = Math.abs(dx) >= Math.abs(dy);
      const diagonal = { x: current.x + stepX, y: current.y + stepY };
      const primary = moveOnX ? { x: current.x + stepX, y: current.y } : { x: current.x, y: current.y + stepY };
      const secondary = moveOnX ? { x: current.x, y: current.y + stepY } : { x: current.x + stepX, y: current.y };
      const candidateSteps = (stepX !== 0 && stepY !== 0)
        ? [diagonal, primary, secondary]
        : [primary, secondary];
      const next = candidateSteps.find((candidate) => isWalkableTile(candidate.x, candidate.y)) ?? null;

      if (next && (next.x !== current.x || next.y !== current.y)) {
        const nextX = next.x;
        const nextY = next.y;
        if (nextX !== current.x) {
          setPlayerFacing(nextX < current.x ? 'left' : 'right');
        }
        const mode = movementModeRef.current;
        const duration = mode === 'casual' ? 640 : mode === 'mild' ? 420 : 260;
        playerTileRef.current = { x: nextX, y: nextY };
        if (nextY !== current.y) {
          setPlayerDepthY(nextY);
        }
        nextMoveAtRef.current = now + duration + 60;
        playerRenderX.value = withTiming(nextX * tilePx, {
          duration,
          easing: Easing.out(Easing.quad),
        });
        playerRenderY.value = withTiming((nextY + 1) * tilePx - playerSpritePx, {
          duration,
          easing: Easing.out(Easing.quad),
        });
        setMoving(true);
        return;
      }

      autoTargetIdRef.current = null;
      roamTargetRef.current = null;
      setMoving(false);
    }, 120);

    return () => {
      clearInterval(tick);
    };
  }, [isEditing, objects, pet, playerRenderX, playerRenderY, playerSpritePx, tilePx, tilemap.cols, tilemap.rows, triggerObjectInteraction]);

  useEffect(() => {
    let mounted = true;
    const loadLayout = async () => {
      try {
        const raw = await AsyncStorage.getItem(ROOM_LAYOUT_STORAGE_KEY);
        if (!mounted) return;
        if (!raw) {
          setLayoutHydrated(true);
          return;
        }

        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setObjects(parsed as PlacedObject[]);
        }
      } catch {
        // Ignore corrupted storage and keep defaults.
      } finally {
        if (mounted) setLayoutHydrated(true);
      }
    };

    loadLayout();
    return () => {
      mounted = false;
    };
  }, []);

  const lastSavedVersionRef = useRef(saveVersion);

  useEffect(() => {
    if (!layoutHydrated) return;
    if (saveVersion === lastSavedVersionRef.current) return;
    lastSavedVersionRef.current = saveVersion;

    AsyncStorage.setItem(ROOM_LAYOUT_STORAGE_KEY, JSON.stringify(objects))
      .then(() => {
        onSaveComplete?.();
      })
      .catch(() => {
        // Best effort persistence.
      });
  }, [layoutHydrated, objects, onSaveComplete, saveVersion]);

  useEffect(() => {
    if (!isEditing) {
      setSelectedObjectId(null);
    }
  }, [isEditing]);

  useEffect(() => {
    if (!selectedObject) {
      selectedExists.value = 0;
      return;
    }

    selectedExists.value = 1;
    selectedSharedX.value = selectedObject.x;
    selectedSharedY.value = selectedObject.y;
    selectedSharedW.value = objectWidthTiles(selectedObject);
    selectedSharedH.value = objectHeightTiles(selectedObject);
    selectedSharedBottom.value = selectedObject.anchor === 'bottom' ? 1 : 0;
  }, [selectedExists, selectedObject, selectedSharedBottom, selectedSharedH, selectedSharedW, selectedSharedX, selectedSharedY]);

  const commitDraggedSelectedObject = useCallback((nextX: number, nextY: number) => {
    if (!selectedObjectId) return;

    setObjects((prev) => prev.map((obj) => {
      if (obj.id !== selectedObjectId) return obj;
      const snapped = clampObjectPlacement(nextX, nextY, obj, tilemap.cols, tilemap.rows);
      return { ...obj, x: snapped.x, y: snapped.y };
    }));
  }, [selectedObjectId, tilemap.cols, tilemap.rows]);

  const handleTap = useCallback((screenX: number, screenY: number) => {
    if (!isEditing) return;

    const { tx, ty, scale } = cameraStateRef.current;
    const world = screenToWorld(screenX, screenY, tx, ty, scale);

    const hit = [...sortedObjects].reverse().find((obj) => {
      const left = objectTopLeftX(obj) * tilePx;
      const top = objectTopLeftY(obj) * tilePx;
      const width = objectWidthTiles(obj) * tilePx;
      const height = objectHeightTiles(obj) * tilePx;
      return world.x >= left && world.x < left + width && world.y >= top && world.y < top + height;
    });

    const tileX = Math.floor(world.x / tilePx);
    const tileY = Math.floor(world.y / tilePx);
    if (tileX < 0 || tileY < 0 || tileX >= tilemap.cols || tileY >= tilemap.rows) {
      setSelectedObjectId(null);
      return;
    }

    if (hit) {
      setSelectedObjectId(hit.id);
      return;
    }

    const newId = `obj-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const baseObject: PlacedObject = {
      id: newId,
      itemId: selectedCatalogItem.id,
      sprite: selectedCatalogItem.sprite,
      x: tileX,
      y: placementYFromTap(tileY, {
        id: newId,
        sprite: selectedCatalogItem.sprite,
        x: tileX,
        y: tileY,
        z: selectedCatalogItem.z,
        anchor: selectedCatalogItem.anchor,
        flipX: selectedCatalogItem.flipX,
      }),
      z: selectedCatalogItem.z,
      anchor: selectedCatalogItem.anchor,
      flipX: selectedCatalogItem.flipX,
    };

    const snapped = clampObjectPlacement(baseObject.x, baseObject.y, baseObject, tilemap.cols, tilemap.rows);
    const placedObject = { ...baseObject, x: snapped.x, y: snapped.y };

    setObjects((prev) => [...prev, placedObject]);
    setSelectedObjectId(placedObject.id);
  }, [isEditing, selectedCatalogItem, sortedObjects, tilePx, tilemap.cols, tilemap.rows]);

  const panGesture = useMemo(() => (
    Gesture.Pan()
      .onBegin((event) => {
        panStartX.value = translateX.value;
        panStartY.value = translateY.value;

        if (selectedExists.value !== 1) {
          dragMode.value = 0;
          return;
        }

        const worldX = (event.x - translateX.value) / cameraScale.value;
        const worldY = (event.y - translateY.value) / cameraScale.value;

        const topLeftY = selectedSharedBottom.value === 1
          ? selectedSharedY.value - (selectedSharedH.value - 1)
          : selectedSharedY.value;

        const left = selectedSharedX.value * tilePx;
        const top = topLeftY * tilePx;
        const width = selectedSharedW.value * tilePx;
        const height = selectedSharedH.value * tilePx;

        const hit = worldX >= left && worldX < left + width && worldY >= top && worldY < top + height;
        if (hit) {
          dragMode.value = 1;
          dragDx.value = 0;
          dragDy.value = 0;
          return;
        }

        dragMode.value = 0;
      })
      .onUpdate((event) => {
        if (dragMode.value === 1) {
          dragDx.value = event.translationX / (cameraScale.value * tilePx);
          dragDy.value = event.translationY / (cameraScale.value * tilePx);
        }
      })
      .onEnd(() => {
        if (dragMode.value !== 1 || selectedExists.value !== 1) {
          dragMode.value = 0;
          return;
        }

        const snappedX = Math.round(selectedSharedX.value + dragDx.value);
        const snappedY = Math.round(selectedSharedY.value + dragDy.value);

        dragDx.value = 0;
        dragDy.value = 0;
        dragMode.value = 0;

        runOnJS(commitDraggedSelectedObject)(snappedX, snappedY);
      })
  ), [cameraScale, commitDraggedSelectedObject, dragDx, dragDy, dragMode, panStartX, panStartY, selectedExists, selectedSharedBottom, selectedSharedH, selectedSharedW, selectedSharedX, selectedSharedY, tilePx, translateX, translateY]);

  const tapGesture = useMemo(() => (
    Gesture.Tap()
      .runOnJS(true)
      .maxDuration(220)
      .onEnd((event, success) => {
        if (!success) return;
        handleTap(event.x, event.y);
      })
  ), [handleTap]);

  const deleteSelectedObject = useCallback(() => {
    if (!selectedObjectId) return;
    setObjects((prev) => prev.filter((obj) => obj.id !== selectedObjectId));
    setSelectedObjectId(null);
  }, [selectedObjectId]);

  const movePanResponder = useMemo(
    () => PanResponder.create({
      onStartShouldSetPanResponder: () => isEditing,
      onMoveShouldSetPanResponder: () => isEditing,
      onPanResponderGrant: () => {
        if (!isEditing) return;
        const active = selectedObjectRef.current;
        if (!active) return;
        handleDragStartRef.current = { x: active.x, y: active.y, obj: active };
      },
      onPanResponderMove: (_, gestureState) => {
        if (!isEditing) return;
        const start = handleDragStartRef.current;
        const active = selectedObjectRef.current;
        if (!start || !active) return;

        const dxTiles = Math.round(gestureState.dx / tilePx);
        const dyTiles = Math.round(gestureState.dy / tilePx);
        const nextX = start.x + dxTiles;
        const nextY = start.y + dyTiles;
        const snapped = clampObjectPlacement(nextX, nextY, active, tilemap.cols, tilemap.rows);

        setObjects((prev) => prev.map((obj) => (
          obj.id === active.id ? { ...obj, x: snapped.x, y: snapped.y } : obj
        )));
      },
      onPanResponderRelease: () => {
        handleDragStartRef.current = null;
      },
      onPanResponderTerminate: () => {
        handleDragStartRef.current = null;
      },
    }),
    [isEditing, tilePx, tilemap.cols, tilemap.rows],
  );

  const selectedActionsPosition = useMemo(() => {
    if (!isEditing || !selectedObject) return null;
    const objectLeft = objectTopLeftX(selectedObject) * tilePx;
    const objectTop = objectTopLeftY(selectedObject) * tilePx;
    const objectWidth = objectWidthTiles(selectedObject) * tilePx;

    const top = Math.max(6, Math.min(ROOM_HEIGHT - 30, objectTop));
    const deleteLeft = Math.max(6, objectLeft - 32);
    const moveLeft = Math.max(6, Math.min(ROOM_WIDTH - 32, objectLeft + objectWidth + 6));

    return { top, deleteLeft, moveLeft };
  }, [isEditing, selectedObject, tilePx]);
  useEffect(() => {
    playerRenderX.value = withTiming(playerTileRef.current.x * tilePx, {
      duration: 120,
      easing: Easing.linear,
    });
    playerRenderY.value = withTiming((playerTileRef.current.y + 1) * tilePx - playerSpritePx, {
      duration: 120,
      easing: Easing.linear,
    });
  }, [playerRenderX, playerRenderY, playerSpritePx, tilePx]);

  useEffect(() => {
    playerFacingScale.value = withTiming(playerFacing === 'left' ? -1 : 1, {
      duration: 90,
      easing: Easing.out(Easing.quad),
    });
  }, [playerFacing, playerFacingScale]);

  const onLayout = useCallback((event: any) => {
    if (initializedCamera.current) return;
    translateX.value = 0;
    translateY.value = 0;
    setCameraSnapshot(0, 0, 1);
    initializedCamera.current = true;
  }, [setCameraSnapshot, translateX, translateY]);

  const cameraAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: cameraScale.value },
    ],
  }));

  const playerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: playerRenderX.value },
      { translateY: playerRenderY.value },
      { scaleX: playerFacingScale.value },
    ],
  }));

  return (
    <View
      style={[
        styles.container,
        { height: ROOM_HEIGHT + (isEditing ? CATALOG_PANEL_HEIGHT : 0) },
        style,
      ]}
      onLayout={onLayout}
    >
      <View style={styles.sceneArea}>
        <GestureDetector gesture={tapGesture}>
          <Animated.View style={[StyleSheet.absoluteFill, cameraAnimatedStyle]}>
            <Canvas style={StyleSheet.absoluteFill}>
              {floorSprites.map((tile) => {
                const picture = getSpritePicture(tile.sprite);
                if (!picture) return null;

                return (
                  <Group
                    key={`floor-${tile.col}-${tile.row}`}
                    transform={[
                      { translateX: tile.col * tilePx },
                      { translateY: tile.row * tilePx },
                    ]}
                  >
                    <Picture picture={picture} />
                  </Group>
                );
              })}

              {borderSprites.map((tile) => {
                const picture = getSpritePicture(tile.sprite);
                if (!picture) return null;

                return (
                  <Group
                    key={`border-${tile.col}-${tile.row}`}
                    transform={[
                      { translateX: tile.col * tilePx },
                      { translateY: tile.row * tilePx },
                    ]}
                  >
                    <Picture picture={picture} />
                  </Group>
                );
              })}

              {sortedObjects.map((obj) => {
                const interactionState = interactionStates[obj.id];
                const activeSprite = interactionState?.spriteOverride ?? obj.sprite;
                const picture = getSpritePicture(activeSprite);
                if (!picture) return null;

                const widthPx = objectWidthTiles(obj) * tilePx;
                const left = objectTopLeftX(obj) * tilePx;
                const top = objectTopLeftY(obj) * tilePx;
                const transform: any[] = [
                  { translateX: left },
                  { translateY: top },
                ];

                if (obj.flipX) {
                  transform.push({ translateX: widthPx });
                  transform.push({ scaleX: -1 });
                }

                return (
                  <Group key={obj.id} transform={transform}>
                    <Picture picture={picture} />
                  </Group>
                );
              })}
            </Canvas>
          </Animated.View>
        </GestureDetector>

        {selectedActionsPosition ? (
          <>
            <View
              style={[
                styles.objectActionSingle,
                { left: selectedActionsPosition.deleteLeft, top: selectedActionsPosition.top },
              ]}
              pointerEvents="box-none"
            >
              <Pressable style={[styles.objectActionBtn, styles.objectActionDelete]} onPress={deleteSelectedObject}>
                <Text style={styles.objectActionDeleteText}>X</Text>
              </Pressable>
            </View>
            <View
              style={[
                styles.objectActionSingle,
                { left: selectedActionsPosition.moveLeft, top: selectedActionsPosition.top },
              ]}
              pointerEvents="box-none"
            >
              <View style={styles.objectActionBtn} {...movePanResponder.panHandlers}>
                <Text style={styles.objectActionMoveText}>◎</Text>
              </View>
            </View>
          </>
        ) : null}

        {pet ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.playerAvatar,
              playerAnimatedStyle,
              {
                width: playerSpritePx,
                height: playerSpritePx,
              },
            ]}
          >
            <PetSprite
              pet={pet}
              size={playerSpritePx}
              framed={false}
              showName={false}
              showOwner={false}
              isMoving={playerIsMoving}
              animationOverride={playerIsMoving ? 'WALK' : 'IDLE'}
            />
          </Animated.View>
        ) : null}

        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, cameraAnimatedStyle]}>
          <Canvas style={StyleSheet.absoluteFill}>
            {frontOccluders.map((obj) => {
              // When the pet is behind a tall object, draw the full object in front
              // so the sprite cannot bleed through the lower pixels.
              const picture = getSpritePicture(obj.sprite);
              if (!picture) return null;

              const widthPx = objectWidthTiles(obj) * tilePx;
              const left = objectTopLeftX(obj) * tilePx;
              const top = objectTopLeftY(obj) * tilePx;
              const transform: any[] = [
                { translateX: left },
                { translateY: top },
              ];

              if (obj.flipX) {
                transform.push({ translateX: widthPx });
                transform.push({ scaleX: -1 });
              }

              return (
                <Group key={`occ-${obj.id}`} transform={transform}>
                  <Picture picture={picture} />
                </Group>
              );
            })}
          </Canvas>
        </Animated.View>
      </View>

      {isEditing ? (
        <View style={styles.catalogShell} pointerEvents="auto">
          <View style={styles.catalogCard}>
            <Text style={styles.catalogTitle}>Catalog</Text>
            <View style={styles.catalogGrid}>
              {CATALOG_ITEMS.map((item) => {
                const picture = getSpritePicture(item.sprite);
                const selected = item.id === selectedCatalogItemId;
                const sw = (item.sprite.w ?? 1) * tilePx;
                const sh = (item.sprite.h ?? 1) * tilePx;
                const fit = Math.min(0.75, 50 / Math.max(sw, sh));
                const tx = (56 - sw * fit) / 2;
                const ty = (56 - sh * fit) / 2;

                return (
                  <Pressable
                    key={item.id}
                    style={[styles.catalogItem, selected && styles.catalogItemSelected]}
                    onPress={() => setSelectedCatalogItemId(item.id)}
                  >
                    <Canvas style={styles.catalogThumb}>
                      {picture && (
                        <Group transform={[{ translateX: tx }, { translateY: ty }, { scale: fit }] as any}>
                          <Picture picture={picture} />
                        </Group>
                      )}
                    </Canvas>
                    <Text style={styles.catalogLabel}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.catalogHint}>Tap to place/select. Use X to delete. Drag ◎ to move selected object.</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: ROOM_WIDTH,
    overflow: 'hidden',
    backgroundColor: '#1b1e2a',
  },
  sceneArea: {
    height: ROOM_HEIGHT,
  },
  playerAvatar: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  objectActionSingle: {
    position: 'absolute',
  },
  objectActionBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(8,12,18,0.92)',
  },
  objectActionDelete: {
    borderColor: '#f87171',
  },
  objectActionDeleteText: {
    color: '#fca5a5',
    fontSize: 12,
    fontWeight: '800',
    lineHeight: 12,
  },
  objectActionMoveText: {
    color: '#93c5fd',
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 14,
  },
  catalogShell: {
    minHeight: CATALOG_PANEL_HEIGHT,
    paddingHorizontal: 8,
    paddingBottom: 8,
    paddingTop: 6,
  },
  catalogCard: {
    backgroundColor: 'rgba(10,12,18,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  catalogTitle: {
    color: '#dbe5ff',
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 6,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  catalogGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  catalogItem: {
    width: 62,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 8,
    padding: 3,
    backgroundColor: 'rgba(255,255,255,0.04)',
    alignItems: 'center',
  },
  catalogItemSelected: {
    borderColor: '#5eead4',
    backgroundColor: 'rgba(94,234,212,0.12)',
  },
  catalogThumb: {
    width: 56,
    height: 56,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  catalogLabel: {
    marginTop: 2,
    color: '#eef3ff',
    fontSize: 10,
    fontWeight: '700',
  },
  catalogHint: {
    marginTop: 6,
    color: '#b6c0dd',
    fontSize: 10,
    lineHeight: 13,
  },
});
