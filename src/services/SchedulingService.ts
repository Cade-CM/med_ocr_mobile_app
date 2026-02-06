import {Medication, ReminderSchedule, UserPreferences} from '@types';
import {addHours, addMinutes, setHours, setMinutes, startOfDay, parseISO, format} from 'date-fns';

/**
 * Medication Scheduling Service
 * Generates personalized reminder schedules based on medication frequency and user preferences
 */
export class SchedulingService {
  /**
   * Convert a time value (Date, string, or other) to "HH:MM" string format
   */
  static timeToString(time: Date | string | any): string {
    if (typeof time === 'string') {
      // Already a string, ensure it's valid
      if (time.includes(':')) {
        return time;
      }
      // Try parsing as ISO date string
      const d = new Date(time);
      if (!isNaN(d.getTime())) {
        return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
      }
      return '08:00'; // Fallback
    } else if (time instanceof Date) {
      return `${time.getHours().toString().padStart(2, '0')}:${time.getMinutes().toString().padStart(2, '0')}`;
    } else if (time && typeof time === 'object') {
      // Try to parse as Date
      const d = new Date(time);
      if (!isNaN(d.getTime())) {
        return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
      }
    }
    return '08:00'; // Fallback
  }

  /**
   * Convert a time value to a Date object for today
   */
  static timeToDate(time: Date | string | any, baseDate: Date = new Date()): Date {
    const timeStr = this.timeToString(time);
    const [hour, minute] = timeStr.split(':').map(Number);
    const result = new Date(baseDate);
    result.setHours(hour, minute, 0, 0);
    return result;
  }

  /**
   * Generate reminder times for a medication based on frequency and user preferences
   */
  static generateReminderSchedule(
    medication: Pick<Medication, 'frequency'>,
    preferences: UserPreferences,
    timesPerDay: number,
  ): Date[] {
    const now = new Date();
    const reminderTimes: Date[] = [];

    // Parse wake and sleep times
    const [wakeHour, wakeMinute] = preferences.wakeTime.split(':').map(Number);
    const [sleepHour, sleepMinute] = preferences.sleepTime.split(':').map(Number);

    // Calculate awake hours
    let awakeMinutes = (sleepHour * 60 + sleepMinute) - (wakeHour * 60 + wakeMinute);
    if (awakeMinutes < 0) {
      awakeMinutes += 24 * 60; // Handle overnight
    }

    if (timesPerDay === 1) {
      // Once daily - schedule at wake time or breakfast
      let reminderTime = setHours(setMinutes(now, wakeMinute), wakeHour);
      
      if (preferences.mealTimes?.breakfast) {
        const [breakfastHour, breakfastMinute] = preferences.mealTimes.breakfast.split(':').map(Number);
        reminderTime = setHours(setMinutes(now, breakfastMinute), breakfastHour);
      }
      
      reminderTimes.push(reminderTime);
    } else if (timesPerDay === 2) {
      // Twice daily - morning and evening
      let morningTime = setHours(setMinutes(now, wakeMinute), wakeHour);
      
      if (preferences.mealTimes?.breakfast) {
        const [breakfastHour, breakfastMinute] = preferences.mealTimes.breakfast.split(':').map(Number);
        morningTime = setHours(setMinutes(now, breakfastMinute), breakfastHour);
      }
      
      reminderTimes.push(morningTime);
      
      // Evening dose - before sleep or at dinner
      let eveningTime = setHours(setMinutes(now, sleepMinute), sleepHour);
      eveningTime = addMinutes(eveningTime, -60); // 1 hour before sleep
      
      if (preferences.mealTimes?.dinner) {
        const [dinnerHour, dinnerMinute] = preferences.mealTimes.dinner.split(':').map(Number);
        eveningTime = setHours(setMinutes(now, dinnerMinute), dinnerHour);
      }
      
      reminderTimes.push(eveningTime);
    } else {
      // Multiple times per day - evenly distribute across awake hours
      const intervalMinutes = Math.floor(awakeMinutes / timesPerDay);
      
      for (let i = 0; i < timesPerDay; i++) {
        const minutesFromWake = intervalMinutes * i;
        let reminderTime = setHours(setMinutes(now, wakeMinute), wakeHour);
        reminderTime = addMinutes(reminderTime, minutesFromWake);
        reminderTimes.push(reminderTime);
      }
    }

    return reminderTimes;
  }

  /**
   * Adjust reminder times based on meal schedule if medication should be taken with food
   */
  static adjustForMeals(
    reminderTimes: (Date | string)[],
    preferences: UserPreferences,
    withFood: boolean,
  ): string[] {
    if (!withFood || !preferences.mealTimes) {
      // Convert to string format if needed
      return reminderTimes.map(t => this.timeToString(t));
    }

    const mealTimes: Date[] = [];
    const now = new Date();

    if (preferences.mealTimes.breakfast) {
      const [hour, minute] = preferences.mealTimes.breakfast.split(':').map(Number);
      mealTimes.push(setHours(setMinutes(now, minute), hour));
    }
    if (preferences.mealTimes.lunch) {
      const [hour, minute] = preferences.mealTimes.lunch.split(':').map(Number);
      mealTimes.push(setHours(setMinutes(now, minute), hour));
    }
    if (preferences.mealTimes.dinner) {
      const [hour, minute] = preferences.mealTimes.dinner.split(':').map(Number);
      mealTimes.push(setHours(setMinutes(now, minute), hour));
    }

    // Match each reminder time to the closest meal time
    return reminderTimes.map(reminderTime => {
      const reminderDate = this.timeToDate(reminderTime);
      let closestMeal = mealTimes[0];
      let minDiff = Math.abs(reminderDate.getTime() - mealTimes[0].getTime());

      for (const mealTime of mealTimes) {
        const diff = Math.abs(reminderDate.getTime() - mealTime.getTime());
        if (diff < minDiff) {
          minDiff = diff;
          closestMeal = mealTime;
        }
      }

      return this.timeToString(closestMeal);
    });
  }

  /**
   * Get next scheduled dose time
   */
  static getNextDoseTime(medication: Medication): Date | null {
    const now = new Date();
    const times = Array.isArray(medication.reminderTimes) ? medication.reminderTimes : [];
    
    // Convert all times to Date objects for today
    const todayTimes = times.map(t => this.timeToDate(t, now));
    
    // Find times that are still upcoming today
    const upcomingTimes = todayTimes.filter(time => time.getTime() > now.getTime());
    
    if (upcomingTimes.length > 0) {
      // Sort and return the earliest upcoming time
      upcomingTimes.sort((a, b) => a.getTime() - b.getTime());
      return upcomingTimes[0];
    }

    // If no upcoming times today, return first time tomorrow
    if (times.length > 0) {
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return this.timeToDate(times[0], tomorrow);
    }

    return null;
  }

  /**
   * Check if a dose is late
   */
  static isDoseLate(scheduledTime: Date, currentTime: Date = new Date()): boolean {
    const diffMinutes = (currentTime.getTime() - scheduledTime.getTime()) / (1000 * 60);
    return diffMinutes > 30; // Consider late if more than 30 minutes past scheduled time
  }

  /**
   * Calculate lateness in minutes
   */
  static calculateLateness(scheduledTime: Date, takenTime: Date): number {
    return Math.floor((takenTime.getTime() - scheduledTime.getTime()) / (1000 * 60));
  }

  /**
   * Get default user preferences
   */
  static getDefaultPreferences(): UserPreferences {
    return {
      wakeTime: '07:00',
      sleepTime: '22:00',
      mealTimes: {
        breakfast: '08:00',
        lunch: '12:00',
        dinner: '18:00',
      },
      notificationEnabled: true,
      notificationSound: true,
      useRFIDConfirmation: false,
      confirmationWindowMinutes: 30,
      // Legacy format (kept for backward compatibility)
      reminderOffsets: {
        beforeMinutes: 5,
        atTime: true,
        afterMinutes: 5,
      },
      // New flexible format: [-5, 0, 5] = 5 min before, at time, 5 min after
      reminderOffsetsMinutes: [-5, 0, 5],
    };
  }

  /**
   * Format time for display (handles both Date objects and string times)
   */
  static formatTime(date: Date | string | any): string {
    if (typeof date === 'string') {
      // String format like "08:00" or "14:30"
      if (date.includes(':')) {
        const [hour, minute] = date.split(':').map(Number);
        const ampm = hour >= 12 ? 'PM' : 'AM';
        const displayHour = hour % 12 || 12;
        return `${displayHour}:${minute.toString().padStart(2, '0')} ${ampm}`;
      }
      // Try parsing as ISO date string
      const d = new Date(date);
      if (!isNaN(d.getTime())) {
        return format(d, 'h:mm a');
      }
      return date; // Return as-is if can't parse
    } else if (date instanceof Date) {
      return format(date, 'h:mm a');
    } else if (date && typeof date === 'object') {
      // Try to parse as Date
      const d = new Date(date);
      if (!isNaN(d.getTime())) {
        return format(d, 'h:mm a');
      }
    }
    return '12:00 PM'; // Fallback
  }

  /**
   * Format time list for display
   */
  static formatTimeList(times: (Date | string)[]): string {
    return times.map(time => this.formatTime(time)).join(', ');
  }
}
