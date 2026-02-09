/**
 * Notification Time Utilities Tests
 * 
 * These tests verify the correctness of time computation for medication reminders.
 * They specifically test the fixes for the ~4 minute early notification bug.
 * 
 * Key test scenarios:
 * 1. Time parsing from various formats (HH:MM strings, Date objects, ISO strings)
 * 2. Dose date construction with explicit seconds=0, ms=0
 * 3. Trigger date computation with offsets
 * 4. Edge cases: Invalid inputs, DST transitions, timezone handling
 */

import {
  parseTimeToComponents,
  timeToHHMM,
  buildDoseDate,
  buildTriggerDate,
  buildDoseDatesForWindow,
  isValidDate,
  isTriggerTimeValid,
  TimeComponents,
} from '../../src/services/notifications/notificationTime';

describe('Notification Time Utilities', () => {
  // ============================================================================
  // parseTimeToComponents Tests
  // ============================================================================
  
  describe('parseTimeToComponents', () => {
    describe('HH:MM string parsing', () => {
      it('should parse "08:00" correctly', () => {
        const result = parseTimeToComponents('08:00');
        expect(result).toEqual({ hours: 8, minutes: 0 });
      });
      
      it('should parse "14:30" correctly', () => {
        const result = parseTimeToComponents('14:30');
        expect(result).toEqual({ hours: 14, minutes: 30 });
      });
      
      it('should parse "8:00" (single digit hour) correctly', () => {
        const result = parseTimeToComponents('8:00');
        expect(result).toEqual({ hours: 8, minutes: 0 });
      });
      
      it('should parse "00:00" (midnight) correctly', () => {
        const result = parseTimeToComponents('00:00');
        expect(result).toEqual({ hours: 0, minutes: 0 });
      });
      
      it('should parse "23:59" correctly', () => {
        const result = parseTimeToComponents('23:59');
        expect(result).toEqual({ hours: 23, minutes: 59 });
      });
      
      it('should handle leading/trailing whitespace', () => {
        const result = parseTimeToComponents('  08:00  ');
        expect(result).toEqual({ hours: 8, minutes: 0 });
      });
      
      it('should return null for invalid time "25:00"', () => {
        const result = parseTimeToComponents('25:00');
        expect(result).toBeNull();
      });
      
      it('should return null for invalid time "08:60"', () => {
        const result = parseTimeToComponents('08:60');
        expect(result).toBeNull();
      });
      
      it('should return null for malformed string "8am"', () => {
        const result = parseTimeToComponents('8am');
        expect(result).toBeNull();
      });
    });
    
    describe('Date object parsing', () => {
      it('should extract hours and minutes from Date object', () => {
        const date = new Date(2026, 1, 6, 8, 30, 45, 123);
        const result = parseTimeToComponents(date);
        expect(result).toEqual({ hours: 8, minutes: 30 });
      });
      
      it('should return null for Invalid Date', () => {
        const invalidDate = new Date('invalid');
        const result = parseTimeToComponents(invalidDate);
        expect(result).toBeNull();
      });
    });
    
    describe('ISO string parsing', () => {
      it('should parse ISO date string and extract local time', () => {
        // Create a date at 8:00 AM local time
        const localDate = new Date(2026, 1, 6, 8, 0, 0, 0);
        const isoString = localDate.toISOString();
        const result = parseTimeToComponents(isoString);
        
        // Should extract the LOCAL hours, not UTC
        expect(result).toEqual({ hours: 8, minutes: 0 });
      });
    });
    
    describe('null/undefined handling', () => {
      it('should return null for null input', () => {
        const result = parseTimeToComponents(null);
        expect(result).toBeNull();
      });
      
      it('should return null for undefined input', () => {
        const result = parseTimeToComponents(undefined);
        expect(result).toBeNull();
      });
      
      it('should return null for empty string', () => {
        const result = parseTimeToComponents('');
        expect(result).toBeNull();
      });
    });
  });
  
  // ============================================================================
  // timeToHHMM Tests
  // ============================================================================
  
  describe('timeToHHMM', () => {
    it('should convert Date to HH:MM format', () => {
      const date = new Date(2026, 1, 6, 8, 5, 0, 0);
      const result = timeToHHMM(date);
      expect(result).toBe('08:05');
    });
    
    it('should pass through valid HH:MM string', () => {
      const result = timeToHHMM('14:30');
      expect(result).toBe('14:30');
    });
    
    it('should pad single-digit values', () => {
      const date = new Date(2026, 1, 6, 9, 5, 0, 0);
      const result = timeToHHMM(date);
      expect(result).toBe('09:05');
    });
    
    it('should return null for invalid input', () => {
      const result = timeToHHMM('invalid');
      expect(result).toBeNull();
    });
  });
  
  // ============================================================================
  // buildDoseDate Tests  
  // ============================================================================
  
  describe('buildDoseDate', () => {
    it('should build dose date with exact time and seconds=0, ms=0', () => {
      const baseDate = new Date(2026, 1, 6, 15, 45, 30, 500); // Feb 6, 2026, 3:45:30.500 PM
      const result = buildDoseDate(baseDate, '08:00');
      
      expect(result).not.toBeNull();
      expect(result!.getFullYear()).toBe(2026);
      expect(result!.getMonth()).toBe(1); // February (0-indexed)
      expect(result!.getDate()).toBe(6);
      expect(result!.getHours()).toBe(8);
      expect(result!.getMinutes()).toBe(0);
      expect(result!.getSeconds()).toBe(0);
      expect(result!.getMilliseconds()).toBe(0);
    });
    
    it('should accept TimeComponents directly', () => {
      const baseDate = new Date(2026, 1, 6, 0, 0, 0, 0);
      const result = buildDoseDate(baseDate, { hours: 14, minutes: 30 });
      
      expect(result).not.toBeNull();
      expect(result!.getHours()).toBe(14);
      expect(result!.getMinutes()).toBe(30);
      expect(result!.getSeconds()).toBe(0);
      expect(result!.getMilliseconds()).toBe(0);
    });
    
    it('should return null for invalid time string', () => {
      const baseDate = new Date(2026, 1, 6);
      const result = buildDoseDate(baseDate, 'invalid');
      expect(result).toBeNull();
    });
    
    it('should NOT carry over seconds/ms from base date', () => {
      // This tests the root cause of the original bug:
      // If baseDate has seconds=45, the dose time should still have seconds=0
      const baseDate = new Date(2026, 1, 6, 10, 20, 45, 789);
      const result = buildDoseDate(baseDate, '08:00');
      
      expect(result).not.toBeNull();
      expect(result!.getSeconds()).toBe(0);
      expect(result!.getMilliseconds()).toBe(0);
    });
  });
  
  // ============================================================================
  // buildTriggerDate Tests
  // ============================================================================
  
  describe('buildTriggerDate', () => {
    const baseDoseTime = new Date(2026, 1, 6, 8, 0, 0, 0); // Feb 6, 2026, 8:00:00.000 AM
    
    it('should compute trigger for offset 0 (on-time) exactly at dose time', () => {
      const result = buildTriggerDate(baseDoseTime, 0);
      
      expect(result.getTime()).toBe(baseDoseTime.getTime());
      expect(result.getHours()).toBe(8);
      expect(result.getMinutes()).toBe(0);
      expect(result.getSeconds()).toBe(0);
      expect(result.getMilliseconds()).toBe(0);
    });
    
    it('should compute trigger for -5 minute offset (before)', () => {
      const result = buildTriggerDate(baseDoseTime, -5);
      
      expect(result.getHours()).toBe(7);
      expect(result.getMinutes()).toBe(55);
      expect(result.getSeconds()).toBe(0);
      expect(result.getMilliseconds()).toBe(0);
    });
    
    it('should compute trigger for +5 minute offset (after)', () => {
      const result = buildTriggerDate(baseDoseTime, 5);
      
      expect(result.getHours()).toBe(8);
      expect(result.getMinutes()).toBe(5);
      expect(result.getSeconds()).toBe(0);
      expect(result.getMilliseconds()).toBe(0);
    });
    
    it('should compute trigger for large positive offset correctly', () => {
      const result = buildTriggerDate(baseDoseTime, 120); // 2 hours
      
      expect(result.getHours()).toBe(10);
      expect(result.getMinutes()).toBe(0);
    });
    
    it('should compute trigger for large negative offset correctly', () => {
      const result = buildTriggerDate(baseDoseTime, -60); // 1 hour before
      
      expect(result.getHours()).toBe(7);
      expect(result.getMinutes()).toBe(0);
    });
    
    it('should handle offset crossing midnight forward', () => {
      const lateNightDose = new Date(2026, 1, 6, 23, 30, 0, 0); // 11:30 PM
      const result = buildTriggerDate(lateNightDose, 60); // 1 hour later
      
      expect(result.getDate()).toBe(7); // Next day
      expect(result.getHours()).toBe(0);
      expect(result.getMinutes()).toBe(30);
    });
    
    it('should handle offset crossing midnight backward', () => {
      const earlyMorningDose = new Date(2026, 1, 6, 0, 30, 0, 0); // 12:30 AM
      const result = buildTriggerDate(earlyMorningDose, -60); // 1 hour before
      
      expect(result.getDate()).toBe(5); // Previous day
      expect(result.getHours()).toBe(23);
      expect(result.getMinutes()).toBe(30);
    });
  });
  
  // ============================================================================
  // buildDoseDatesForWindow Tests
  // ============================================================================
  
  describe('buildDoseDatesForWindow', () => {
    it('should generate doses for 7 days with single time', () => {
      const baseDate = new Date(2026, 1, 6, 0, 0, 0, 0);
      const result = buildDoseDatesForWindow(baseDate, ['08:00'], 7);
      
      expect(result).toHaveLength(7);
      
      // All doses should be at 8:00 AM
      result.forEach((dose) => {
        expect(dose.getHours()).toBe(8);
        expect(dose.getMinutes()).toBe(0);
        expect(dose.getSeconds()).toBe(0);
        expect(dose.getMilliseconds()).toBe(0);
      });
      
      // Check dates are consecutive
      for (let i = 0; i < 7; i++) {
        expect(result[i].getDate()).toBe(6 + i);
      }
    });
    
    it('should generate doses for multiple times per day', () => {
      const baseDate = new Date(2026, 1, 6, 0, 0, 0, 0);
      const result = buildDoseDatesForWindow(baseDate, ['08:00', '14:00', '20:00'], 3);
      
      expect(result).toHaveLength(9); // 3 times/day * 3 days
      
      // Should be sorted chronologically
      for (let i = 1; i < result.length; i++) {
        expect(result[i].getTime()).toBeGreaterThan(result[i - 1].getTime());
      }
    });
    
    it('should filter by allowed days of week', () => {
      // Feb 6, 2026 is a Friday (day 5)
      const baseDate = new Date(2026, 1, 6, 0, 0, 0, 0);
      
      // Only allow Friday (5) and Saturday (6)
      const result = buildDoseDatesForWindow(baseDate, ['08:00'], 7, [5, 6]);
      
      expect(result).toHaveLength(2); // Only Fri Feb 6 and Sat Feb 7
      
      result.forEach((dose) => {
        const day = dose.getDay();
        expect([5, 6]).toContain(day);
      });
    });
    
    it('should skip invalid time strings', () => {
      const baseDate = new Date(2026, 1, 6, 0, 0, 0, 0);
      const result = buildDoseDatesForWindow(baseDate, ['08:00', 'invalid', '14:00'], 1);
      
      expect(result).toHaveLength(2); // Only valid times
    });
    
    it('should return empty array for no valid times', () => {
      const baseDate = new Date(2026, 1, 6, 0, 0, 0, 0);
      const result = buildDoseDatesForWindow(baseDate, ['invalid', 'also-invalid'], 7);
      
      expect(result).toHaveLength(0);
    });
  });
  
  // ============================================================================
  // Validation Utility Tests
  // ============================================================================
  
  describe('isValidDate', () => {
    it('should return true for valid Date', () => {
      expect(isValidDate(new Date())).toBe(true);
    });
    
    it('should return false for Invalid Date', () => {
      expect(isValidDate(new Date('invalid'))).toBe(false);
    });
    
    it('should return false for non-Date values', () => {
      expect(isValidDate('2026-02-06')).toBe(false);
      expect(isValidDate(1234567890000)).toBe(false);
      expect(isValidDate(null)).toBe(false);
      expect(isValidDate(undefined)).toBe(false);
    });
  });
  
  describe('isTriggerTimeValid', () => {
    it('should return true for future trigger time', () => {
      const futureTime = new Date(Date.now() + 60000); // 1 minute from now
      expect(isTriggerTimeValid(futureTime)).toBe(true);
    });
    
    it('should return true for trigger within grace period', () => {
      const recentPast = new Date(Date.now() - 15000); // 15 seconds ago
      expect(isTriggerTimeValid(recentPast, 30000)).toBe(true);
    });
    
    it('should return false for trigger outside grace period', () => {
      const oldPast = new Date(Date.now() - 60000); // 1 minute ago
      expect(isTriggerTimeValid(oldPast, 30000)).toBe(false);
    });
  });
  
  // ============================================================================
  // Root Cause Regression Tests
  // ============================================================================
  
  describe('Root cause regression tests', () => {
    it('offset 0 trigger should be EXACTLY at dose time, not 4 minutes early', () => {
      // This is the specific bug that was reported
      const doseTime = new Date(2026, 1, 6, 8, 0, 0, 0);
      const triggerTime = buildTriggerDate(doseTime, 0);
      
      const diffMs = Math.abs(triggerTime.getTime() - doseTime.getTime());
      expect(diffMs).toBe(0);
      
      // Explicitly check no time drift
      expect(triggerTime.getHours()).toBe(8);
      expect(triggerTime.getMinutes()).toBe(0);
      expect(triggerTime.getSeconds()).toBe(0);
      expect(triggerTime.getMilliseconds()).toBe(0);
    });
    
    it('dose date construction should never drift from specified time', () => {
      // Build dose for 8:00 AM on a day with arbitrary base time
      const baseDate = new Date(2026, 1, 6, 15, 47, 33, 891);
      const doseDate = buildDoseDate(baseDate, '08:00');
      
      // The dose should be EXACTLY 8:00:00.000
      expect(doseDate!.getHours()).toBe(8);
      expect(doseDate!.getMinutes()).toBe(0);
      expect(doseDate!.getSeconds()).toBe(0);
      expect(doseDate!.getMilliseconds()).toBe(0);
      
      // Apply offset 0
      const triggerTime = buildTriggerDate(doseDate!, 0);
      
      // Still exactly 8:00:00.000
      expect(triggerTime.getHours()).toBe(8);
      expect(triggerTime.getMinutes()).toBe(0);
      expect(triggerTime.getSeconds()).toBe(0);
      expect(triggerTime.getMilliseconds()).toBe(0);
    });
    
    it('-5 offset should be exactly 5 minutes before, not varying', () => {
      const doseTime = new Date(2026, 1, 6, 8, 0, 0, 0);
      const triggerTime = buildTriggerDate(doseTime, -5);
      
      const diffMinutes = (doseTime.getTime() - triggerTime.getTime()) / 1000 / 60;
      expect(diffMinutes).toBe(5);
      expect(triggerTime.getHours()).toBe(7);
      expect(triggerTime.getMinutes()).toBe(55);
    });
    
    it('+5 offset should be exactly 5 minutes after, not varying', () => {
      const doseTime = new Date(2026, 1, 6, 8, 0, 0, 0);
      const triggerTime = buildTriggerDate(doseTime, 5);
      
      const diffMinutes = (triggerTime.getTime() - doseTime.getTime()) / 1000 / 60;
      expect(diffMinutes).toBe(5);
      expect(triggerTime.getHours()).toBe(8);
      expect(triggerTime.getMinutes()).toBe(5);
    });
  });
  
  // ============================================================================
  // DST Transition Tests
  // ============================================================================
  
  describe('DST transition handling', () => {
    // Note: These tests assume America/Chicago timezone
    // DST 2026: Spring forward Mar 8, Fall back Nov 1
    
    it('should handle dose on spring forward day (Mar 8, 2026)', () => {
      // 2:00 AM doesn't exist on spring forward day
      // But 8:00 AM should be fine
      const springForwardDay = new Date(2026, 2, 8, 0, 0, 0, 0); // Mar 8
      const doseDate = buildDoseDate(springForwardDay, '08:00');
      
      expect(doseDate).not.toBeNull();
      expect(doseDate!.getHours()).toBe(8);
      expect(doseDate!.getMinutes()).toBe(0);
    });
    
    it('should handle dose on fall back day (Nov 1, 2026)', () => {
      // 1:00-2:00 AM happens twice on fall back day
      // But 8:00 AM should be unambiguous
      const fallBackDay = new Date(2026, 10, 1, 0, 0, 0, 0); // Nov 1
      const doseDate = buildDoseDate(fallBackDay, '08:00');
      
      expect(doseDate).not.toBeNull();
      expect(doseDate!.getHours()).toBe(8);
      expect(doseDate!.getMinutes()).toBe(0);
    });
    
    it('should maintain correct offset across DST boundary', () => {
      // Day before spring forward
      const beforeDST = new Date(2026, 2, 7, 8, 0, 0, 0);
      // Day of spring forward
      const onDST = new Date(2026, 2, 8, 8, 0, 0, 0);
      
      const triggerBefore = buildTriggerDate(beforeDST, -5);
      const triggerOn = buildTriggerDate(onDST, -5);
      
      // Both should be 5 minutes before their respective dose times
      expect(triggerBefore.getHours()).toBe(7);
      expect(triggerBefore.getMinutes()).toBe(55);
      
      expect(triggerOn.getHours()).toBe(7);
      expect(triggerOn.getMinutes()).toBe(55);
    });
  });
});
