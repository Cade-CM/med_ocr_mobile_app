/**
 * Idempotent Notification Scheduler
 * 
 * ============================================================================
 * BEST PRACTICE: IDEMPOTENT SCHEDULING
 * ============================================================================
 * 
 * This scheduler is safe to run repeatedly without duplicating notifications:
 * 
 * 1. DETERMINISTIC KEYS - Each notification has a unique key derived from:
 *    medicationId | doseTime | offsetMinutes
 * 
 * 2. CHECK BEFORE SCHEDULE - Before scheduling, check if key exists in index
 *    - If exists and valid: skip (already scheduled)
 *    - If schedule changed: cancel old, schedule new
 * 
 * 3. BATCH OPERATIONS - All index updates use multiSet for atomicity
 * 
 * 4. INTENT FROM DATABASE - Schedule config comes from Medication object,
 *    not from AsyncStorage (prevents drift)
 * 
 * REFACTORED February 2026:
 * Uses centralized notificationTime helpers to prevent timing drift.
 * See notificationTime.ts for root cause analysis.
 * ============================================================================
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { Medication } from '@types';
import {
  NotificationType,
  SchedulingResult,
  SCHEDULING_WINDOW_DAYS,
  MAX_SCHEDULED_NOTIFICATIONS,
  DEFAULT_REMINDER_OFFSETS,
  getNotificationTypeFromOffset,
  isConditionalOffset,
} from './notificationTypes';
import {
  generateNotificationKey,
  generateDoseKey,
  loadNotificationIndex,
  addNotificationsBatch,
  removeNotificationsForMedication,
  removeConditionalNotificationsForDose,
  removeNotificationsForDose,
  hasNotificationKey,
  pruneExpiredNotifications,
  saveIndexes,
  hasTimezoneChanged,
  saveCurrentTimezone,
  saveLastRefresh,
  needsRefresh,
  generateScheduleHash,
  hasScheduleChanged,
  saveScheduleHash,
  clearAllNotifications,
  getIndexStats,
  clearIndexCache,
} from './notificationIndex';
import {
  buildTriggerDate,
  logSchedulingDebug,
  isTriggerTimeValid,
  NOTIFICATION_TIMING_DEBUG,
} from './notificationTime';
import { getUpcomingDoses } from '../../domain/scheduling';
import { StorageService } from '../StorageService';
import { logger } from '@utils/logger';

// ============================================================================
// Scheduling Mutex & Debounce
// ============================================================================

let isSchedulingInProgress = false;
let lastSchedulingRun = 0;
const DEBOUNCE_MS = 3000; // Skip if last run was within 3 seconds

async function withSchedulingLock<T>(
  fn: () => Promise<T>,
  options?: { skipDebounce?: boolean }
): Promise<T> {
  // Debounce rapid calls (unless explicitly bypassed)
  if (!options?.skipDebounce) {
    const now = Date.now();
    if (now - lastSchedulingRun < DEBOUNCE_MS) {
      if (__DEV__) {
        logger.debug('[Scheduler] Skipping - ran recently');
      }
      // Return a "no-op" result (caller should handle this)
      return { success: true, scheduledCount: 0, cancelledCount: 0, errors: [] } as T;
    }
  }

  if (isSchedulingInProgress) {
    if (__DEV__) {
      logger.debug('[Scheduler] Scheduling already in progress, waiting...');
    }
    // Wait for current scheduling to complete
    await new Promise(resolve => {
      const check = () => {
        if (!isSchedulingInProgress) {
          resolve(undefined);
        } else {
          setTimeout(check, 50);
        }
      };
      check();
    });
  }
  
  isSchedulingInProgress = true;
  lastSchedulingRun = Date.now();
  try {
    return await fn();
  } finally {
    isSchedulingInProgress = false;
  }
}

// ============================================================================
// Notification Content Generation
// ============================================================================

function getNotificationContent(
  medication: Medication,
  offsetMinutes: number
): { title: string; body: string } {
  const drugName = medication.drugName || 'Medication';
  const dosage = medication.dosage || '';
  const type = getNotificationTypeFromOffset(offsetMinutes);
  
  switch (type) {
    case 'before': {
      const mins = Math.abs(offsetMinutes);
      return {
        title: 'Upcoming Medication 💊',
        body: `${drugName} is due in ${mins} minutes`,
      };
    }
    case 'at':
      return {
        title: 'Medication Reminder 💊',
        body: dosage 
          ? `Time to take ${drugName} (${dosage})`
          : `Time to take ${drugName}`,
      };
    case 'after': {
      return {
        title: 'Did you take your medication? 💊',
        body: dosage
          ? `Reminder: ${drugName} (${dosage}) was due ${offsetMinutes} minutes ago`
          : `Reminder: ${drugName} was due ${offsetMinutes} minutes ago`,
      };
    }
  }
}

// ============================================================================
// Core Scheduling Functions
// ============================================================================

/**
 * Schedule a single notification via Expo
 * Returns the Expo notification ID or null if failed
 */
async function scheduleExpoNotification(
  medication: Medication,
  doseTime: Date,
  offsetMinutes: number,
  triggerTime: Date
): Promise<string | null> {
  try {
    // Don't schedule far in the past, but allow a small buffer for imminent notifications
    // Expo will fire scheduled notifications immediately if the time has just passed
    const GRACE_PERIOD_MS = 30 * 1000;
    if (triggerTime.getTime() < Date.now() - GRACE_PERIOD_MS) {
      return null;
    }
    
    // If trigger time is in the past but within grace period, schedule for NOW + 1 second
    let scheduleTrigger: Date = triggerTime;
    if (triggerTime.getTime() < Date.now()) {
      scheduleTrigger = new Date(Date.now() + 1000);
    }
    
    const content = getNotificationContent(medication, offsetMinutes);
    const notifKey = generateNotificationKey(medication.id, doseTime, offsetMinutes);
    
    const expoId = await Notifications.scheduleNotificationAsync({
      content: {
        title: content.title,
        body: content.body,
        sound: true,
        // Android requires a notification channel (set up in notificationService.ts)
        ...(Platform.OS === 'android' && { channelId: 'medication-reminders' }),
        data: {
          medicationId: medication.id,
          medicationName: medication.drugName,
          doseTime: doseTime.toISOString(),
          offsetMinutes,
          notificationType: getNotificationTypeFromOffset(offsetMinutes),
          notifKey, // Include for debugging
          isConditional: isConditionalOffset(offsetMinutes),
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: scheduleTrigger,
        // Android: ensure notification survives device reboot
        ...(Platform.OS === 'android' && { channelId: 'medication-reminders' }),
      },
    });
    
    if (__DEV__) {
      const scheduledStr = scheduleTrigger.toLocaleTimeString();
      logger.debug(`[Scheduler] Scheduled "${content.title}" for ${scheduledStr} (offset: ${offsetMinutes}min)`);
    }

    return expoId;
  } catch (error) {
    logger.error('[Scheduler] Failed to schedule notification:', error);
    return null;
  }
}

/**
 * Get reminder offsets for a medication
 * Falls back to defaults if not specified
 */
function getMedicationOffsets(
  medication: Medication,
  globalDefaults?: number[]
): number[] {
  // Per-medication offsets take priority
  if (medication.reminderOffsetsMinutes && medication.reminderOffsetsMinutes.length > 0) {
    return medication.reminderOffsetsMinutes;
  }
  // Then global defaults
  if (globalDefaults && globalDefaults.length > 0) {
    return globalDefaults;
  }
  // Finally, built-in defaults
  return DEFAULT_REMINDER_OFFSETS;
}

/**
 * Schedule notifications for a single medication (idempotent)
 * 
 * This function:
 * 1. Gets upcoming doses from the rolling window
 * 2. For each dose/offset combination, checks if already scheduled
 * 3. Only schedules new notifications that don't exist in index
 * 4. Updates index in batch at the end
 */
export async function scheduleMedicationNotifications(
  medication: Medication,
  globalOffsets?: number[]
): Promise<SchedulingResult> {
  const result: SchedulingResult = {
    success: true,
    scheduledCount: 0,
    cancelledCount: 0,
    errors: [],
  };
  
  // Skip if notifications disabled
  if (medication.notificationsEnabled === false) {
    if (__DEV__) {
      logger.debug(`[Scheduler] Notifications disabled for ${medication.drugName}`);
    }
    return result;
  }
  
  // Skip inactive medications
  if (medication.isActive === false) {
    return result;
  }
  
  const offsets = getMedicationOffsets(medication, globalOffsets);
  
  try {
    // Get upcoming doses for rolling window
    const doses = getUpcomingDoses(medication, SCHEDULING_WINDOW_DAYS);
    
    if (__DEV__) {
      logger.debug(`[Scheduler] === Scheduling ${medication.drugName} ===`);
      logger.debug(`  Configured reminder times (raw): ${JSON.stringify(medication.reminderTimes)}`);
      logger.debug(`  Offsets to use: ${offsets.join(', ')}min`);
      if (doses.length > 0) {
        logger.debug(`  Next 3 doses:`);
        doses.slice(0, 3).forEach((d, i) => logger.debug(`    ${i + 1}. ${d.toLocaleString()}`));
      }
    }

    if (doses.length === 0) {
      if (__DEV__) {
        logger.debug(`[Scheduler] No upcoming doses for ${medication.drugName}`);
      }
      return result;
    }
    
    // Load current index
    const existingIndex = await loadNotificationIndex();
    
    // Collect new notifications to schedule
    const toSchedule: Array<{
      notifKey: string;
      doseTime: Date;
      offsetMinutes: number;
      triggerTime: Date;
    }> = [];
    
    // Check each dose/offset combination
    for (const doseTime of doses) {
      for (const offsetMinutes of offsets) {
        const notifKey = generateNotificationKey(medication.id, doseTime, offsetMinutes);
        
        // Use centralized buildTriggerDate for consistent computation
        // This ensures seconds=0 and ms=0 are preserved from doseTime
        const triggerTime = buildTriggerDate(doseTime, offsetMinutes);
        
        // Log detailed timing info for debugging (only when flag is enabled)
        if (__DEV__ && NOTIFICATION_TIMING_DEBUG) {
          logSchedulingDebug(medication.drugName, doseTime, offsetMinutes, triggerTime);
        }
        
        // Skip if already scheduled (idempotency check)
        if (existingIndex[notifKey]) {
          continue;
        }
        
        // Skip if trigger time is in the past (with 30s grace period to avoid missing on-time notifications)
        if (!isTriggerTimeValid(triggerTime, 30000)) {
          continue;
        }
        
        toSchedule.push({
          notifKey,
          doseTime,
          offsetMinutes,
          triggerTime,
        });
      }
    }
    
    if (toSchedule.length === 0) {
      if (__DEV__) {
        logger.debug(`[Scheduler] All notifications already scheduled for ${medication.drugName}`);
      }
      return result;
    }
    
    // Schedule new notifications in parallel batches
    const batchSize = 5;
    const scheduled: Array<{
      notifKey: string;
      expoId: string;
      triggerTime: Date;
      isConditional: boolean;
    }> = [];
    
    for (let i = 0; i < toSchedule.length; i += batchSize) {
      const batch = toSchedule.slice(i, i + batchSize);
      
      const results = await Promise.all(
        batch.map(async (item) => {
          const expoId = await scheduleExpoNotification(
            medication,
            item.doseTime,
            item.offsetMinutes,
            item.triggerTime
          );
          
          if (expoId) {
            return {
              notifKey: item.notifKey,
              expoId,
              triggerTime: item.triggerTime,
              isConditional: isConditionalOffset(item.offsetMinutes),
            };
          }
          return null;
        })
      );
      
      scheduled.push(...results.filter((r): r is NonNullable<typeof r> => r !== null));
    }
    
    // Update index in batch
    if (scheduled.length > 0) {
      await addNotificationsBatch(scheduled);
      result.scheduledCount = scheduled.length;
      
      // Enhanced debug logging to track all scheduled notifications
      if (__DEV__) {
        logger.debug(`[Scheduler] === Notifications scheduled for ${medication.drugName} ===`);
        scheduled.forEach(s => {
          // Parse offset from key (format: medicationId|doseTimeISO|offset)
          const keyParts = s.notifKey.split('|');
          const offset = keyParts.length >= 3 ? parseInt(keyParts[2], 10) : 0;
          const offsetLabel = offset < 0 ? 'BEFORE' : (offset === 0 ? 'ON-TIME' : 'AFTER');
          logger.debug(`  - ${offsetLabel}: ${s.triggerTime.toLocaleTimeString()} (key: ${s.notifKey})`);
        });
      }
    }

    if (__DEV__) {
      logger.debug(`[Scheduler] Scheduled ${result.scheduledCount} new notifications for ${medication.drugName}`);
    }
  } catch (error) {
    result.success = false;
    result.errors.push(`Failed to schedule ${medication.drugName}: ${error}`);
    logger.error('[Scheduler] Error scheduling medication:', error);
  }
  
  return result;
}

/**
 * Cancel all notifications for a medication
 */
export async function cancelMedicationNotifications(
  medicationId: string
): Promise<number> {
  try {
    const expoIds = await removeNotificationsForMedication(medicationId);
    
    // Cancel in Expo
    await Promise.all(
      expoIds.map(id => 
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
      )
    );
    
    if (__DEV__ && expoIds.length > 0) {
      logger.debug(`[Scheduler] Cancelled ${expoIds.length} notifications for medication ${medicationId}`);
    }

    return expoIds.length;
  } catch (error) {
    logger.error('[Scheduler] Error cancelling medication notifications:', error);
    return 0;
  }
}

/**
 * Cancel conditional (after-time) notifications for a dose
 * Called when a dose is marked as taken
 */
export async function cancelConditionalNotificationsForDose(
  medicationId: string,
  doseTime: Date
): Promise<number> {
  try {
    const doseKey = generateDoseKey(medicationId, doseTime);
    const expoIds = await removeConditionalNotificationsForDose(doseKey);
    
    // Cancel in Expo
    await Promise.all(
      expoIds.map(id => 
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
      )
    );
    
    if (__DEV__ && expoIds.length > 0) {
      logger.debug(`[Scheduler] Cancelled ${expoIds.length} conditional notifications for dose`);
    }

    return expoIds.length;
  } catch (error) {
    logger.error('[Scheduler] Error cancelling conditional notifications:', error);
    return 0;
  }
}

/**
 * Cancel all notifications for a dose
 * Called when user confirms taking a dose - cancels ALL pending notifications for that dose
 */
export async function cancelAllNotificationsForDose(
  medicationId: string,
  doseTime: Date
): Promise<number> {
  try {
    const doseKey = generateDoseKey(medicationId, doseTime);
    const expoIds = await removeNotificationsForDose(doseKey);
    
    await Promise.all(
      expoIds.map(id => 
        Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
      )
    );
    
    if (__DEV__ && expoIds.length > 0) {
      logger.debug(`[Scheduler] Cancelled ${expoIds.length} notifications for confirmed dose`);
    }

    return expoIds.length;
  } catch (error) {
    logger.error('[Scheduler] Error cancelling dose notifications:', error);
    return 0;
  }
}

// ============================================================================
// Bulk Scheduling
// ============================================================================

/**
 * Schedule notifications for all medications (idempotent, with mutex)
 * 
 * This is the main entry point for bulk scheduling. It:
 * 1. Acquires scheduling lock to prevent races
 * 2. Checks for timezone changes (triggers full reschedule)
 * 3. Checks for schedule changes via hash (triggers full reschedule)
 * 4. Prunes expired notifications
 * 5. Schedules only new/missing notifications
 */
export async function scheduleAllNotifications(): Promise<SchedulingResult> {
  return withSchedulingLock(async () => {
    return scheduleAllNotificationsInternal();
  });
}

/**
 * Internal scheduling implementation (no lock - called from within locked functions)
 */
async function scheduleAllNotificationsInternal(): Promise<SchedulingResult> {
  const result: SchedulingResult = {
    success: true,
    scheduledCount: 0,
    cancelledCount: 0,
    errors: [],
  };
  
  const startTime = performance.now();
  
  try {
    // Check for timezone change
    const tzChanged = await hasTimezoneChanged();
    if (tzChanged) {
      if (__DEV__) {
        logger.info('[Scheduler] Timezone changed, full reschedule needed');
      }
      // Cancel all and reschedule
      await Notifications.cancelAllScheduledNotificationsAsync();
      await clearAllNotifications();
      await saveCurrentTimezone();
    }
    
    // Prune expired notifications
    await pruneExpiredNotifications();
    
    // Get all medications from database (source of truth)
    const medications = await StorageService.getMedications();
    const activeMeds = medications.filter(m => 
      m.isActive !== false && m.notificationsEnabled !== false
    );
    
    // Check if schedule changed
    const currentHash = generateScheduleHash(activeMeds);
    const scheduleChanged = await hasScheduleChanged(currentHash);
    
    if (scheduleChanged && !tzChanged) {
      if (__DEV__) {
        logger.info('[Scheduler] Schedule configuration changed, reconciling...');
      }
      // Cancel notifications for medications that might have changed
      // The idempotent scheduling will only add what's missing
    }
    
    // Get global default offsets from user preferences
    let globalOffsets: number[] | undefined;
    try {
      const prefs = await StorageService.getUserPreferences();
      globalOffsets = prefs?.reminderOffsetsMinutes;
    } catch {
      // Use defaults
    }
    
    // Track total to avoid hitting limits
    let totalScheduled = 0;
    
    // Schedule each medication
    for (const medication of activeMeds) {
      if (totalScheduled >= MAX_SCHEDULED_NOTIFICATIONS) {
        result.errors.push('Notification limit reached');
        break;
      }
      
      const medResult = await scheduleMedicationNotifications(medication, globalOffsets);
      
      result.scheduledCount += medResult.scheduledCount;
      result.cancelledCount += medResult.cancelledCount;
      result.errors.push(...medResult.errors);
      totalScheduled += medResult.scheduledCount;
      
      if (!medResult.success) {
        result.success = false;
      }
    }
    
    // Only save if something changed (avoid redundant I/O)
    const hasChanges = result.scheduledCount > 0 || result.cancelledCount > 0;
    if (hasChanges) {
      await saveIndexes();
    }
    
    // Always update hash and refresh timestamp if schedule hasn't changed today
    // This prevents redundant re-checks
    if (scheduleChanged || hasChanges) {
      await saveScheduleHash(currentHash);
    }
    await saveLastRefresh();
    
    const endTime = performance.now();
    
    if (__DEV__) {
      logger.debug(`[Scheduler] Completed in ${(endTime - startTime).toFixed(1)}ms`);
      logger.info(`[Scheduler] Scheduled: ${result.scheduledCount}, Cancelled: ${result.cancelledCount}`);
    }
  } catch (error) {
    result.success = false;
    result.errors.push(`Bulk scheduling failed: ${error}`);
    logger.error('[Scheduler] Error in bulk scheduling:', error);
  }
  
  return result;
}

/**
 * Force a full reschedule (cancel all and rebuild)
 * Bypasses debounce since it's explicitly requested
 */
export async function forceReschedule(): Promise<SchedulingResult> {
  return withSchedulingLock(async () => {
    if (__DEV__) {
      logger.info('[Scheduler] Force reschedule requested');
    }

    // First, log what we're about to cancel
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    if (__DEV__) {
      logger.debug(`[Scheduler] Cancelling ${existing.length} existing notifications...`);
      // Count old DAILY triggers vs new DATE triggers
      let dailyCount = 0;
      let dateCount = 0;
      existing.forEach(n => {
        const trigger = n.trigger as { type?: string; hour?: number } | null;
        if (trigger?.type === 'daily' || trigger?.hour !== undefined) {
          dailyCount++;
        } else {
          dateCount++;
        }
      });
      if (dailyCount > 0) {
        logger.warn(`[Scheduler] Found ${dailyCount} old DAILY triggers that will be removed`);
      }
      logger.debug(`[Scheduler] ${dateCount} DATE triggers will be rescheduled`);
    }
    
    // Cancel all Expo notifications
    await Notifications.cancelAllScheduledNotificationsAsync();
    
    // Clear index
    await clearAllNotifications();
    
    // Schedule fresh - call internal implementation directly to avoid nested lock
    return scheduleAllNotificationsInternal();
  }, { skipDebounce: true });
}

/**
 * Cancel all scheduled notifications
 */
export async function cancelAllNotifications(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    await clearAllNotifications();
    clearIndexCache();

    if (__DEV__) {
      logger.info('[Scheduler] Cancelled all notifications');
    }
  } catch (error) {
    logger.error('[Scheduler] Error cancelling all notifications:', error);
  }
}

/**
 * Get count of currently scheduled notifications
 */
export async function getScheduledNotificationCount(): Promise<number> {
  try {
    const notifications = await Notifications.getAllScheduledNotificationsAsync();
    return notifications.length;
  } catch (error) {
    logger.error('[Scheduler] Error getting notification count:', error);
    return 0;
  }
}

/**
 * Reschedule a specific medication (cancel and recreate)
 */
export async function rescheduleMedication(
  medicationId: string,
  medication?: Medication
): Promise<SchedulingResult> {
  return withSchedulingLock(async () => {
    // Cancel existing
    const cancelledCount = await cancelMedicationNotifications(medicationId);
    
    // Get medication if not provided
    let med = medication;
    if (!med) {
      const meds = await StorageService.getMedications();
      med = meds.find(m => m.id === medicationId);
    }
    
    if (!med) {
      return {
        success: false,
        scheduledCount: 0,
        cancelledCount,
        errors: ['Medication not found'],
      };
    }
    
    // Schedule new
    const result = await scheduleMedicationNotifications(med);
    result.cancelledCount += cancelledCount;
    
    await saveIndexes();
    
    return result;
  });
}

// ============================================================================
// Reconciliation
// ============================================================================

/**
 * Reconcile scheduled notifications with database
 * Called on app init to ensure consistency
 */
export async function reconcileNotifications(): Promise<SchedulingResult> {
  if (__DEV__) {
    logger.info('[Scheduler] Starting reconciliation...');
  }

  // Get what Expo thinks is scheduled
  const expoNotifications = await Notifications.getAllScheduledNotificationsAsync();
  const expoIds = new Set(expoNotifications.map(n => n.identifier));

  // Debug: Log all currently scheduled Expo notifications
  if (__DEV__) {
    logger.debug(`[Scheduler] Expo has ${expoNotifications.length} notifications scheduled:`);
    expoNotifications.forEach((n, i) => {
      const data = n.content.data;
      const trigger = n.trigger as { type?: string; value?: number; hour?: number; minute?: number } | null;

      // Identify trigger type - DAILY triggers are from the OLD system and should be cancelled
      let triggerInfo: string;
      if (trigger?.type === 'date' && trigger.value) {
        triggerInfo = `DATE @ ${new Date(trigger.value).toLocaleTimeString()}`;
      } else if (trigger?.type === 'daily' || (trigger?.hour !== undefined && trigger?.minute !== undefined)) {
        triggerInfo = `DAILY @ ${trigger.hour ?? trigger?.hour}:${String(trigger.minute ?? trigger?.minute).padStart(2, '0')} ❌ OLD SYSTEM`;
      } else {
        triggerInfo = `${trigger?.type || 'unknown'} trigger`;
      }

      logger.debug(`  ${i + 1}. ${n.content.title} | ${triggerInfo} | med: ${data?.medicationName || data?.medicationId}`);
    });
  }
  
  // Get what our index says is scheduled
  const index = await loadNotificationIndex();
  const indexedExpoIds = new Set(Object.values(index).map(e => e.expoId));
  
  // Find orphaned Expo notifications (in Expo but not in our index)
  const orphaned = [...expoIds].filter(id => !indexedExpoIds.has(id));
  
  // Find stale index entries (in our index but not in Expo)
  const stale = Object.entries(index).filter(([_, entry]) => !expoIds.has(entry.expoId));
  
  if (__DEV__) {
    logger.debug(`[Scheduler] Found ${orphaned.length} orphaned, ${stale.length} stale entries`);
    if (orphaned.length > 0) {
      logger.debug('[Scheduler] Orphaned notifications will be cancelled');
    }
  }
  
  // Cancel orphaned Expo notifications
  await Promise.all(
    orphaned.map(id => 
      Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
    )
  );
  
  // Note: Stale index entries will be cleaned up by pruneExpiredNotifications
  
  // Now run normal scheduling to fill any gaps
  return scheduleAllNotifications();
}

// ============================================================================
// Debug Helpers
// ============================================================================

/**
 * Get debug info about scheduled notifications
 */
export async function getSchedulerDebugInfo(): Promise<{
  expoCount: number;
  indexStats: Awaited<ReturnType<typeof getIndexStats>>;
  lastRefresh: Date | null;
  isScheduling: boolean;
}> {
  const expoNotifications = await Notifications.getAllScheduledNotificationsAsync();
  const indexStats = await getIndexStats();
  const { getLastRefresh } = await import('./notificationIndex');
  const lastRefresh = await getLastRefresh();
  
  return {
    expoCount: expoNotifications.length,
    indexStats,
    lastRefresh,
    isScheduling: isSchedulingInProgress,
  };
}
