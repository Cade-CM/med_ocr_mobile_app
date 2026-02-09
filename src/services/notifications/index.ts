/**
 * Notifications Module - Barrel export
 * 
 * ============================================================================
 * BEST PRACTICE ARCHITECTURE
 * ============================================================================
 * 
 * This module follows the "single source of truth" principle:
 * 
 * - Medication object (database) = source of truth for schedule INTENT
 * - AsyncStorage = fast lookup index for notification IDs only
 * - Idempotent scheduling = safe to call repeatedly without duplicates
 * 
 * Import from this file for all notification-related functionality:
 * 
 *   import { NotificationService } from '@services/notifications';
 * ============================================================================
 */

// Main service
export { NotificationService, default } from './notificationService';

// Re-export all public functions from service
export {
  initialize,
  cleanup,
  isServiceInitialized,
  getPermissionStatus,
  requestPermissions,
  hasPermissions,
  scheduleAllMedicationNotifications,
  scheduleMedicationReminders,
  rescheduleMedicationReminders,
  cancelMedicationReminders,
  onDoseMarkedTaken,
  forceFullReschedule,
  getDefaultOffsets,
  getScheduledCount,
  displayTestNotification,
  getDebugInfo,
} from './notificationService';

// Types
export type {
  NotificationType,
  ScheduledNotification,
  DoseOccurrence,
  ReminderTrigger,
  NotificationPermissionStatus,
  SchedulingResult,
} from './notificationTypes';

// Constants and utilities from types
export {
  DEFAULT_REMINDER_OFFSETS,
  OFFSET_MIN,
  OFFSET_MAX,
  SCHEDULING_WINDOW_DAYS,
  MAX_SCHEDULED_NOTIFICATIONS,
  validateOffsets,
  getNotificationTypeFromOffset,
  isConditionalOffset,
  generateDoseId,
  generateTriggerId,
} from './notificationTypes';

// Index utilities (for advanced usage/debugging)
export {
  generateNotificationKey,
  generateDoseKey,
  hasTimezoneChanged,
  getIndexStats,
  clearIndexCache,
} from './notificationIndex';

// Scheduler utilities (for advanced usage)
export {
  scheduleMedicationNotifications,
  cancelMedicationNotifications,
  cancelConditionalNotificationsForDose,
  cancelAllNotificationsForDose,
  scheduleAllNotifications,
  forceReschedule,
  reconcileNotifications,
  getSchedulerDebugInfo,
} from './idempotentScheduler';

// Time computation utilities (for testing and debugging)
export {
  parseTimeToComponents,
  timeToHHMM,
  buildDoseDate,
  buildTriggerDate,
  buildDoseDatesForWindow,
  isValidDate,
  isTriggerTimeValid,
  getTimingDebugInfo,
  logSchedulingDebug,
  NOTIFICATION_TIMING_DEBUG,
} from './notificationTime';

export type { TimeComponents } from './notificationTime';
