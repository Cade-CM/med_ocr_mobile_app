import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  Linking,
  ScrollView,
  Alert,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

const FIRST_LAUNCH_KEY = 'medbuddy_first_launch_complete';

interface NotificationSetupScreenProps {
  onComplete: () => void;
}

interface PermissionStep {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'granted' | 'denied' | 'optional';
  action: () => Promise<void>;
  isOptional?: boolean;
}

/**
 * Check if this is the first app launch
 */
export async function isFirstLaunch(): Promise<boolean> {
  const completed = await AsyncStorage.getItem(FIRST_LAUNCH_KEY);
  return completed !== 'true';
}

/**
 * Mark first launch setup as complete
 */
export async function markFirstLaunchComplete(): Promise<void> {
  await AsyncStorage.setItem(FIRST_LAUNCH_KEY, 'true');
}

const NotificationSetupScreen: React.FC<NotificationSetupScreenProps> = ({ onComplete }) => {
  const { colors, isDark } = useTheme();
  const [notificationStatus, setNotificationStatus] = useState<'pending' | 'granted' | 'denied'>('pending');
  const [steps, setSteps] = useState<PermissionStep[]>([]);

  useEffect(() => {
    checkCurrentPermissions();
  }, []);

  const checkCurrentPermissions = async () => {
    // Check notification permission
    const { status } = await Notifications.getPermissionsAsync();
    const notifStatus = status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'pending';
    setNotificationStatus(notifStatus);

    // Build steps based on platform
    const newSteps: PermissionStep[] = [
      {
        id: 'notifications',
        title: 'Notification Permission',
        description: 'Required to send medication reminders',
        status: notifStatus,
        action: requestNotificationPermission,
      },
    ];

    // Android-specific steps
    if (Platform.OS === 'android') {
      newSteps.push({
        id: 'exact_alarms',
        title: 'Exact Alarms',
        description: 'Ensures reminders arrive at the exact scheduled time',
        status: 'optional',
        action: openExactAlarmSettings,
        isOptional: true,
      });

      newSteps.push({
        id: 'battery',
        title: 'Battery Optimization',
        description: 'Prevents Android from delaying background notifications',
        status: 'optional',
        action: openBatterySettings,
        isOptional: true,
      });
    }

    setSteps(newSteps);
  };

  const requestNotificationPermission = async () => {
    const { status } = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });

    const newStatus = status === 'granted' ? 'granted' : 'denied';
    setNotificationStatus(newStatus);

    // Update steps
    setSteps(prev => prev.map(step => 
      step.id === 'notifications' 
        ? { ...step, status: newStatus }
        : step
    ));

    if (status === 'denied') {
      Alert.alert(
        'Permission Denied',
        'You can enable notifications later in Settings → Apps → MedBuddy → Notifications',
        [
          { text: 'OK' },
          { 
            text: 'Open Settings', 
            onPress: () => {
              if (Platform.OS === 'ios') {
                Linking.openURL('app-settings:');
              } else {
                Linking.openSettings();
              }
            }
          },
        ]
      );
    }
  };

  const openExactAlarmSettings = async () => {
    try {
      // On Android 12+, open the alarms & reminders settings
      // Note: This specific intent may not work on all devices
      if (Platform.OS === 'android') {
        // Try to open app-specific settings where this can be found
        await Linking.openSettings();
        Alert.alert(
          'Enable Exact Alarms',
          'Look for "Alarms & reminders" and enable "Allow setting alarms" for precise medication timing.',
          [{ text: 'OK' }]
        );
      }
    } catch (error) {
      logger.error('Error opening alarm settings:', error);
    }
  };

  const openBatterySettings = async () => {
    try {
      if (Platform.OS === 'android') {
        await Linking.openSettings();
        Alert.alert(
          'Disable Battery Optimization',
          'Go to Battery → Set to "Unrestricted" to prevent Android from delaying notifications when the app is in the background.',
          [{ text: 'OK' }]
        );
      }
    } catch (error) {
      logger.error('Error opening battery settings:', error);
    }
  };

  const handleComplete = async () => {
    await markFirstLaunchComplete();
    onComplete();
  };

  const canContinue = notificationStatus === 'granted' || notificationStatus === 'denied';

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'granted':
        return <MaterialIcons name="check-circle" size={24} color="#4CAF50" />;
      case 'denied':
        return <MaterialIcons name="cancel" size={24} color="#F44336" />;
      case 'optional':
        return <MaterialIcons name="info" size={24} color={colors.textSecondary} />;
      default:
        return <MaterialIcons name="radio-button-unchecked" size={24} color={colors.textSecondary} />;
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <MaterialIcons name="notifications-active" size={64} color={colors.primary} />
          <Text style={[styles.title, { color: colors.text }]}>
            Set Up Notifications
          </Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            MedBuddy needs permission to send you medication reminders. We'll guide you through the setup.
          </Text>
        </View>

        <View style={styles.stepsContainer}>
          {steps.map((step, index) => (
            <TouchableOpacity
              key={step.id}
              style={[
                styles.stepCard,
                {
                  backgroundColor: isDark ? '#2C2C2C' : '#F5F5F5',
                  borderColor: step.status === 'granted' ? '#4CAF50' : 'transparent',
                  borderWidth: step.status === 'granted' ? 2 : 0,
                },
              ]}
              onPress={step.action}
              disabled={step.status === 'granted'}
            >
              <View style={styles.stepHeader}>
                <View style={styles.stepNumber}>
                  <Text style={[styles.stepNumberText, { color: colors.primary }]}>
                    {index + 1}
                  </Text>
                </View>
                <View style={styles.stepInfo}>
                  <View style={styles.stepTitleRow}>
                    <Text style={[styles.stepTitle, { color: colors.text }]}>
                      {step.title}
                    </Text>
                    {step.isOptional && (
                      <Text style={[styles.optionalBadge, { color: colors.textSecondary }]}>
                        Optional
                      </Text>
                    )}
                  </View>
                  <Text style={[styles.stepDescription, { color: colors.textSecondary }]}>
                    {step.description}
                  </Text>
                </View>
                {getStatusIcon(step.status)}
              </View>
              
              {step.status !== 'granted' && (
                <TouchableOpacity
                  style={[styles.actionButton, { backgroundColor: colors.primary }]}
                  onPress={step.action}
                >
                  <Text style={styles.actionButtonText}>
                    {step.id === 'notifications' ? 'Enable' : 'Open Settings'}
                  </Text>
                  <MaterialIcons name="arrow-forward" size={16} color="#FFFFFF" />
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          ))}
        </View>

        {Platform.OS === 'android' && (
          <View style={styles.tipContainer}>
            <MaterialIcons name="lightbulb" size={20} color="#FFC107" />
            <Text style={[styles.tipText, { color: colors.textSecondary }]}>
              Tip: For the most reliable reminders, enable both exact alarms and disable battery optimization.
            </Text>
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: isDark ? '#333' : '#E0E0E0' }]}>
        <TouchableOpacity
          style={[
            styles.continueButton,
            { backgroundColor: canContinue ? colors.primary : colors.border },
          ]}
          onPress={handleComplete}
        >
          <Text style={[styles.continueButtonText, { opacity: canContinue ? 1 : 0.5 }]}>
            {notificationStatus === 'granted' ? 'Continue to Login' : 'Skip for Now'}
          </Text>
        </TouchableOpacity>
        
        {notificationStatus === 'denied' && (
          <Text style={[styles.skipNote, { color: colors.textSecondary }]}>
            You can enable notifications later in Settings
          </Text>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    padding: 24,
    paddingBottom: 100,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
    paddingTop: 40,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    marginTop: 16,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 16,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 22,
    paddingHorizontal: 16,
  },
  stepsContainer: {
    gap: 16,
  },
  stepCard: {
    borderRadius: 12,
    padding: 16,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0, 122, 255, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  stepNumberText: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  stepInfo: {
    flex: 1,
  },
  stepTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  optionalBadge: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  stepDescription: {
    fontSize: 14,
    marginTop: 4,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 12,
    gap: 8,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  tipContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 16,
    backgroundColor: 'rgba(255, 193, 7, 0.1)',
    borderRadius: 8,
    marginTop: 24,
    gap: 12,
  },
  tipText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 24,
    paddingBottom: 40,
    borderTopWidth: 1,
  },
  continueButton: {
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  continueButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  skipNote: {
    textAlign: 'center',
    marginTop: 12,
    fontSize: 14,
  },
});

export default NotificationSetupScreen;
