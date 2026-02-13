/**
 * Notification Index - Fast lookup table for Expo notification IDs
 * 
 * ============================================================================
 * BEST PRACTICE: SINGLE SOURCE OF TRUTH
 * ============================================================================
 * 
 * This module implements the "AsyncStorage as index only" pattern:
 * 
 * - DATABASE (Medication object) = Source of truth for INTENT
 *   - reminderOffsetsMinutes, notificationsEnabled, reminderTimezone, reminderDays
 * 
 * - ASYNC STORAGE = Fast index mapping notification keys to Expo IDs
 *   - notifKey -> expoNotificationId
 *   - Used ONLY for cancellation, deduplication, and reconciliation
 * 
 * Key design decisions:
 * 1. Deterministic notification keys enable idempotent scheduling
 * 2. Batch operations (multiGet/multiSet) minimize I/O
 * 3. In-memory cache eliminates redundant reads
 * 4. Version-suffixed keys enable migration
 * ============================================================================
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentUserKey } from '@services/AuthService';
import { logger } from '@utils/logger';

// ============================================================================
// Constants
// ============================================================================

/** Current schema version - increment when changing key format */
const SCHEMA_VERSION = 'v1';

/** Storage keys with version suffix for migration support */
const STORAGE_KEYS = {
  /** Main index: notifKey -> expoNotificationId */
  NOTIFICATION_INDEX: `@notif_index:${SCHEMA_VERSION}`,
  /** Dose grouping: doseKey -> array of notifKeys (for fast dose cancellation) */
  DOSE_INDEX: `@notif_dose_index:${SCHEMA_VERSION}`,
  /** Last known timezone for change detection */
  LAST_TIMEZONE: `@notif_timezone:${SCHEMA_VERSION}`,
  /** Last schedule refresh timestamp */
  LAST_REFRESH: `@notif_refresh:${SCHEMA_VERSION}`,
  /** Schedule hash for reconciliation */
  SCHEDULE_HASH: `@notif_hash:${SCHEMA_VERSION}`,
} as const;

// ============================================================================
// Types
// ============================================================================

/**
 * Notification index entry
 * Minimal data needed for cancellation and deduplication
 */
export interface NotificationIndexEntry {
  /** Expo notification ID (from scheduleNotificationAsync) */
  expoId: string;
  /** Scheduled trigger timestamp (for cleanup of past notifications) */
  triggerTime: number;
  /** Whether this is a conditional notification (positive offset) */
  isConditional: boolean;
}

/**
 * Main notification index: deterministic key -> entry
 */
export type NotificationIndex = Record<string, NotificationIndexEntry>;

/**
 * Dose index: doseKey -> array of notification keys
 * Enables O(1) lookup of all notifications for a dose
 */
export type DoseIndex = Record<string, string[]>;

/**
 * Result of batch index operations
 */
export interface IndexOperationResult {
  success: boolean;
  addedCount: number;
  removedCount: number;
  errors: string[];
}

// ============================================================================
// Key Generation (Deterministic for Idempotency)
// ============================================================================

/**
 * Generate a deterministic notification key
 * Format: medId|YYYY-MM-DDTHH:mm|offset
 * 
 * This key uniquely identifies a scheduled notification and enables:
 * - Idempotent scheduling (same inputs = same key)
 * - Deduplication on re-schedule
 * - Fast lookup for cancellation
 */
export function generateNotificationKey(
  medicationId: string,
  doseTime: Date,
  offsetMinutes: number
): string {
  // Use minute-precision ISO to avoid millisecond drift issues
  const doseIso = doseTime.toISOString().slice(0, 16); // YYYY-MM-DDTHH:mm
  return `${medicationId}|${doseIso}|${offsetMinutes}`;
}

/**
 * Parse a notification key back into components
 */
export function parseNotificationKey(key: string): {
  medicationId: string;
  doseTime: Date;
  offsetMinutes: number;
} | null {
  const parts = key.split('|');
  if (parts.length !== 3) return null;
  
  const [medicationId, doseIso, offsetStr] = parts;
  const doseTime = new Date(doseIso);
  const offsetMinutes = parseInt(offsetStr, 10);
  
  if (isNaN(doseTime.getTime()) || isNaN(offsetMinutes)) return null;
  
  return { medicationId, doseTime, offsetMinutes };
}

/**
 * Generate a dose key (for grouping all notifications for one dose)
 * Format: medId|YYYY-MM-DDTHH:mm
 */
export function generateDoseKey(medicationId: string, doseTime: Date): string {
  const doseIso = doseTime.toISOString().slice(0, 16);
  return `${medicationId}|${doseIso}`;
}

/**
 * Get dose key from notification key
 */
export function getDoseKeyFromNotificationKey(notifKey: string): string | null {
  const parts = notifKey.split('|');
  if (parts.length < 2) return null;
  return `${parts[0]}|${parts[1]}`;
}

// ============================================================================
// In-Memory Cache
// ============================================================================

interface IndexCache {
  notificationIndex: NotificationIndex | null;
  doseIndex: DoseIndex | null;
  userId: string | null;
  isDirty: boolean;
}

let cache: IndexCache = {
  notificationIndex: null,
  doseIndex: null,
  userId: null,
  isDirty: false,
};

/**
 * Clear the in-memory cache
 * Call on logout or user switch
 */
export function clearIndexCache(): void {
  cache = {
    notificationIndex: null,
    doseIndex: null,
    userId: null,
    isDirty: false,
  };
  if (__DEV__) {
    logger.debug('[NotificationIndex] Cache cleared');
  }
}

/**
 * Invalidate cache if user changed
 */
async function ensureCacheValid(): Promise<void> {
  const currentUser = await getCurrentUserKey();
  if (currentUser !== cache.userId) {
    clearIndexCache();
    cache.userId = currentUser;
  }
}

// ============================================================================
// User-Scoped Key Helpers
// ============================================================================

async function getUserKey(baseKey: string): Promise<string> {
  const userKey = await getCurrentUserKey();
  return userKey ? `${baseKey}_${userKey}` : baseKey;
}

// ============================================================================
// Index Operations (Batched)
// ============================================================================

/**
 * Load the notification index (with caching)
 */
export async function loadNotificationIndex(): Promise<NotificationIndex> {
  await ensureCacheValid();
  
  if (cache.notificationIndex && !cache.isDirty) {
    return cache.notificationIndex;
  }
  
  try {
    const key = await getUserKey(STORAGE_KEYS.NOTIFICATION_INDEX);
    const data = await AsyncStorage.getItem(key);
    cache.notificationIndex = data ? JSON.parse(data) : {};
    cache.isDirty = false;

    if (__DEV__) {
      const count = Object.keys(cache.notificationIndex!).length;
      logger.debug(`[NotificationIndex] Loaded ${count} entries`);
    }

    return cache.notificationIndex!;
  } catch (error) {
    logger.error('[NotificationIndex] Error loading index:', error);
    cache.notificationIndex = {};
    return {};
  }
}

/**
 * Load the dose index (with caching)
 */
export async function loadDoseIndex(): Promise<DoseIndex> {
  await ensureCacheValid();
  
  if (cache.doseIndex && !cache.isDirty) {
    return cache.doseIndex;
  }
  
  try {
    const key = await getUserKey(STORAGE_KEYS.DOSE_INDEX);
    const data = await AsyncStorage.getItem(key);
    cache.doseIndex = data ? JSON.parse(data) : {};
    cache.isDirty = false;

    return cache.doseIndex!;
  } catch (error) {
    logger.error('[NotificationIndex] Error loading dose index:', error);
    cache.doseIndex = {};
    return {};
  }
}

/**
 * Save both indexes atomically using multiSet
 */
export async function saveIndexes(): Promise<void> {
  if (!cache.notificationIndex || !cache.doseIndex) {
    return;
  }
  
  try {
    const notifKey = await getUserKey(STORAGE_KEYS.NOTIFICATION_INDEX);
    const doseKey = await getUserKey(STORAGE_KEYS.DOSE_INDEX);
    
    await AsyncStorage.multiSet([
      [notifKey, JSON.stringify(cache.notificationIndex)],
      [doseKey, JSON.stringify(cache.doseIndex)],
    ]);
    
    cache.isDirty = false;

    if (__DEV__) {
      logger.debug('[NotificationIndex] Saved indexes');
    }
  } catch (error) {
    logger.error('[NotificationIndex] Error saving indexes:', error);
  }
}

/**
 * Check if a notification key already exists (idempotency check)
 */
export async function hasNotificationKey(notifKey: string): Promise<boolean> {
  const index = await loadNotificationIndex();
  return notifKey in index;
}

/**
 * Get Expo notification ID for a key
 */
export async function getExpoId(notifKey: string): Promise<string | null> {
  const index = await loadNotificationIndex();
  return index[notifKey]?.expoId || null;
}

/**
 * Add a notification to the index
 */
export async function addNotification(
  notifKey: string,
  expoId: string,
  triggerTime: Date,
  isConditional: boolean
): Promise<void> {
  const notifIndex = await loadNotificationIndex();
  const doseIndex = await loadDoseIndex();
  
  // Add to notification index
  notifIndex[notifKey] = {
    expoId,
    triggerTime: triggerTime.getTime(),
    isConditional,
  };
  
  // Add to dose index for fast dose-based lookup
  const doseKey = getDoseKeyFromNotificationKey(notifKey);
  if (doseKey) {
    if (!doseIndex[doseKey]) {
      doseIndex[doseKey] = [];
    }
    if (!doseIndex[doseKey].includes(notifKey)) {
      doseIndex[doseKey].push(notifKey);
    }
  }
  
  cache.notificationIndex = notifIndex;
  cache.doseIndex = doseIndex;
  cache.isDirty = true;
}

/**
 * Add multiple notifications in batch
 */
export async function addNotificationsBatch(
  entries: Array<{
    notifKey: string;
    expoId: string;
    triggerTime: Date;
    isConditional: boolean;
  }>
): Promise<void> {
  const notifIndex = await loadNotificationIndex();
  const doseIndex = await loadDoseIndex();
  
  for (const entry of entries) {
    notifIndex[entry.notifKey] = {
      expoId: entry.expoId,
      triggerTime: entry.triggerTime.getTime(),
      isConditional: entry.isConditional,
    };
    
    const doseKey = getDoseKeyFromNotificationKey(entry.notifKey);
    if (doseKey) {
      if (!doseIndex[doseKey]) {
        doseIndex[doseKey] = [];
      }
      if (!doseIndex[doseKey].includes(entry.notifKey)) {
        doseIndex[doseKey].push(entry.notifKey);
      }
    }
  }
  
  cache.notificationIndex = notifIndex;
  cache.doseIndex = doseIndex;
  cache.isDirty = true;
  
  // Save immediately for batch operations
  await saveIndexes();
}

/**
 * Remove a notification from the index
 */
export async function removeNotification(notifKey: string): Promise<string | null> {
  const notifIndex = await loadNotificationIndex();
  const doseIndex = await loadDoseIndex();
  
  const entry = notifIndex[notifKey];
  if (!entry) return null;
  
  // Remove from notification index
  delete notifIndex[notifKey];
  
  // Remove from dose index
  const doseKey = getDoseKeyFromNotificationKey(notifKey);
  if (doseKey && doseIndex[doseKey]) {
    doseIndex[doseKey] = doseIndex[doseKey].filter(k => k !== notifKey);
    if (doseIndex[doseKey].length === 0) {
      delete doseIndex[doseKey];
    }
  }
  
  cache.notificationIndex = notifIndex;
  cache.doseIndex = doseIndex;
  cache.isDirty = true;
  
  return entry.expoId;
}

/**
 * Remove all notifications for a specific dose
 * Returns list of Expo IDs to cancel
 */
export async function removeNotificationsForDose(doseKey: string): Promise<string[]> {
  const doseIndex = await loadDoseIndex();
  const notifIndex = await loadNotificationIndex();
  
  const notifKeys = doseIndex[doseKey] || [];
  const expoIds: string[] = [];
  
  for (const notifKey of notifKeys) {
    const entry = notifIndex[notifKey];
    if (entry) {
      expoIds.push(entry.expoId);
      delete notifIndex[notifKey];
    }
  }
  
  delete doseIndex[doseKey];
  
  cache.notificationIndex = notifIndex;
  cache.doseIndex = doseIndex;
  cache.isDirty = true;
  
  return expoIds;
}

/**
 * Get all conditional (after-time) notification IDs for a dose
 * Used when marking a dose as taken
 */
export async function getConditionalExpoIdsForDose(doseKey: string): Promise<string[]> {
  const doseIndex = await loadDoseIndex();
  const notifIndex = await loadNotificationIndex();
  
  const notifKeys = doseIndex[doseKey] || [];
  const conditionalIds: string[] = [];
  
  for (const notifKey of notifKeys) {
    const entry = notifIndex[notifKey];
    if (entry?.isConditional) {
      conditionalIds.push(entry.expoId);
    }
  }
  
  return conditionalIds;
}

/**
 * Remove conditional notifications for a dose (when dose is taken)
 * Returns Expo IDs that were removed
 */
export async function removeConditionalNotificationsForDose(doseKey: string): Promise<string[]> {
  const doseIndex = await loadDoseIndex();
  const notifIndex = await loadNotificationIndex();
  
  const notifKeys = doseIndex[doseKey] || [];
  const removedIds: string[] = [];
  const remainingKeys: string[] = [];
  
  for (const notifKey of notifKeys) {
    const entry = notifIndex[notifKey];
    if (entry?.isConditional) {
      removedIds.push(entry.expoId);
      delete notifIndex[notifKey];
    } else {
      remainingKeys.push(notifKey);
    }
  }
  
  if (remainingKeys.length > 0) {
    doseIndex[doseKey] = remainingKeys;
  } else {
    delete doseIndex[doseKey];
  }
  
  cache.notificationIndex = notifIndex;
  cache.doseIndex = doseIndex;
  cache.isDirty = true;
  
  if (removedIds.length > 0) {
    await saveIndexes();
  }
  
  return removedIds;
}

/**
 * Remove all notifications for a medication
 * Returns list of Expo IDs to cancel
 */
export async function removeNotificationsForMedication(medicationId: string): Promise<string[]> {
  const notifIndex = await loadNotificationIndex();
  const doseIndex = await loadDoseIndex();
  
  const expoIds: string[] = [];
  const keysToRemove: string[] = [];
  const doseKeysToRemove: string[] = [];
  
  // Find all notification keys for this medication
  for (const notifKey of Object.keys(notifIndex)) {
    if (notifKey.startsWith(`${medicationId}|`)) {
      expoIds.push(notifIndex[notifKey].expoId);
      keysToRemove.push(notifKey);
    }
  }
  
  // Find all dose keys for this medication
  for (const doseKey of Object.keys(doseIndex)) {
    if (doseKey.startsWith(`${medicationId}|`)) {
      doseKeysToRemove.push(doseKey);
    }
  }
  
  // Remove from indexes
  for (const key of keysToRemove) {
    delete notifIndex[key];
  }
  for (const key of doseKeysToRemove) {
    delete doseIndex[key];
  }
  
  cache.notificationIndex = notifIndex;
  cache.doseIndex = doseIndex;
  cache.isDirty = true;
  
  if (expoIds.length > 0) {
    await saveIndexes();
  }
  
  return expoIds;
}

/**
 * Clear all notification data
 */
export async function clearAllNotifications(): Promise<void> {
  cache.notificationIndex = {};
  cache.doseIndex = {};
  cache.isDirty = true;
  await saveIndexes();
}

// ============================================================================
// Cleanup and Maintenance
// ============================================================================

/**
 * Remove expired notifications (triggerTime in the past)
 * Returns count of removed entries
 */
export async function pruneExpiredNotifications(): Promise<number> {
  const notifIndex = await loadNotificationIndex();
  const doseIndex = await loadDoseIndex();
  
  const now = Date.now();
  const bufferMs = 60 * 60 * 1000; // 1 hour buffer
  let removedCount = 0;
  
  const keysToRemove: string[] = [];
  
  for (const [notifKey, entry] of Object.entries(notifIndex)) {
    if (entry.triggerTime < now - bufferMs) {
      keysToRemove.push(notifKey);
    }
  }
  
  for (const notifKey of keysToRemove) {
    delete notifIndex[notifKey];
    removedCount++;
    
    // Clean up dose index
    const doseKey = getDoseKeyFromNotificationKey(notifKey);
    if (doseKey && doseIndex[doseKey]) {
      doseIndex[doseKey] = doseIndex[doseKey].filter(k => k !== notifKey);
      if (doseIndex[doseKey].length === 0) {
        delete doseIndex[doseKey];
      }
    }
  }
  
  if (removedCount > 0) {
    cache.notificationIndex = notifIndex;
    cache.doseIndex = doseIndex;
    cache.isDirty = true;
    await saveIndexes();

    if (__DEV__) {
      logger.debug(`[NotificationIndex] Pruned ${removedCount} expired entries`);
    }
  }

  return removedCount;
}

// ============================================================================
// Timezone and Refresh Tracking
// ============================================================================

/**
 * Get the last stored timezone
 */
export async function getLastTimezone(): Promise<string | null> {
  try {
    const key = await getUserKey(STORAGE_KEYS.LAST_TIMEZONE);
    return await AsyncStorage.getItem(key);
  } catch (error) {
    logger.error('[NotificationIndex] Error getting timezone:', error);
    return null;
  }
}

/**
 * Save current timezone
 */
export async function saveCurrentTimezone(): Promise<void> {
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const key = await getUserKey(STORAGE_KEYS.LAST_TIMEZONE);
    await AsyncStorage.setItem(key, timezone);
  } catch (error) {
    logger.error('[NotificationIndex] Error saving timezone:', error);
  }
}

/**
 * Check if timezone has changed since last save
 */
export async function hasTimezoneChanged(): Promise<boolean> {
  const currentTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lastTz = await getLastTimezone();
  
  if (!lastTz) {
    // First run - save and return false
    await saveCurrentTimezone();
    return false;
  }
  
  return currentTz !== lastTz;
}

/**
 * Get last schedule refresh timestamp
 */
export async function getLastRefresh(): Promise<Date | null> {
  try {
    const key = await getUserKey(STORAGE_KEYS.LAST_REFRESH);
    const data = await AsyncStorage.getItem(key);
    return data ? new Date(data) : null;
  } catch (error) {
    return null;
  }
}

/**
 * Save current time as last refresh
 */
export async function saveLastRefresh(): Promise<void> {
  try {
    const key = await getUserKey(STORAGE_KEYS.LAST_REFRESH);
    await AsyncStorage.setItem(key, new Date().toISOString());
  } catch (error) {
    logger.error('[NotificationIndex] Error saving refresh time:', error);
  }
}

/**
 * Check if daily refresh is needed
 */
export async function needsRefresh(): Promise<boolean> {
  const lastRefresh = await getLastRefresh();
  if (!lastRefresh) return true;
  
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lastDay = new Date(
    lastRefresh.getFullYear(),
    lastRefresh.getMonth(),
    lastRefresh.getDate()
  );
  
  return today.getTime() > lastDay.getTime();
}

// ============================================================================
// Schedule Hash for Reconciliation
// ============================================================================

/**
 * Generate a hash of the current schedule configuration
 * Used to detect if schedule changed and needs reschedule
 */
export function generateScheduleHash(medications: Array<{
  id: string;
  reminderTimes: (string | Date)[];
  reminderOffsetsMinutes?: number[];
  reminderDays?: number[];
  notificationsEnabled?: boolean;
}>): string {
  const normalized = medications
    .filter(m => m.notificationsEnabled !== false)
    .map(m => ({
      id: m.id,
      times: (m.reminderTimes || []).map(t => 
        typeof t === 'string' ? t : `${t.getHours()}:${t.getMinutes()}`
      ).sort(),
      offsets: (m.reminderOffsetsMinutes || [-5, 0, 5]).sort((a, b) => a - b),
      days: (m.reminderDays || [0, 1, 2, 3, 4, 5, 6]).sort((a, b) => a - b),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  
  return JSON.stringify(normalized);
}

/**
 * Get stored schedule hash
 */
export async function getStoredScheduleHash(): Promise<string | null> {
  try {
    const key = await getUserKey(STORAGE_KEYS.SCHEDULE_HASH);
    return await AsyncStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

/**
 * Save schedule hash
 */
export async function saveScheduleHash(hash: string): Promise<void> {
  try {
    const key = await getUserKey(STORAGE_KEYS.SCHEDULE_HASH);
    await AsyncStorage.setItem(key, hash);
  } catch (error) {
    logger.error('[NotificationIndex] Error saving schedule hash:', error);
  }
}

/**
 * Check if schedule has changed (needs reschedule)
 */
export async function hasScheduleChanged(currentHash: string): Promise<boolean> {
  const storedHash = await getStoredScheduleHash();
  return storedHash !== currentHash;
}

// ============================================================================
// Debug Helpers
// ============================================================================

/**
 * Get index statistics for debugging
 */
export async function getIndexStats(): Promise<{
  notificationCount: number;
  doseCount: number;
  conditionalCount: number;
  oldestTrigger: Date | null;
  newestTrigger: Date | null;
}> {
  const notifIndex = await loadNotificationIndex();
  const doseIndex = await loadDoseIndex();
  
  let conditionalCount = 0;
  let oldestTime = Infinity;
  let newestTime = 0;
  
  for (const entry of Object.values(notifIndex)) {
    if (entry.isConditional) conditionalCount++;
    if (entry.triggerTime < oldestTime) oldestTime = entry.triggerTime;
    if (entry.triggerTime > newestTime) newestTime = entry.triggerTime;
  }
  
  return {
    notificationCount: Object.keys(notifIndex).length,
    doseCount: Object.keys(doseIndex).length,
    conditionalCount,
    oldestTrigger: oldestTime < Infinity ? new Date(oldestTime) : null,
    newestTrigger: newestTime > 0 ? new Date(newestTime) : null,
  };
}
