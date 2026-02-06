/**
 * Notification Types and Interfaces
 * 
 * This module defines all types related to the medication notification system.
 * Design decision: Using flexible array of offsets instead of fixed before/at/after
 * to allow users to customize any number of reminder times per dose.
 */

/**
 * Type of notification relative to scheduled dose time
 * - 'before': Fired before the scheduled time (negative offset)
 * - 'at': Fired at the exact scheduled time (0 offset)
 * - 'after': Fired after the scheduled time if dose not taken (positive offset)
 */
export type NotificationType = 'before' | 'at' | 'after';

/**
 * Represents a scheduled notification with its Expo identifier
 */
export interface ScheduledNotification {
  /** Expo notification identifier - used to cancel/update */
  notificationId: string;
  /** Medication ID this notification belongs to */
  medicationId: string;
  /** The scheduled dose time this notification is for */
  doseTime: Date;
  /** Offset in minutes from dose time (negative = before, 0 = at, positive = after) */
  offsetMinutes: number;
  /** Type of notification */
  type: NotificationType;
  /** Whether this is a conditional "after" notification that should be cancelled if dose taken */
  isConditional: boolean;
  /** Scheduled trigger time (computed: doseTime + offsetMinutes) */
  triggerTime: Date;
}

/**
 * Configuration for reminder offsets - stored per medication or globally
 * 
 * Design decision: Offsets are stored as an array of integers (minutes).
 * - Negative values = before scheduled time
 * - Zero = at scheduled time
 * - Positive values = after scheduled time (conditional on dose not taken)
 * 
 * Example: [-15, -5, 0, 5] means:
 * - 15 minutes before
 * - 5 minutes before  
 * - At the exact time
 * - 5 minutes after (only if not taken)
 */
export interface MedicationReminderConfig {
  /** Array of offset minutes from dose time. Negative = before, positive = after. */
  offsetsMinutes: number[];
  /** Whether notifications are enabled for this medication */
  enabled: boolean;
  /** User's timezone when schedule was created (IANA format, e.g., "America/New_York") */
  timezone: string;
}

/**
 * Default reminder configuration
 * Per requirements: -5, 0, +5 (before, at, after)
 */
export const DEFAULT_REMINDER_OFFSETS: number[] = [-5, 0, 5];

/**
 * Valid offset range in minutes (±24 hours)
 */
export const OFFSET_MIN = -1440;
export const OFFSET_MAX = 1440;

/**
 * Rolling window for scheduling (days)
 * Design decision: Schedule 7 days ahead to balance between:
 * - Having enough buffer for reliability
 * - Not hitting system limits on scheduled notifications
 */
export const SCHEDULING_WINDOW_DAYS = 7;

/**
 * Maximum number of notifications to schedule at once
 * iOS limits to ~64 scheduled notifications
 */
export const MAX_SCHEDULED_NOTIFICATIONS = 60;

/**
 * Represents a computed dose occurrence with all its notification triggers
 */
export interface DoseOccurrence {
  /** Unique identifier for this dose instance */
  doseId: string;
  /** Medication ID */
  medicationId: string;
  /** Medication name for notification content */
  medicationName: string;
  /** Dosage info for notification content */
  dosage: string;
  /** The scheduled time for this dose */
  scheduledTime: Date;
  /** All notification triggers for this dose */
  triggers: ReminderTrigger[];
  /** Current status of this dose */
  status: 'pending' | 'taken' | 'missed' | 'skipped';
}

/**
 * A single reminder trigger for a dose
 */
export interface ReminderTrigger {
  /** Unique identifier for this trigger */
  triggerId: string;
  /** Offset in minutes from dose time */
  offsetMinutes: number;
  /** Type of notification */
  type: NotificationType;
  /** Computed trigger time */
  triggerTime: Date;
  /** Whether this trigger is conditional (cancelled if dose taken) */
  isConditional: boolean;
}

/**
 * Notification permission status
 */
export interface NotificationPermissionStatus {
  granted: boolean;
  canAskAgain: boolean;
  status: 'granted' | 'denied' | 'undetermined';
}

/**
 * Result of a scheduling operation
 */
export interface SchedulingResult {
  success: boolean;
  scheduledCount: number;
  cancelledCount: number;
  errors: string[];
}

/**
 * Storage format for notification IDs
 * Maps medicationId -> doseTimeISO -> array of notification IDs
 */
export interface NotificationIdStore {
  [medicationId: string]: {
    [doseTimeISO: string]: {
      notificationIds: string[];
      offsetsMinutes: number[];
    };
  };
}

/**
 * Derive notification type from offset
 */
export function getNotificationTypeFromOffset(offsetMinutes: number): NotificationType {
  if (offsetMinutes < 0) return 'before';
  if (offsetMinutes === 0) return 'at';
  return 'after';
}

/**
 * Check if an offset represents a conditional notification
 * Positive offsets (after dose time) are conditional on dose not being taken
 */
export function isConditionalOffset(offsetMinutes: number): boolean {
  return offsetMinutes > 0;
}

/**
 * Validate an array of offsets
 */
export function validateOffsets(offsets: number[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (!Array.isArray(offsets) || offsets.length === 0) {
    errors.push('At least one reminder offset is required');
    return { valid: false, errors };
  }
  
  for (const offset of offsets) {
    if (typeof offset !== 'number' || !Number.isInteger(offset)) {
      errors.push(`Offset must be an integer: ${offset}`);
    } else if (offset < OFFSET_MIN || offset > OFFSET_MAX) {
      errors.push(`Offset ${offset} is outside valid range (${OFFSET_MIN} to ${OFFSET_MAX} minutes)`);
    }
  }
  
  // Check for duplicates
  const uniqueOffsets = new Set(offsets);
  if (uniqueOffsets.size !== offsets.length) {
    errors.push('Duplicate offsets are not allowed');
  }
  
  return { valid: errors.length === 0, errors };
}

/**
 * Generate a unique dose ID from medication ID and scheduled time
 */
export function generateDoseId(medicationId: string, scheduledTime: Date): string {
  return `${medicationId}_${scheduledTime.toISOString()}`;
}

/**
 * Generate a unique trigger ID from dose ID and offset
 */
export function generateTriggerId(doseId: string, offsetMinutes: number): string {
  return `${doseId}_offset_${offsetMinutes}`;
}
