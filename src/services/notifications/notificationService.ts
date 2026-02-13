/**
 * Notification Service - Main entry point for notification functionality
 * 
 * ============================================================================
 * BEST PRACTICE ARCHITECTURE
 * ============================================================================
 * 
 * This service follows the principle of "single source of truth":
 * 
 * - DATABASE (Medication object) = Source of truth for INTENT
 *   - What medications exist, their schedules, reminder offsets
 *   - Whether notifications are enabled per medication
 * 
 * - ASYNC STORAGE = Fast lookup index only
 *   - Maps deterministic notification keys to Expo notification IDs
 *   - Used for cancellation, deduplication, reconciliation
 *   - NOT a second database - does not store schedule "plans"
 * 
 * - IDEMPOTENT SCHEDULING
 *   - Safe to call repeatedly without creating duplicates
 *   - Uses deterministic keys: medId|doseTime|offset
 *   - Checks index before scheduling to avoid duplicates
 * 
 * Usage:
 *   import { NotificationService } from '@services/notifications';
 *   await NotificationService.initialize();
 *   await NotificationService.scheduleAllMedicationNotifications();
 * ============================================================================
 */

import * as Notifications from 'expo-notifications';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { Medication } from '@types';
import { navigateToMedicationConfirmation, isNavigationReady } from '../NavigationService';
import {
  NotificationPermissionStatus,
  SchedulingResult,
  DEFAULT_REMINDER_OFFSETS,
} from './notificationTypes';
import {
  scheduleAllNotifications,
  scheduleMedicationNotifications,
  cancelMedicationNotifications,
  cancelAllNotificationsForDose,
  cancelAllNotifications as cancelAllSchedulerNotifications,
  getScheduledNotificationCount,
  rescheduleMedication,
  reconcileNotifications,
  forceReschedule,
  getSchedulerDebugInfo,
} from './idempotentScheduler';
import {
  clearIndexCache,
  hasTimezoneChanged,
  saveCurrentTimezone,
  needsRefresh,
  generateDoseKey,
} from './notificationIndex';
import { logger } from '@utils/logger';

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

// ============================================================================
// Singleton state
// ============================================================================

let isInitialized = false;
let appStateSubscription: ReturnType<typeof AppState.addEventListener> | null = null;

// ============================================================================
// Permission Management
// ============================================================================

/**
 * Get current notification permission status
 */
export async function getPermissionStatus(): Promise<NotificationPermissionStatus> {
  const { status, canAskAgain } = await Notifications.getPermissionsAsync();
  
  return {
    granted: status === 'granted',
    canAskAgain,
    status: status as 'granted' | 'denied' | 'undetermined',
  };
}

/**
 * Request notification permissions
 * Returns true if granted, false otherwise
 * 
 * On Android 12+, also requests exact alarm permission for precise timing
 */
export async function requestPermissions(): Promise<boolean> {
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  
  if (existingStatus === 'granted') {
    // On Android, also check for scheduling permission (exact alarms)
    if (Platform.OS === 'android') {
      await requestSchedulingPermission();
    }
    return true;
  }
  
  // Request notification permission with iOS-specific options
  const { status } = await Notifications.requestPermissionsAsync({
    ios: {
      allowAlert: true,
      allowBadge: true,
      allowSound: true,
      allowCriticalAlerts: false,
    },
  });
  
  if (__DEV__) {
    logger.debug(`[NotificationService] Permission status: ${status}`);
  }
  
  // On Android, also request scheduling permission for exact alarms
  if (Platform.OS === 'android' && status === 'granted') {
    await requestSchedulingPermission();
  }
  
  return status === 'granted';
}

/**
 * Request exact alarm scheduling permission on Android 12+
 * This is required for notifications to fire at the exact scheduled time
 */
async function requestSchedulingPermission(): Promise<void> {
  try {
    // Check if we can schedule exact alarms
    const settings = await Notifications.getPermissionsAsync();
    
    if (__DEV__) {
      logger.debug('[NotificationService] Scheduling permission check:', settings);
    }

    // On Android 12+, Expo handles this through the manifest permission
    // We added SCHEDULE_EXACT_ALARM in app.json
    // If exact alarms are disabled by user, notifications may be delayed
  } catch (error) {
    logger.error('[NotificationService] Error checking scheduling permission:', error);
  }
}

/**
 * Check if permissions are granted without requesting
 */
export async function hasPermissions(): Promise<boolean> {
  const status = await getPermissionStatus();
  return status.granted;
}

// ============================================================================
// Initialization and Lifecycle
// ============================================================================

/**
 * Set up Android notification channel (required for Android 8+)
 * Channels allow users to control notification behavior per-channel
 * 
 * Using MAX importance for medication reminders to ensure timely delivery
 */
async function setupAndroidNotificationChannel(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('medication-reminders', {
      name: 'Medication Reminders',
      description: 'Time-critical reminders to take your medications',
      importance: Notifications.AndroidImportance.MAX, // MAX for time-critical
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#007AFF',
      sound: 'default',
      enableLights: true,
      enableVibrate: true,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      bypassDnd: false, // Respects Do Not Disturb
      showBadge: true,
    });
    
    if (__DEV__) {
      logger.info('[NotificationService] Android notification channel created with MAX importance');
    }
  }
}

/**
 * Initialize the notification service
 * Should be called once on app startup
 * 
 * This performs:
 * 1. Android notification channel setup
 * 2. Permission request
 * 3. App state listener setup (for foreground refresh)
 * 4. Notification response listener setup
 * 5. Initial reconciliation (ensures index matches Expo state)
 */
export async function initialize(): Promise<boolean> {
  if (isInitialized) {
    if (__DEV__) {
      logger.debug('[NotificationService] Already initialized');
    }
    return true;
  }
  
  try {
    // Set up Android notification channel first (required for Android 8+)
    await setupAndroidNotificationChannel();
    
    // Request permissions
    const granted = await requestPermissions();
    
    if (!granted) {
      if (__DEV__) {
        logger.debug('[NotificationService] Permissions not granted');
      }
      // We still initialize, but scheduling will be skipped
    }
    
    // Set up app state listener for refresh on foreground
    setupAppStateListener();
    
    // Set up notification response listener
    setupNotificationListeners();
    
    // Initial reconciliation - ensures consistency between
    // Expo's scheduled notifications and our index
    if (granted) {
      await reconcileNotifications();
    }
    
    isInitialized = true;

    if (__DEV__) {
      logger.info('[NotificationService] Initialized successfully');
      // List all pending notifications for debugging
      await listPendingNotifications();
    }

    return granted;
  } catch (error) {
    logger.error('[NotificationService] Initialization error:', error);
    return false;
  }
}

/**
 * Clean up notification service (call on logout)
 */
export async function cleanup(): Promise<void> {
  try {
    // Cancel all notifications
    await cancelAllSchedulerNotifications();
    
    // Clear in-memory cache
    clearIndexCache();
    
    // Remove app state listener
    if (appStateSubscription) {
      appStateSubscription.remove();
      appStateSubscription = null;
    }
    
    isInitialized = false;

    if (__DEV__) {
      logger.info('[NotificationService] Cleaned up');
    }
  } catch (error) {
    logger.error('[NotificationService] Cleanup error:', error);
  }
}

/**
 * Set up app state listener for automatic refresh
 */
function setupAppStateListener(): void {
  if (appStateSubscription) {
    appStateSubscription.remove();
  }
  
  appStateSubscription = AppState.addEventListener('change', async (nextState: AppStateStatus) => {
    if (nextState === 'active') {
      // App came to foreground - refresh if needed
      await refreshScheduleIfNeeded();
    }
  });
}

/**
 * Set up notification event listeners
 */
function setupNotificationListeners(): void {
  // Handle notification received while app is foregrounded
  Notifications.addNotificationReceivedListener((notification) => {
    const data = notification.request.content.data;
    if (__DEV__) {
      logger.debug('[NotificationService] === Notification Received ===');
      logger.debug(`  Title: ${notification.request.content.title}`);
      logger.debug(`  Medication: ${data?.medicationName}`);
      logger.debug(`  Type: ${data?.notificationType}`);
      logger.debug(`  Offset: ${data?.offsetMinutes}min`);
      logger.debug(`  Dose Time: ${data?.doseTime}`);
    }
  });
  
  // Handle notification interaction (user tapped)
  Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    if (__DEV__) {
      logger.debug('[NotificationService] === Notification Tapped ===');
      logger.debug('  Data:', JSON.stringify(data, null, 2));
    }

    // Navigate to medication confirmation screen if data is present
    if (data?.medicationId && data?.doseTime) {
      const medicationId = String(data.medicationId);
      const scheduledTime = new Date(data.doseTime as string);

      if (isNavigationReady()) {
        // App is in foreground/background, navigate immediately
        navigateToMedicationConfirmation(medicationId, scheduledTime);
      } else {
        // Navigation not ready - App.tsx handles cold start via getLastNotificationResponseAsync
        if (__DEV__) {
          logger.debug('[NotificationService] Navigation not ready, will be handled on ready');
        }
      }
    }
  });
}

/**
 * Refresh schedule if needed (on timezone change or daily)
 * 
 * Triggers:
 * - Timezone change detected
 * - Daily refresh needed (extends rolling window)
 */
async function refreshScheduleIfNeeded(): Promise<void> {
  try {
    const hasPerms = await hasPermissions();
    if (!hasPerms) {
      return;
    }
    
    // Check if timezone changed - triggers full reschedule
    const tzChanged = await hasTimezoneChanged();
    if (tzChanged) {
      if (__DEV__) {
        logger.info('[NotificationService] Timezone changed, full reschedule');
      }
      await saveCurrentTimezone();
      await forceReschedule();
      return;
    }

    // Check if daily refresh needed
    const refreshNeeded = await needsRefresh();
    if (refreshNeeded) {
      if (__DEV__) {
        logger.info('[NotificationService] Daily refresh needed');
      }
      // Idempotent - only schedules what's missing
      await scheduleAllNotifications();
    }
  } catch (error) {
    logger.error('[NotificationService] Refresh error:', error);
  }
}

// ============================================================================
// Public API - Scheduling
// ============================================================================

/**
 * Schedule notifications for all active medications (idempotent)
 * 
 * Safe to call repeatedly - only schedules missing notifications.
 * Call this after login, on app init, or when any schedule changes.
 */
export async function scheduleAllMedicationNotifications(): Promise<SchedulingResult> {
  const hasPerms = await hasPermissions();
  if (!hasPerms) {
    return {
      success: false,
      scheduledCount: 0,
      cancelledCount: 0,
      errors: ['Notification permissions not granted'],
    };
  }
  
  return scheduleAllNotifications();
}

/**
 * Schedule notifications for a single medication (idempotent)
 * 
 * Call this when a medication is created or updated.
 * The medication object is the source of truth for schedule configuration.
 */
export async function scheduleMedicationReminders(
  medication: Medication
): Promise<SchedulingResult> {
  const hasPerms = await hasPermissions();
  if (!hasPerms) {
    return {
      success: false,
      scheduledCount: 0,
      cancelledCount: 0,
      errors: ['Notification permissions not granted'],
    };
  }
  
  // Medication object is source of truth - no separate config needed
  return scheduleMedicationNotifications(medication);
}

/**
 * Cancel all notifications for a medication
 * Call this when a medication is deleted
 */
export async function cancelMedicationReminders(medicationId: string): Promise<void> {
  await cancelMedicationNotifications(medicationId);
}

/**
 * Cancel ALL notifications for a dose that was taken
 * 
 * Call this when a dose is marked as taken.
 * This cancels all pending notifications (before, at, and after) for that dose.
 * User requested: receive all notifications until confirm is pressed.
 */
export async function onDoseMarkedTaken(
  medicationId: string,
  doseTime: Date
): Promise<void> {
  await cancelAllNotificationsForDose(medicationId, doseTime);
}

// ============================================================================
// Public API - Configuration (Simplified)
// ============================================================================

/**
 * Get the default reminder offsets
 * 
 * Note: Per-medication configuration is now stored on the Medication object
 * itself (reminderOffsetsMinutes, notificationsEnabled, reminderTimezone).
 * This follows the "database is source of truth" principle.
 */
export function getDefaultOffsets(): number[] {
  return [...DEFAULT_REMINDER_OFFSETS];
}

/**
 * Force a complete reschedule of all notifications
 * 
 * Use this after significant changes like:
 * - User changes global reminder settings
 * - Multiple medications changed at once
 * - Debugging/recovery scenarios
 */
export async function forceFullReschedule(): Promise<SchedulingResult> {
  const hasPerms = await hasPermissions();
  if (!hasPerms) {
    return {
      success: false,
      scheduledCount: 0,
      cancelledCount: 0,
      errors: ['Notification permissions not granted'],
    };
  }
  
  return forceReschedule();
}

/**
 * Reschedule notifications for a specific medication
 * 
 * Use this when a medication's schedule or settings change.
 * Cancels existing notifications and creates new ones based on
 * current medication state.
 */
export async function rescheduleMedicationReminders(
  medicationId: string,
  medication?: Medication
): Promise<SchedulingResult> {
  const hasPerms = await hasPermissions();
  if (!hasPerms) {
    return {
      success: false,
      scheduledCount: 0,
      cancelledCount: 0,
      errors: ['Notification permissions not granted'],
    };
  }
  
  return rescheduleMedication(medicationId, medication);
}

// ============================================================================
// Public API - Utilities
// ============================================================================

/**
 * Get count of scheduled notifications
 */
export async function getScheduledCount(): Promise<number> {
  return getScheduledNotificationCount();
}

/**
 * Display an immediate notification (for testing)
 */
export async function displayTestNotification(
  title: string = 'Test Notification',
  body: string = 'This is a test notification'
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
 * Check if the service is initialized
 */
export function isServiceInitialized(): boolean {
  return isInitialized;
}

/**
 * Get debug information about the scheduler state
 */
export async function getDebugInfo() {
  return getSchedulerDebugInfo();
}

/**
 * Check notification timing health and provide recommendations
 * Returns issues that may cause notification delays
 */
export async function checkNotificationHealth(): Promise<{
  healthy: boolean;
  issues: string[];
  recommendations: string[];
}> {
  const issues: string[] = [];
  const recommendations: string[] = [];
  
  // Check permissions
  const permStatus = await getPermissionStatus();
  if (!permStatus.granted) {
    issues.push('Notification permissions not granted');
    recommendations.push('Enable notifications in app settings');
  }
  
  // Android-specific checks
  if (Platform.OS === 'android') {
    // Note: We can't directly check SCHEDULE_EXACT_ALARM status from JS
    // but we can provide guidance
    recommendations.push(
      'For exact timing on Android 12+, go to Settings > Apps > MedBuddy > Alarms & reminders and enable "Allow setting alarms and reminders"'
    );
    recommendations.push(
      'Disable battery optimization: Settings > Apps > MedBuddy > Battery > Unrestricted'
    );
  }
  
  // Check if channel is set up (Android)
  if (Platform.OS === 'android') {
    try {
      const channel = await Notifications.getNotificationChannelAsync('medication-reminders');
      if (!channel) {
        issues.push('Notification channel not created');
      } else if (channel.importance !== Notifications.AndroidImportance.MAX) {
        issues.push('Notification channel importance is not MAX');
        recommendations.push('Notification priority has been lowered by user - reset in Android Settings > Apps > MedBuddy > Notifications');
      }
    } catch (e) {
      // Channel check not supported
    }
  }
  
  return {
    healthy: issues.length === 0,
    issues,
    recommendations: issues.length > 0 ? recommendations : [],
  };
}

/**
 * List all pending notifications with their scheduled times
 * Useful for debugging notification scheduling issues
 */
export async function listPendingNotifications(): Promise<void> {
  try {
    const notifications = await Notifications.getAllScheduledNotificationsAsync();
    
    if (notifications.length === 0) {
      logger.debug('[NotificationService] No notifications currently scheduled');
      return;
    }

    logger.debug(`[NotificationService] === ${notifications.length} Pending Notifications ===`);
    
    // Sort by trigger time
    const sorted = notifications.sort((a, b) => {
      const aTrigger = a.trigger as { type?: string; value?: number } | null;
      const bTrigger = b.trigger as { type?: string; value?: number } | null;
      const aTime = aTrigger?.type === 'date' && aTrigger.value ? new Date(aTrigger.value).getTime() : 0;
      const bTime = bTrigger?.type === 'date' && bTrigger.value ? new Date(bTrigger.value).getTime() : 0;
      return aTime - bTime;
    });
    
    sorted.forEach((notif, index) => {
      const data = notif.content.data;
      const trigger = notif.trigger as { type?: string; value?: number } | null;
      const triggerTime = trigger?.type === 'date' && trigger.value
        ? new Date(trigger.value).toLocaleTimeString()
        : 'unknown';
      const offsetMinutes = data?.offsetMinutes ?? 'n/a';
      const notifType = data?.notificationType ?? 'unknown';

      logger.debug(`  ${index + 1}. ${notif.content.title}`);
      logger.debug(`     Time: ${triggerTime} | Offset: ${offsetMinutes}min | Type: ${notifType}`);
      logger.debug(`     Medication: ${data?.medicationName || 'unknown'}`);
    });

    logger.debug('[NotificationService] === End of pending notifications ===');
  } catch (error) {
    logger.error('[NotificationService] Error listing notifications:', error);
  }
}

// ============================================================================
// Export as default object for backward compatibility
// ============================================================================

export const NotificationService = {
  // Initialization
  initialize,
  cleanup,
  isServiceInitialized,
  
  // Permissions
  getPermissionStatus,
  requestPermissions,
  hasPermissions,
  
  // Scheduling (Idempotent)
  scheduleAllMedicationNotifications,
  scheduleMedicationReminders,
  rescheduleMedicationReminders,
  cancelMedicationReminders,
  onDoseMarkedTaken,
  forceFullReschedule,
  
  // Configuration
  getDefaultOffsets,
  
  // Utilities
  getScheduledCount,
  displayTestNotification,
  getDebugInfo,
  checkNotificationHealth,
  listPendingNotifications,
  
  // Legacy compatibility - map old method names
  scheduleNotifications: scheduleMedicationReminders,
  cancelNotifications: cancelMedicationReminders,
  cancelAllNotifications: cancelAllSchedulerNotifications,
};

export default NotificationService;