/**
 * Notification Store - Persists notification IDs and scheduling state
 * 
 * This module handles storage of scheduled notification identifiers,
 * allowing reliable cancellation and rescheduling of notifications.
 * 
 * Design decision: Store notification IDs in AsyncStorage (not SecureStore)
 * as they're not sensitive data and need fast access.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCurrentUserKey } from '@services/AuthService';
import {
  NotificationIdStore,
  ScheduledNotification,
  MedicationReminderConfig,
  DEFAULT_REMINDER_OFFSETS,
} from './notificationTypes';
import { logger } from '@utils/logger';

// Storage keys
const NOTIFICATION_IDS_KEY = '@notification_ids';
const MEDICATION_REMINDER_CONFIGS_KEY = '@medication_reminder_configs';
const LAST_TIMEZONE_KEY = '@last_timezone';
const LAST_SCHEDULE_REFRESH_KEY = '@last_schedule_refresh';

/**
 * Get user-scoped storage key
 */
async function getUserKey(baseKey: string): Promise<string> {
  const userKey = await getCurrentUserKey();
  if (!userKey) {
    // Fallback for offline/unauthenticated - use base key
    return baseKey;
  }
  return `${baseKey}_${userKey}`;
}

// ============================================================================
// Notification ID Storage
// ============================================================================

/**
 * Get all stored notification IDs
 */
export async function getNotificationIdStore(): Promise<NotificationIdStore> {
  try {
    const key = await getUserKey(NOTIFICATION_IDS_KEY);
    const data = await AsyncStorage.getItem(key);
    return data ? JSON.parse(data) : {};
  } catch (error) {
    logger.error('[NotificationStore] Error getting notification IDs:', error);
    return {};
  }
}

/**
 * Save notification ID store
 */
export async function saveNotificationIdStore(store: NotificationIdStore): Promise<void> {
  try {
    const key = await getUserKey(NOTIFICATION_IDS_KEY);
    await AsyncStorage.setItem(key, JSON.stringify(store));
    if (__DEV__) {
      logger.debug('[NotificationStore] Saved notification IDs');
    }
  } catch (error) {
    logger.error('[NotificationStore] Error saving notification IDs:', error);
  }
}

/**
 * Add notification IDs for a specific dose
 */
export async function addNotificationIds(
  medicationId: string,
  doseTimeISO: string,
  notificationIds: string[],
  offsetsMinutes: number[]
): Promise<void> {
  const store = await getNotificationIdStore();
  
  if (!store[medicationId]) {
    store[medicationId] = {};
  }
  
  store[medicationId][doseTimeISO] = {
    notificationIds,
    offsetsMinutes,
  };
  
  await saveNotificationIdStore(store);
}

/**
 * Get notification IDs for a specific dose
 */
export async function getNotificationIdsForDose(
  medicationId: string,
  doseTimeISO: string
): Promise<{ notificationIds: string[]; offsetsMinutes: number[] } | null> {
  const store = await getNotificationIdStore();
  return store[medicationId]?.[doseTimeISO] || null;
}

/**
 * Get all notification IDs for a medication
 */
export async function getNotificationIdsForMedication(
  medicationId: string
): Promise<string[]> {
  const store = await getNotificationIdStore();
  const medicationData = store[medicationId];
  
  if (!medicationData) return [];
  
  const allIds: string[] = [];
  for (const doseData of Object.values(medicationData)) {
    allIds.push(...doseData.notificationIds);
  }
  
  return allIds;
}

/**
 * Remove notification IDs for a specific dose
 */
export async function removeNotificationIdsForDose(
  medicationId: string,
  doseTimeISO: string
): Promise<void> {
  const store = await getNotificationIdStore();
  
  if (store[medicationId]?.[doseTimeISO]) {
    delete store[medicationId][doseTimeISO];
    
    // Clean up empty medication entry
    if (Object.keys(store[medicationId]).length === 0) {
      delete store[medicationId];
    }
    
    await saveNotificationIdStore(store);
  }
}

/**
 * Remove all notification IDs for a medication
 */
export async function removeNotificationIdsForMedication(
  medicationId: string
): Promise<void> {
  const store = await getNotificationIdStore();
  
  if (store[medicationId]) {
    delete store[medicationId];
    await saveNotificationIdStore(store);
  }
}

/**
 * Get notification IDs for "after" notifications only (positive offsets)
 * Used for cancelling conditional notifications when dose is marked taken
 */
export async function getConditionalNotificationIds(
  medicationId: string,
  doseTimeISO: string
): Promise<string[]> {
  const doseData = await getNotificationIdsForDose(medicationId, doseTimeISO);
  if (!doseData) return [];
  
  const conditionalIds: string[] = [];
  for (let i = 0; i < doseData.offsetsMinutes.length; i++) {
    if (doseData.offsetsMinutes[i] > 0) {
      conditionalIds.push(doseData.notificationIds[i]);
    }
  }
  
  return conditionalIds;
}

/**
 * Clear all notification IDs (used on logout)
 */
export async function clearAllNotificationIds(): Promise<void> {
  try {
    const key = await getUserKey(NOTIFICATION_IDS_KEY);
    await AsyncStorage.removeItem(key);
    if (__DEV__) {
      logger.debug('[NotificationStore] Cleared all notification IDs');
    }
  } catch (error) {
    logger.error('[NotificationStore] Error clearing notification IDs:', error);
  }
}

/**
 * Clean up expired notification IDs (doses in the past)
 */
export async function cleanupExpiredNotifications(): Promise<number> {
  const store = await getNotificationIdStore();
  const now = new Date();
  let cleanedCount = 0;
  
  for (const medicationId of Object.keys(store)) {
    const medicationData = store[medicationId];
    for (const doseTimeISO of Object.keys(medicationData)) {
      const doseTime = new Date(doseTimeISO);
      // Remove if dose time is more than 1 hour in the past
      if (doseTime.getTime() < now.getTime() - 60 * 60 * 1000) {
        delete medicationData[doseTimeISO];
        cleanedCount++;
      }
    }
    
    // Clean up empty medication entries
    if (Object.keys(medicationData).length === 0) {
      delete store[medicationId];
    }
  }
  
  if (cleanedCount > 0) {
    await saveNotificationIdStore(store);
    if (__DEV__) {
      logger.debug(`[NotificationStore] Cleaned up ${cleanedCount} expired notification entries`);
    }
  }

  return cleanedCount;
}

// ============================================================================
// Medication Reminder Configuration Storage
// ============================================================================

/**
 * Get reminder configuration for a medication
 */
export async function getMedicationReminderConfig(
  medicationId: string
): Promise<MedicationReminderConfig | null> {
  try {
    const key = await getUserKey(MEDICATION_REMINDER_CONFIGS_KEY);
    const data = await AsyncStorage.getItem(key);
    if (!data) return null;

    const configs: Record<string, MedicationReminderConfig> = JSON.parse(data);
    return configs[medicationId] || null;
  } catch (error) {
    logger.error('[NotificationStore] Error getting reminder config:', error);
    return null;
  }
}

/**
 * Save reminder configuration for a medication
 */
export async function saveMedicationReminderConfig(
  medicationId: string,
  config: MedicationReminderConfig
): Promise<void> {
  try {
    const key = await getUserKey(MEDICATION_REMINDER_CONFIGS_KEY);
    const data = await AsyncStorage.getItem(key);
    const configs: Record<string, MedicationReminderConfig> = data ? JSON.parse(data) : {};

    configs[medicationId] = config;

    await AsyncStorage.setItem(key, JSON.stringify(configs));
    if (__DEV__) {
      logger.debug(`[NotificationStore] Saved reminder config for ${medicationId}`);
    }
  } catch (error) {
    logger.error('[NotificationStore] Error saving reminder config:', error);
  }
}

/**
 * Get all medication reminder configurations
 */
export async function getAllMedicationReminderConfigs(): Promise<Record<string, MedicationReminderConfig>> {
  try {
    const key = await getUserKey(MEDICATION_REMINDER_CONFIGS_KEY);
    const data = await AsyncStorage.getItem(key);
    return data ? JSON.parse(data) : {};
  } catch (error) {
    logger.error('[NotificationStore] Error getting all reminder configs:', error);
    return {};
  }
}

/**
 * Remove reminder configuration for a medication
 */
export async function removeMedicationReminderConfig(medicationId: string): Promise<void> {
  try {
    const key = await getUserKey(MEDICATION_REMINDER_CONFIGS_KEY);
    const data = await AsyncStorage.getItem(key);
    if (!data) return;

    const configs: Record<string, MedicationReminderConfig> = JSON.parse(data);
    delete configs[medicationId];

    await AsyncStorage.setItem(key, JSON.stringify(configs));
  } catch (error) {
    logger.error('[NotificationStore] Error removing reminder config:', error);
  }
}

// ============================================================================
// Timezone and Refresh Tracking
// ============================================================================

/**
 * Get the last stored timezone
 */
export async function getLastTimezone(): Promise<string | null> {
  try {
    const key = await getUserKey(LAST_TIMEZONE_KEY);
    return await AsyncStorage.getItem(key);
  } catch (error) {
    logger.error('[NotificationStore] Error getting last timezone:', error);
    return null;
  }
}

/**
 * Save the current timezone
 */
export async function saveLastTimezone(timezone: string): Promise<void> {
  try {
    const key = await getUserKey(LAST_TIMEZONE_KEY);
    await AsyncStorage.setItem(key, timezone);
  } catch (error) {
    logger.error('[NotificationStore] Error saving last timezone:', error);
  }
}

/**
 * Check if timezone has changed since last save
 */
export async function hasTimezoneChanged(): Promise<boolean> {
  const currentTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const lastTimezone = await getLastTimezone();
  
  if (!lastTimezone) {
    // First time - save current timezone and return false
    await saveLastTimezone(currentTimezone);
    return false;
  }
  
  return currentTimezone !== lastTimezone;
}

/**
 * Get the last schedule refresh time
 */
export async function getLastScheduleRefresh(): Promise<Date | null> {
  try {
    const key = await getUserKey(LAST_SCHEDULE_REFRESH_KEY);
    const data = await AsyncStorage.getItem(key);
    return data ? new Date(data) : null;
  } catch (error) {
    logger.error('[NotificationStore] Error getting last refresh:', error);
    return null;
  }
}

/**
 * Save the current time as last schedule refresh
 */
export async function saveLastScheduleRefresh(): Promise<void> {
  try {
    const key = await getUserKey(LAST_SCHEDULE_REFRESH_KEY);
    await AsyncStorage.setItem(key, new Date().toISOString());
  } catch (error) {
    logger.error('[NotificationStore] Error saving last refresh:', error);
  }
}

/**
 * Check if schedule needs refresh (hasn't been refreshed today)
 */
export async function needsScheduleRefresh(): Promise<boolean> {
  const lastRefresh = await getLastScheduleRefresh();
  if (!lastRefresh) return true;
  
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const lastRefreshDay = new Date(
    lastRefresh.getFullYear(),
    lastRefresh.getMonth(),
    lastRefresh.getDate()
  );
  
  return today.getTime() > lastRefreshDay.getTime();
}

/**
 * Get default reminder config for a new medication
 */
export function getDefaultReminderConfig(): MedicationReminderConfig {
  return {
    offsetsMinutes: [...DEFAULT_REMINDER_OFFSETS],
    enabled: true,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}
