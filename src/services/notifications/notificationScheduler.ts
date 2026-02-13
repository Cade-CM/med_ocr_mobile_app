/**
 * Notification Scheduler - Handles scheduling and cancellation of notifications
 * 
 * This module provides idempotent scheduling operations.
 * Same inputs will always produce the same scheduled notifications.
 * 
 * Design decisions:
 * - Uses Expo Notifications for cross-platform compatibility
 * - Implements rolling window scheduling (7 days ahead)
 * - Stores notification IDs for reliable cancellation
 * - Handles timezone changes by rescheduling on detection
 */

import * as Notifications from 'expo-notifications';
import { Medication, AdherenceRecord } from '@types';
import {
  DoseOccurrence,
  ReminderTrigger,
  MedicationReminderConfig,
  SchedulingResult,
  NotificationType,
  MAX_SCHEDULED_NOTIFICATIONS,
  SCHEDULING_WINDOW_DAYS,
  getNotificationTypeFromOffset,
  DEFAULT_REMINDER_OFFSETS,
} from './notificationTypes';
import {
  addNotificationIds,
  getNotificationIdsForMedication,
  removeNotificationIdsForMedication,
  removeNotificationIdsForDose,
  getConditionalNotificationIds,
  cleanupExpiredNotifications,
  getMedicationReminderConfig,
  getAllMedicationReminderConfigs,
  saveLastScheduleRefresh,
  hasTimezoneChanged,
  saveLastTimezone,
  getDefaultReminderConfig,
} from './notificationStore';
import {
  getUpcomingDoses,
  computeReminderTriggers,
  buildDoseOccurrences,
  getAllUpcomingDoses,
} from '../../domain/scheduling';
import { StorageService } from '../StorageService';
import { logger } from '@utils/logger';

// ============================================================================
// Notification Content Generators
// ============================================================================

/**
 * Generate notification content based on type
 */
function getNotificationContent(
  medication: Medication,
  trigger: ReminderTrigger
): { title: string; body: string } {
  const drugName = medication.drugName || 'Medication';
  const dosage = medication.dosage || '';
  
  switch (trigger.type) {
    case 'before': {
      const mins = Math.abs(trigger.offsetMinutes);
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
      const mins = trigger.offsetMinutes;
      return {
        title: 'Did you take your medication? 💊',
        body: dosage
          ? `Reminder: ${drugName} (${dosage}) was due ${mins} minutes ago`
          : `Reminder: ${drugName} was due ${mins} minutes ago`,
      };
    }
    default:
      return {
        title: 'Medication Reminder 💊',
        body: `Time to take ${drugName}`,
      };
  }
}

// ============================================================================
// Core Scheduling Functions
// ============================================================================

/**
 * Schedule a single notification trigger
 * Returns the notification ID or null if scheduling failed
 */
async function scheduleTrigger(
  medication: Medication,
  doseTime: Date,
  trigger: ReminderTrigger
): Promise<string | null> {
  try {
    // Don't schedule notifications in the past
    if (trigger.triggerTime.getTime() <= Date.now()) {
      if (__DEV__) {
        logger.debug(`[Scheduler] Skipping past trigger: ${trigger.triggerId}`);
      }
      return null;
    }
    
    const content = getNotificationContent(medication, trigger);
    
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: content.title,
        body: content.body,
        sound: true,
        data: {
          medicationId: medication.id,
          medicationName: medication.drugName,
          doseTime: doseTime.toISOString(),
          offsetMinutes: trigger.offsetMinutes,
          notificationType: trigger.type,
          triggerId: trigger.triggerId,
          isConditional: trigger.isConditional,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: trigger.triggerTime,
      },
    });
    
    if (__DEV__) {
      logger.debug(`[Scheduler] Scheduled ${trigger.type} notification for ${medication.drugName} at ${trigger.triggerTime.toLocaleTimeString()}`);
    }

    return notificationId;
  } catch (error) {
    logger.error(`[Scheduler] Failed to schedule trigger ${trigger.triggerId}:`, error);
    return null;
  }
}

/**
 * Cancel a single notification by ID
 */
async function cancelNotification(notificationId: string): Promise<boolean> {
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
    return true;
  } catch (error) {
    logger.error(`[Scheduler] Failed to cancel notification ${notificationId}:`, error);
    return false;
  }
}

/**
 * Cancel all notifications for a medication
 */
export async function cancelMedicationNotifications(
  medicationId: string
): Promise<number> {
  try {
    // Get stored notification IDs
    const notificationIds = await getNotificationIdsForMedication(medicationId);
    
    let cancelledCount = 0;
    for (const id of notificationIds) {
      const success = await cancelNotification(id);
      if (success) cancelledCount++;
    }
    
    // Also cancel by scanning all scheduled notifications (backup)
    const allScheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const notification of allScheduled) {
      if (notification.content.data?.medicationId === medicationId) {
        await cancelNotification(notification.identifier);
        cancelledCount++;
      }
    }
    
    // Remove from storage
    await removeNotificationIdsForMedication(medicationId);

    if (__DEV__) {
      logger.debug(`[Scheduler] Cancelled ${cancelledCount} notifications for medication ${medicationId}`);
    }

    return cancelledCount;
  } catch (error) {
    logger.error('[Scheduler] Error cancelling medication notifications:', error);
    return 0;
  }
}

/**
 * Cancel conditional (after) notifications for a specific dose
 * Called when a dose is marked as taken
 */
export async function cancelConditionalNotificationsForDose(
  medicationId: string,
  doseTime: Date
): Promise<number> {
  try {
    const doseTimeISO = doseTime.toISOString();
    const conditionalIds = await getConditionalNotificationIds(medicationId, doseTimeISO);
    
    let cancelledCount = 0;
    for (const id of conditionalIds) {
      const success = await cancelNotification(id);
      if (success) cancelledCount++;
    }
    
    if (__DEV__ && cancelledCount > 0) {
      logger.debug(`[Scheduler] Cancelled ${cancelledCount} conditional notifications for dose at ${doseTime.toLocaleTimeString()}`);
    }

    return cancelledCount;
  } catch (error) {
    logger.error('[Scheduler] Error cancelling conditional notifications:', error);
    return 0;
  }
}

/**
 * Schedule all notifications for a single medication
 */
export async function scheduleMedicationNotifications(
  medication: Medication,
  config?: MedicationReminderConfig
): Promise<SchedulingResult> {
  const result: SchedulingResult = {
    success: true,
    scheduledCount: 0,
    cancelledCount: 0,
    errors: [],
  };
  
  try {
    // Cancel existing notifications first
    result.cancelledCount = await cancelMedicationNotifications(medication.id);
    
    // Get config (use provided or fetch from storage or use default)
    const reminderConfig = config 
      || await getMedicationReminderConfig(medication.id) 
      || getDefaultReminderConfig();
    
    // Skip if notifications disabled
    if (!reminderConfig.enabled) {
      if (__DEV__) {
        logger.debug(`[Scheduler] Notifications disabled for ${medication.drugName}`);
      }
      return result;
    }

    // Get upcoming doses
    const doses = getUpcomingDoses(medication, SCHEDULING_WINDOW_DAYS);

    if (doses.length === 0) {
      if (__DEV__) {
        logger.debug(`[Scheduler] No upcoming doses for ${medication.drugName}`);
      }
      return result;
    }
    
    // Schedule notifications for each dose
    for (const doseTime of doses) {
      const triggers = computeReminderTriggers(medication, doseTime, reminderConfig);
      const notificationIds: string[] = [];
      const scheduledOffsets: number[] = [];
      
      for (const trigger of triggers) {
        const notificationId = await scheduleTrigger(medication, doseTime, trigger);
        if (notificationId) {
          notificationIds.push(notificationId);
          scheduledOffsets.push(trigger.offsetMinutes);
          result.scheduledCount++;
        }
      }
      
      // Store notification IDs for this dose
      if (notificationIds.length > 0) {
        await addNotificationIds(
          medication.id,
          doseTime.toISOString(),
          notificationIds,
          scheduledOffsets
        );
      }
    }
    
    if (__DEV__) {
      logger.debug(`[Scheduler] Scheduled ${result.scheduledCount} notifications for ${medication.drugName}`);
    }
  } catch (error) {
    result.success = false;
    result.errors.push(`Failed to schedule: ${error}`);
    logger.error('[Scheduler] Error scheduling medication notifications:', error);
  }
  
  return result;
}

/**
 * Schedule notifications for all medications
 * This is the main entry point for bulk scheduling
 */
export async function scheduleAllNotifications(): Promise<SchedulingResult> {
  const result: SchedulingResult = {
    success: true,
    scheduledCount: 0,
    cancelledCount: 0,
    errors: [],
  };
  
  try {
    // Clean up expired notification entries
    await cleanupExpiredNotifications();
    
    // Check for timezone change
    const timezoneChanged = await hasTimezoneChanged();
    if (timezoneChanged) {
      if (__DEV__) {
        logger.info('[Scheduler] Timezone change detected, rescheduling all');
      }
      // Cancel all existing notifications
      await Notifications.cancelAllScheduledNotificationsAsync();
      // Update stored timezone
      await saveLastTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    }
    
    // Get all medications
    const medications = await StorageService.getMedications();
    
    // Get all configs
    const configs = await getAllMedicationReminderConfigs();
    
    // Track total scheduled to avoid hitting limits
    let totalScheduled = 0;
    
    for (const medication of medications) {
      // Skip inactive medications
      if (medication.isActive === false) {
        continue;
      }
      
      // Check if we're approaching the limit
      if (totalScheduled >= MAX_SCHEDULED_NOTIFICATIONS) {
        if (__DEV__) {
          logger.warn('[Scheduler] Approaching notification limit, stopping');
        }
        result.errors.push('Notification limit reached');
        break;
      }
      
      const config = configs[medication.id] || getDefaultReminderConfig();
      const medResult = await scheduleMedicationNotifications(medication, config);
      
      result.scheduledCount += medResult.scheduledCount;
      result.cancelledCount += medResult.cancelledCount;
      result.errors.push(...medResult.errors);
      totalScheduled += medResult.scheduledCount;
      
      if (!medResult.success) {
        result.success = false;
      }
    }
    
    // Mark refresh time
    await saveLastScheduleRefresh();

    if (__DEV__) {
      logger.info(`[Scheduler] Total scheduled: ${result.scheduledCount}, cancelled: ${result.cancelledCount}`);
    }
  } catch (error) {
    result.success = false;
    result.errors.push(`Bulk scheduling failed: ${error}`);
    logger.error('[Scheduler] Error in bulk scheduling:', error);
  }
  
  return result;
}

/**
 * Cancel all scheduled notifications
 * Used on logout or when user disables all notifications
 */
export async function cancelAllNotifications(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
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
    console.error('[Scheduler] Error getting notification count:', error);
    return 0;
  }
}

/**
 * Get all scheduled notifications (for debugging)
 */
export async function getAllScheduledNotifications(): Promise<Notifications.NotificationRequest[]> {
  try {
    return await Notifications.getAllScheduledNotificationsAsync();
  } catch (error) {
    console.error('[Scheduler] Error getting all notifications:', error);
    return [];
  }
}

/**
 * Reschedule notifications when a schedule changes
 * This is called when:
 * - Medication is created or updated
 * - User changes reminder offsets
 * - Timezone changes
 */
export async function rescheduleOnChange(
  medicationId: string,
  config?: MedicationReminderConfig
): Promise<SchedulingResult> {
  const medications = await StorageService.getMedications();
  const medication = medications.find(m => m.id === medicationId);
  
  if (!medication) {
    return {
      success: false,
      scheduledCount: 0,
      cancelledCount: 0,
      errors: ['Medication not found'],
    };
  }
  
  return scheduleMedicationNotifications(medication, config);
}

/**
 * Handle dose taken - cancel conditional notifications
 */
export async function onDoseTaken(
  medicationId: string,
  doseTime: Date
): Promise<void> {
  await cancelConditionalNotificationsForDose(medicationId, doseTime);
}

/**
 * Handle medication deleted - cancel all its notifications
 */
export async function onMedicationDeleted(medicationId: string): Promise<void> {
  await cancelMedicationNotifications(medicationId);
}
