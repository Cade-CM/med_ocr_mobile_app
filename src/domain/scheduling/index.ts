/**
 * Domain Scheduling Helpers
 * 
 * Pure functions for computing upcoming doses and reminder triggers.
 * These functions are timezone-aware and handle DST transitions.
 * 
 * REFACTORED February 2026:
 * Now uses centralized notificationTime helpers for all date/time computation.
 * This ensures consistent behavior and prevents timing drift issues.
 * See notificationTime.ts for the root cause analysis of the ~4 minute drift bug.
 */

import { Medication, AdherenceRecord } from '@types';
import {
  DoseOccurrence,
  ReminderTrigger,
  MedicationReminderConfig,
  DEFAULT_REMINDER_OFFSETS,
  SCHEDULING_WINDOW_DAYS,
  generateDoseId,
  generateTriggerId,
  getNotificationTypeFromOffset,
  isConditionalOffset,
} from '../../services/notifications/notificationTypes';
import {
  parseTimeToComponents,
  buildDoseDate,
  buildTriggerDate,
  isValidDate,
  TimeComponents,
  logSchedulingDebug,
} from '../../services/notifications/notificationTime';

/**
 * Compute upcoming doses for a medication within the scheduling window
 * 
 * Design decision: Generate doses for the next N days (SCHEDULING_WINDOW_DAYS).
 * This allows for a rolling window of scheduled notifications that gets
 * refreshed daily.
 * 
 * REFACTORED February 2026:
 * - Uses parseTimeToComponents for robust time parsing (handles invalid inputs)
 * - Uses buildDoseDate to ensure seconds=0 and ms=0
 * - Added explicit Invalid Date handling to prevent NaN propagation
 * 
 * @param medication - The medication to compute doses for
 * @param windowDays - Number of days to look ahead (default: 7)
 * @param fromDate - Start date (default: now)
 */
export function getUpcomingDoses(
  medication: Medication,
  windowDays: number = SCHEDULING_WINDOW_DAYS,
  fromDate: Date = new Date()
): Date[] {
  const doses: Date[] = [];
  const reminderTimes = medication.reminderTimes || [];
  
  if (reminderTimes.length === 0) {
    return doses;
  }
  
  // Parse all reminder times to TimeComponents using the centralized helper
  // This handles: "HH:MM" strings, Date objects, ISO strings, and Invalid Dates
  // Invalid/unparseable times are filtered out (returns null from parseTimeToComponents)
  const dailyTimes: TimeComponents[] = [];
  for (const time of reminderTimes) {
    const components = parseTimeToComponents(time);
    if (components) {
      dailyTimes.push(components);
    } else {
      // Log warning for invalid times (helps debug configuration issues)
      if (__DEV__) {
        console.warn('[Scheduling] Skipping invalid reminder time:', time);
      }
    }
  }
  
  if (dailyTimes.length === 0) {
    if (__DEV__) {
      console.warn('[Scheduling] No valid reminder times for medication:', medication.drugName);
    }
    return doses;
  }
  
  // Generate doses for each day in the window
  for (let dayOffset = 0; dayOffset < windowDays; dayOffset++) {
    const targetDate = new Date(fromDate);
    targetDate.setDate(targetDate.getDate() + dayOffset);
    
    // Check if this day of week is in reminderDays (if set)
    const dayOfWeek = targetDate.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday
    if (medication.reminderDays && medication.reminderDays.length > 0) {
      if (!medication.reminderDays.includes(dayOfWeek)) {
        continue; // Skip this day
      }
    }
    
    for (const time of dailyTimes) {
      // Use buildDoseDate to ensure seconds=0, ms=0
      const doseTime = buildDoseDate(targetDate, time);
      
      // Skip if buildDoseDate returned null (shouldn't happen with valid TimeComponents)
      if (!doseTime) {
        continue;
      }
      
      // Only include doses that are in the future (with small buffer for edge cases)
      // Allow doses up to 5 minutes in the past to handle race conditions
      if (doseTime.getTime() > fromDate.getTime() - 5 * 60 * 1000) {
        doses.push(doseTime);
      }
    }
  }
  
  // Sort by time
  doses.sort((a, b) => a.getTime() - b.getTime());
  
  return doses;
}

/**
 * Compute all reminder triggers for a dose based on offset configuration
 * 
 * REFACTORED February 2026:
 * Uses buildTriggerDate for consistent offset computation.
 */
export function computeReminderTriggers(
  medication: Medication,
  doseTime: Date,
  config: MedicationReminderConfig
): ReminderTrigger[] {
  const doseId = generateDoseId(medication.id, doseTime);
  const triggers: ReminderTrigger[] = [];
  
  // Sort offsets so notifications are scheduled in chronological order
  const sortedOffsets = [...config.offsetsMinutes].sort((a, b) => a - b);
  
  for (const offsetMinutes of sortedOffsets) {
    // Use centralized buildTriggerDate for consistent offset computation
    const triggerTime = buildTriggerDate(doseTime, offsetMinutes);
    
    // Skip triggers in the past (with small buffer)
    if (triggerTime.getTime() < Date.now() - 60 * 1000) {
      continue;
    }
    
    triggers.push({
      triggerId: generateTriggerId(doseId, offsetMinutes),
      offsetMinutes,
      type: getNotificationTypeFromOffset(offsetMinutes),
      triggerTime,
      isConditional: isConditionalOffset(offsetMinutes),
    });
  }
  
  return triggers;
}

/**
 * Convert medication and doses into full DoseOccurrence objects
 */
export function buildDoseOccurrences(
  medication: Medication,
  doses: Date[],
  config: MedicationReminderConfig,
  adherenceRecords: AdherenceRecord[] = []
): DoseOccurrence[] {
  const occurrences: DoseOccurrence[] = [];
  
  // Create a lookup for adherence records by dose time
  const adherenceByTime = new Map<string, AdherenceRecord>();
  for (const record of adherenceRecords) {
    const recordTime = new Date(record.scheduledTime);
    const key = recordTime.toISOString();
    adherenceByTime.set(key, record);
  }
  
  for (const doseTime of doses) {
    const doseId = generateDoseId(medication.id, doseTime);
    const triggers = computeReminderTriggers(medication, doseTime, config);
    
    // Determine status from adherence records
    const adherenceRecord = adherenceByTime.get(doseTime.toISOString());
    let status: 'pending' | 'taken' | 'missed' | 'skipped' = 'pending';
    
    if (adherenceRecord) {
      status = adherenceRecord.status;
    }
    
    occurrences.push({
      doseId,
      medicationId: medication.id,
      medicationName: medication.drugName,
      dosage: medication.dosage,
      scheduledTime: doseTime,
      triggers,
      status,
    });
  }
  
  return occurrences;
}

/**
 * Get all upcoming dose occurrences for multiple medications
 * Sorted by scheduled time
 */
export function getAllUpcomingDoses(
  medications: Medication[],
  configs: Record<string, MedicationReminderConfig>,
  adherenceRecords: AdherenceRecord[] = [],
  windowDays: number = SCHEDULING_WINDOW_DAYS
): DoseOccurrence[] {
  const allOccurrences: DoseOccurrence[] = [];
  
  for (const medication of medications) {
    // Skip inactive medications
    if (medication.isActive === false) {
      continue;
    }
    
    // Get config for this medication (or use default)
    const config = configs[medication.id] || {
      offsetsMinutes: DEFAULT_REMINDER_OFFSETS,
      enabled: true,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    
    // Skip if notifications disabled for this medication
    if (!config.enabled) {
      continue;
    }
    
    // Get medication-specific adherence records
    const medRecords = adherenceRecords.filter(r => r.medicationId === medication.id);
    
    // Get upcoming doses
    const doses = getUpcomingDoses(medication, windowDays);
    
    // Build occurrences
    const occurrences = buildDoseOccurrences(medication, doses, config, medRecords);
    allOccurrences.push(...occurrences);
  }
  
  // Sort by scheduled time
  allOccurrences.sort((a, b) => a.scheduledTime.getTime() - b.scheduledTime.getTime());
  
  return allOccurrences;
}

/**
 * Get the next dose time for a medication
 */
export function getNextDoseTime(medication: Medication): Date | null {
  const doses = getUpcomingDoses(medication, 1);
  return doses.length > 0 ? doses[0] : null;
}

/**
 * Get all doses for today for a medication
 */
export function getTodaysDoses(medication: Medication): Date[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  
  const allDoses = getUpcomingDoses(medication, 1, startOfToday);
  
  return allDoses.filter(dose => 
    dose >= startOfToday && dose < endOfToday
  );
}

/**
 * Group doses by date for calendar display
 */
export function groupDosesByDate(
  doses: DoseOccurrence[]
): Record<string, DoseOccurrence[]> {
  const grouped: Record<string, DoseOccurrence[]> = {};
  
  for (const dose of doses) {
    const dateKey = dose.scheduledTime.toISOString().split('T')[0];
    if (!grouped[dateKey]) {
      grouped[dateKey] = [];
    }
    grouped[dateKey].push(dose);
  }
  
  return grouped;
}

/**
 * Check if a dose should have its "after" notifications cancelled
 * (i.e., the dose has been taken)
 */
export function shouldCancelAfterNotifications(
  medicationId: string,
  doseTime: Date,
  adherenceRecords: AdherenceRecord[]
): boolean {
  // Find a matching adherence record
  const matchingRecord = adherenceRecords.find(record => {
    if (record.medicationId !== medicationId) return false;
    if (record.status !== 'taken') return false;
    
    // Check if scheduled times match (within 1 minute tolerance)
    const recordTime = new Date(record.scheduledTime);
    const timeDiff = Math.abs(recordTime.getTime() - doseTime.getTime());
    return timeDiff < 60 * 1000;
  });
  
  return !!matchingRecord;
}

/**
 * Format offset for display
 */
export function formatOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) {
    return 'At scheduled time';
  }
  
  const absMinutes = Math.abs(offsetMinutes);
  const hours = Math.floor(absMinutes / 60);
  const mins = absMinutes % 60;
  
  let timeStr = '';
  if (hours > 0) {
    timeStr += `${hours}h `;
  }
  if (mins > 0 || hours === 0) {
    timeStr += `${mins}min`;
  }
  
  return offsetMinutes < 0 
    ? `${timeStr.trim()} before`
    : `${timeStr.trim()} after (if not taken)`;
}

/**
 * Parse offset input (supports "5", "-5", "+5", "1h", "-30m", etc.)
 */
export function parseOffsetInput(input: string): number | null {
  const trimmed = input.trim().toLowerCase();
  
  // Try direct number parse first
  const directNum = parseInt(trimmed, 10);
  if (!isNaN(directNum)) {
    return directNum;
  }
  
  // Handle "Xh" format (hours)
  const hoursMatch = trimmed.match(/^(-?\+?)(\d+)h$/);
  if (hoursMatch) {
    const sign = hoursMatch[1] === '-' ? -1 : 1;
    return sign * parseInt(hoursMatch[2], 10) * 60;
  }
  
  // Handle "Xm" or "Xmin" format
  const minsMatch = trimmed.match(/^(-?\+?)(\d+)(?:m|min)?$/);
  if (minsMatch) {
    const sign = minsMatch[1] === '-' ? -1 : 1;
    return sign * parseInt(minsMatch[2], 10);
  }
  
  return null;
}
