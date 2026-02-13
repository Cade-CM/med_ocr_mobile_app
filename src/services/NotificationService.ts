import * as Notifications from 'expo-notifications';
import {Medication, ReminderOffsets, UserPreferences} from '@types';
import {SchedulingService} from './SchedulingService';
import {StorageService} from './StorageService';
import { logger } from '@utils/logger';

// Notification type identifiers
export type NotificationType = 'before' | 'at' | 'after';

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Notification Service - Handles medication reminder notifications using Expo Notifications
 */
export class NotificationService {
  // Default reminder offsets
  private static defaultOffsets: ReminderOffsets = {
    beforeMinutes: 5,
    atTime: true,
    afterMinutes: 5,
  };

  /**
   * Initialize notification service
   */
  static async initialize(): Promise<void> {
    // Request permissions
    await this.requestPermissions();
    // Set up notification response listener for "after" notifications
    this.setupNotificationListener();
  }

  /**
   * Set up listener to handle notification interactions
   */
  private static setupNotificationListener(): void {
    Notifications.addNotificationReceivedListener(async (notification) => {
      const data = notification.request.content.data;
      // Handle "after" type notifications - check if medication was taken
      if (data?.notificationType === 'after') {
        const wasTaken = await this.checkIfMedicationTaken(
          data.medicationId as string,
          new Date(data.scheduledTime as string)
        );
        // If taken, dismiss this notification (it's already displayed but we can track it)
        if (wasTaken) {
          await Notifications.dismissNotificationAsync(notification.request.identifier);
        }
      }
    });
  }

  /**
   * Check if a medication was taken at/around a scheduled time
   */
  private static async checkIfMedicationTaken(
    medicationId: string,
    scheduledTime: Date
  ): Promise<boolean> {
    try {
      const records = await StorageService.getAdherenceRecordsForMedication(medicationId);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      // Check if there's a "taken" record for this medication today around the scheduled time
      return records.some(record => {
        if (record.status !== 'taken') return false;
        const recordDate = new Date(record.scheduledTime);
        recordDate.setHours(0, 0, 0, 0);
        
        // Same day check
        if (recordDate.getTime() !== today.getTime()) return false;
        
        // Check if the scheduled hour/minute match (within 1 hour window)
        const recordScheduledTime = new Date(record.scheduledTime);
        const timeDiff = Math.abs(recordScheduledTime.getTime() - scheduledTime.getTime());
        return timeDiff < 60 * 60 * 1000; // Within 1 hour
      });
    } catch (error) {
      logger.error('Error checking medication status:', error);
      return false;
    }
  }

  /**
   * Request notification permissions
   */
  static async requestPermissions(): Promise<boolean> {
    const {status: existingStatus} = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const {status} = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    return finalStatus === 'granted';
  }

  /**
   * Get reminder offsets from user preferences
   */
  static async getReminderOffsets(): Promise<ReminderOffsets> {
    try {
      const prefs = await StorageService.getUserPreferences();
      return prefs?.reminderOffsets || this.defaultOffsets;
    } catch (error) {
      return this.defaultOffsets;
    }
  }

  /**
   * Calculate notification time with offset
   */
  private static calculateNotificationTime(
    baseHour: number,
    baseMinute: number,
    offsetMinutes: number
  ): { hour: number; minute: number } {
    let totalMinutes = baseHour * 60 + baseMinute + offsetMinutes;
    
    // Handle day wrap-around
    if (totalMinutes < 0) {
      totalMinutes += 24 * 60;
    } else if (totalMinutes >= 24 * 60) {
      totalMinutes -= 24 * 60;
    }
    
    return {
      hour: Math.floor(totalMinutes / 60),
      minute: totalMinutes % 60,
    };
  }

  /**
   * Schedule notifications for a medication with custom reminder offsets
   */
  static async scheduleNotifications(
    medication: Medication,
    offsets?: ReminderOffsets
  ): Promise<void> {
    // Cancel existing notifications for this medication first
    await this.cancelNotifications(medication.id);

    // Get offsets from preferences if not provided
    const reminderOffsets = offsets || await this.getReminderOffsets();

    for (const reminderTime of medication.reminderTimes) {
      const baseHour = reminderTime.getHours();
      const baseMinute = reminderTime.getMinutes();

      // Schedule "before" notification (e.g., 5 minutes before)
      if (reminderOffsets.beforeMinutes > 0) {
        const beforeTime = this.calculateNotificationTime(
          baseHour,
          baseMinute,
          -reminderOffsets.beforeMinutes
        );
        
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Upcoming Medication 💊',
            body: `${medication.drugName} is due in ${reminderOffsets.beforeMinutes} minutes`,
            sound: true,
            data: {
              medicationId: medication.id,
              notificationType: 'before' as NotificationType,
              scheduledTime: reminderTime.toISOString(),
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: beforeTime.hour,
            minute: beforeTime.minute,
          },
        });
      }

      // Schedule "at time" notification
      if (reminderOffsets.atTime) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Medication Reminder 💊',
            body: `Time to take ${medication.drugName} (${medication.dosage})`,
            sound: true,
            data: {
              medicationId: medication.id,
              notificationType: 'at' as NotificationType,
              scheduledTime: reminderTime.toISOString(),
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: baseHour,
            minute: baseMinute,
          },
        });
      }

      // Schedule "after" notification (e.g., 5 minutes after - reminder if not taken)
      if (reminderOffsets.afterMinutes > 0) {
        const afterTime = this.calculateNotificationTime(
          baseHour,
          baseMinute,
          reminderOffsets.afterMinutes
        );
        
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Did you take your medication? 💊',
            body: `Reminder: ${medication.drugName} (${medication.dosage}) was due ${reminderOffsets.afterMinutes} minutes ago`,
            sound: true,
            data: {
              medicationId: medication.id,
              notificationType: 'after' as NotificationType,
              scheduledTime: reminderTime.toISOString(),
            },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: afterTime.hour,
            minute: afterTime.minute,
          },
        });
      }
    }
  }

  /**
   * Schedule notifications for all active medications
   */
  static async scheduleAllMedicationNotifications(): Promise<void> {
    try {
      const medications = await StorageService.getMedications();
      const offsets = await this.getReminderOffsets();
      
      for (const medication of medications) {
        if (medication.isActive !== false && medication.reminderTimes?.length > 0) {
          await this.scheduleNotifications(medication, offsets);
        }
      }
    } catch (error) {
      logger.error('Error scheduling all notifications:', error);
    }
  }

  /**
   * Cancel notifications for a medication
   */
  static async cancelNotifications(medicationId: string): Promise<void> {
    const scheduledNotifications = await Notifications.getAllScheduledNotificationsAsync();
    
    for (const notification of scheduledNotifications) {
      if (notification.content.data?.medicationId === medicationId) {
        await Notifications.cancelScheduledNotificationAsync(notification.identifier);
      }
    }
  }

  /**
   * Cancel all notifications
   */
  static async cancelAllNotifications(): Promise<void> {
    await Notifications.cancelAllScheduledNotificationsAsync();
  }

  /**
   * Display an immediate notification
   */
  static async displayNotification(
    title: string,
    body: string,
  ): Promise<void> {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
      },
      trigger: null, // Show immediately
    });
  }

  /**
   * Get scheduled notifications count
   */
  static async getScheduledNotificationsCount(): Promise<number> {
    const notifications = await Notifications.getAllScheduledNotificationsAsync();
    return notifications.length;
  }
}
