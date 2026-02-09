/**
 * Notification Time Utilities
 * 
 * ============================================================================
 * PURE FUNCTIONS FOR DATE/TIME COMPUTATION
 * ============================================================================
 * 
 * This module provides timezone-aware, pure functions for computing
 * notification trigger times. All functions are designed to be:
 * 
 * 1. PURE - No side effects, same inputs always produce same outputs
 * 2. TIMEZONE-CORRECT - Use local time for user-facing times
 * 3. PRECISE - Explicitly zero seconds and milliseconds
 * 4. TESTABLE - Easy to unit test with known inputs
 * 
 * ROOT CAUSE FIX (February 2026):
 * The original implementation had several issues causing ~4 minute early
 * notifications:
 * 
 * 1. Inconsistent reminderTimes parsing between StorageService and
 *    storage/medications.ts (one kept strings, other converted to Date)
 * 2. Invalid Date handling in time parsing (new Date("08:00") = Invalid Date)
 * 3. No explicit seconds/ms zeroing in some code paths
 * 4. toISOString() used for key generation converts to UTC, but new Date()
 *    parses partial ISO strings as local time, causing potential mismatches
 * 
 * This module centralizes all time computation to prevent such issues.
 * ============================================================================
 */

// ============================================================================
// Feature Flag for Debug Logging
// ============================================================================

/**
 * Enable verbose timing debug logs.
 * Set to true to diagnose notification timing issues.
 * Only logs in __DEV__ mode even when enabled.
 */
export const NOTIFICATION_TIMING_DEBUG = false;

/**
 * Log timing debug information (only in dev mode with flag enabled)
 */
function debugLog(message: string, data?: Record<string, unknown>): void {
  if (__DEV__ && NOTIFICATION_TIMING_DEBUG) {
    console.log(`[NotificationTime] ${message}`, data ? JSON.stringify(data, null, 2) : '');
  }
}

// ============================================================================
// Time Parsing Utilities
// ============================================================================

/**
 * Parsed time components
 */
export interface TimeComponents {
  hours: number;
  minutes: number;
}

/**
 * Parse a time value into hours and minutes.
 * 
 * Handles:
 * - String format "HH:MM" or "H:MM" (e.g., "08:00", "8:00", "14:30")
 * - Date objects (extracts local hours/minutes)
 * - ISO strings (parses and extracts local hours/minutes)
 * 
 * Returns null for invalid inputs instead of silently using fallback.
 * 
 * @param time - Time value to parse
 * @returns TimeComponents or null if invalid
 */
export function parseTimeToComponents(time: unknown): TimeComponents | null {
  // Handle null/undefined
  if (time == null) {
    debugLog('parseTimeToComponents: null input');
    return null;
  }

  // Handle string format "HH:MM"
  if (typeof time === 'string') {
    const trimmed = time.trim();
    
    // Check for "HH:MM" format
    if (trimmed.includes(':') && !trimmed.includes('T')) {
      const parts = trimmed.split(':');
      const hours = parseInt(parts[0], 10);
      const minutes = parseInt(parts[1], 10);
      
      if (!isNaN(hours) && !isNaN(minutes) && hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60) {
        debugLog('parseTimeToComponents: parsed HH:MM string', { input: time, hours, minutes });
        return { hours, minutes };
      }
      debugLog('parseTimeToComponents: invalid HH:MM format', { input: time });
      return null;
    }
    
    // Try parsing as ISO date string
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      const hours = parsed.getHours();
      const minutes = parsed.getMinutes();
      debugLog('parseTimeToComponents: parsed ISO string', { input: time, hours, minutes });
      return { hours, minutes };
    }
    
    debugLog('parseTimeToComponents: unparseable string', { input: time });
    return null;
  }

  // Handle Date objects
  if (time instanceof Date) {
    if (isNaN(time.getTime())) {
      debugLog('parseTimeToComponents: Invalid Date object');
      return null;
    }
    const hours = time.getHours();
    const minutes = time.getMinutes();
    debugLog('parseTimeToComponents: extracted from Date', { hours, minutes });
    return { hours, minutes };
  }

  // Handle object-like values (try to convert to Date)
  if (typeof time === 'object') {
    try {
      const parsed = new Date(time as any);
      if (!isNaN(parsed.getTime())) {
        const hours = parsed.getHours();
        const minutes = parsed.getMinutes();
        debugLog('parseTimeToComponents: parsed object to Date', { hours, minutes });
        return { hours, minutes };
      }
    } catch {
      // Fall through
    }
    debugLog('parseTimeToComponents: unparseable object', { input: String(time) });
    return null;
  }

  debugLog('parseTimeToComponents: unhandled type', { type: typeof time });
  return null;
}

/**
 * Convert a time value to "HH:MM" string format.
 * 
 * @param time - Time value to convert
 * @returns "HH:MM" string or null if invalid
 */
export function timeToHHMM(time: unknown): string | null {
  const components = parseTimeToComponents(time);
  if (!components) {
    return null;
  }
  
  const { hours, minutes } = components;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
}

// ============================================================================
// Date Construction Utilities
// ============================================================================

/**
 * Build a Date object for a specific dose occurrence.
 * 
 * This is the CORE function for computing dose times. It:
 * 1. Takes a base date (for year/month/day)
 * 2. Takes a time (hours/minutes from user's schedule)
 * 3. Returns a Date with EXACTLY the specified time in LOCAL timezone
 * 4. Guarantees seconds=0 and milliseconds=0
 * 
 * @param baseDate - The day for the dose (only year/month/day used)
 * @param time - Time specification (HH:MM string, Date, or TimeComponents)
 * @returns Date object at exact local time, or null if time is invalid
 */
export function buildDoseDate(
  baseDate: Date,
  time: string | Date | TimeComponents
): Date | null {
  // Parse time to components
  const components = typeof time === 'object' && 'hours' in time && 'minutes' in time
    ? time as TimeComponents
    : parseTimeToComponents(time);
  
  if (!components) {
    debugLog('buildDoseDate: invalid time', { time });
    return null;
  }

  const { hours, minutes } = components;
  
  // Create new Date from base date
  const result = new Date(baseDate);
  
  // Set time components explicitly
  // CRITICAL: setHours(h, m, s, ms) sets ALL four components
  result.setHours(hours, minutes, 0, 0);
  
  debugLog('buildDoseDate: constructed date', {
    baseDate: baseDate.toISOString(),
    hours,
    minutes,
    result: result.toISOString(),
    localTime: result.toLocaleTimeString(),
  });
  
  return result;
}

/**
 * Build a trigger Date from a dose time and offset.
 * 
 * This computes the exact time a notification should fire.
 * 
 * @param doseTime - The scheduled dose time
 * @param offsetMinutes - Offset from dose time (negative=before, 0=at, positive=after)
 * @returns Date for when trigger should fire
 */
export function buildTriggerDate(doseTime: Date, offsetMinutes: number): Date {
  const triggerMs = doseTime.getTime() + (offsetMinutes * 60 * 1000);
  const result = new Date(triggerMs);
  
  debugLog('buildTriggerDate', {
    doseTime: doseTime.toLocaleTimeString(),
    offsetMinutes,
    triggerTime: result.toLocaleTimeString(),
  });
  
  return result;
}

/**
 * Build dose dates for a range of days.
 * 
 * For each day in the range (starting from baseDate, for windowDays days),
 * creates dose times based on the provided time specifications.
 * 
 * @param baseDate - Starting date to generate from
 * @param times - Array of time specifications (HH:MM strings or Date objects)
 * @param windowDays - Number of days to generate
 * @param allowedDays - Optional array of allowed day-of-week (0=Sunday, etc.)
 * @returns Array of Date objects for each dose occurrence
 */
export function buildDoseDatesForWindow(
  baseDate: Date,
  times: (string | Date)[],
  windowDays: number,
  allowedDays?: number[]
): Date[] {
  const doses: Date[] = [];
  
  // Parse all times upfront, filtering out invalid ones
  const validTimes: TimeComponents[] = [];
  for (const time of times) {
    const components = parseTimeToComponents(time);
    if (components) {
      validTimes.push(components);
    } else {
      console.warn('[NotificationTime] Skipping invalid time:', time);
    }
  }
  
  if (validTimes.length === 0) {
    debugLog('buildDoseDatesForWindow: no valid times');
    return doses;
  }
  
  // Generate doses for each day
  for (let dayOffset = 0; dayOffset < windowDays; dayOffset++) {
    // Compute target date
    const targetDate = new Date(baseDate);
    targetDate.setDate(targetDate.getDate() + dayOffset);
    
    // Check if this day is allowed
    if (allowedDays && allowedDays.length > 0) {
      const dayOfWeek = targetDate.getDay();
      if (!allowedDays.includes(dayOfWeek)) {
        continue;
      }
    }
    
    // Generate dose for each valid time
    for (const time of validTimes) {
      const doseDate = buildDoseDate(targetDate, time);
      if (doseDate) {
        doses.push(doseDate);
      }
    }
  }
  
  // Sort chronologically
  doses.sort((a, b) => a.getTime() - b.getTime());
  
  debugLog('buildDoseDatesForWindow: generated doses', {
    windowDays,
    timesCount: validTimes.length,
    dosesCount: doses.length,
  });
  
  return doses;
}

// ============================================================================
// Validation Utilities
// ============================================================================

/**
 * Check if a Date is valid (not Invalid Date)
 */
export function isValidDate(date: unknown): date is Date {
  return date instanceof Date && !isNaN(date.getTime());
}

/**
 * Check if a trigger time is still in the future (within grace period)
 * 
 * @param triggerTime - The time to check
 * @param gracePeriodMs - Grace period in milliseconds (default: 30 seconds)
 * @returns true if trigger is in the future or within grace period
 */
export function isTriggerTimeValid(triggerTime: Date, gracePeriodMs: number = 30000): boolean {
  const cutoff = Date.now() - gracePeriodMs;
  return triggerTime.getTime() > cutoff;
}

// ============================================================================
// Debug Utilities
// ============================================================================

/**
 * Get detailed timing information for debugging.
 * Only call in __DEV__ mode.
 */
export function getTimingDebugInfo(
  doseTimeHHMM: string,
  baseDate: Date,
  offsetMinutes: number
): {
  inputTime: string;
  parsedComponents: TimeComponents | null;
  computedDoseTime: Date | null;
  computedTriggerTime: Date | null;
  doseTimeLocal: string;
  doseTimeUTC: string;
  triggerTimeLocal: string;
  triggerTimeUTC: string;
  deviceTimezone: string;
  expectedSeconds: number;
  expectedMs: number;
  actualSeconds: number;
  actualMs: number;
  isSecondsZero: boolean;
  isMsZero: boolean;
} {
  const components = parseTimeToComponents(doseTimeHHMM);
  const doseTime = components ? buildDoseDate(baseDate, components) : null;
  const triggerTime = doseTime ? buildTriggerDate(doseTime, offsetMinutes) : null;
  
  return {
    inputTime: doseTimeHHMM,
    parsedComponents: components,
    computedDoseTime: doseTime,
    computedTriggerTime: triggerTime,
    doseTimeLocal: doseTime?.toLocaleString() ?? 'N/A',
    doseTimeUTC: doseTime?.toISOString() ?? 'N/A',
    triggerTimeLocal: triggerTime?.toLocaleString() ?? 'N/A',
    triggerTimeUTC: triggerTime?.toISOString() ?? 'N/A',
    deviceTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    expectedSeconds: 0,
    expectedMs: 0,
    actualSeconds: doseTime?.getSeconds() ?? -1,
    actualMs: doseTime?.getMilliseconds() ?? -1,
    isSecondsZero: doseTime?.getSeconds() === 0,
    isMsZero: doseTime?.getMilliseconds() === 0,
  };
}

/**
 * Log comprehensive timing debug info for a scheduled notification.
 * Only logs in __DEV__ mode when NOTIFICATION_TIMING_DEBUG is enabled.
 */
export function logSchedulingDebug(
  medicationName: string,
  doseTime: Date,
  offsetMinutes: number,
  triggerTime: Date
): void {
  if (!__DEV__ || !NOTIFICATION_TIMING_DEBUG) return;
  
  const now = new Date();
  console.log('='.repeat(60));
  console.log('[NotificationTime] SCHEDULING DEBUG');
  console.log('='.repeat(60));
  console.log(`Medication: ${medicationName}`);
  console.log(`Current time: ${now.toLocaleTimeString()} (${now.toISOString()})`);
  console.log(`Device timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`);
  console.log('');
  console.log('Dose Time:');
  console.log(`  Local: ${doseTime.toLocaleString()}`);
  console.log(`  UTC:   ${doseTime.toISOString()}`);
  console.log(`  ms:    ${doseTime.getTime()}`);
  console.log(`  sec:   ${doseTime.getSeconds()} (should be 0)`);
  console.log(`  ms:    ${doseTime.getMilliseconds()} (should be 0)`);
  console.log('');
  console.log(`Offset: ${offsetMinutes} minutes`);
  console.log('');
  console.log('Trigger Time:');
  console.log(`  Local: ${triggerTime.toLocaleString()}`);
  console.log(`  UTC:   ${triggerTime.toISOString()}`);
  console.log(`  ms:    ${triggerTime.getTime()}`);
  console.log('');
  console.log(`Time until trigger: ${Math.round((triggerTime.getTime() - now.getTime()) / 1000 / 60)} minutes`);
  console.log('='.repeat(60));
}
