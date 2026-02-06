import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  Switch,
  Linking,
  Platform,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { UserPreferences, ReminderOffsets, reminderOffsetsToArray, arrayToReminderOffsets } from '@types';
import { StorageService } from '@services/StorageService';
import { SchedulingService } from '@services/SchedulingService';
import { NotificationService, validateOffsets, OFFSET_MIN, OFFSET_MAX } from '@services/notifications';
import { formatOffset } from '../../domain/scheduling';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '@types';
import { useTheme } from '../../context/ThemeContext';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

const ScheduleSettingsScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const { colors, isDark } = useTheme();
  const [preferences, setPreferences] = useState<UserPreferences>(
    SchedulingService.getDefaultPreferences()
  );
  const [newOffsetInput, setNewOffsetInput] = useState('');
  const [permissionGranted, setPermissionGranted] = useState(true);

  useEffect(() => {
    loadPreferences();
    checkPermissions();
  }, []);

  // Recheck permissions when screen comes into focus (after returning from settings)
  useFocusEffect(
    useCallback(() => {
      checkPermissions();
    }, [])
  );

  const loadPreferences = async () => {
    const savedPrefs = await StorageService.getUserPreferences();
    if (savedPrefs) {
      // Migrate legacy format to new format if needed
      if (!savedPrefs.reminderOffsetsMinutes && savedPrefs.reminderOffsets) {
        savedPrefs.reminderOffsetsMinutes = reminderOffsetsToArray(savedPrefs.reminderOffsets);
      }
      setPreferences(savedPrefs);
    }
  };

  const checkPermissions = async () => {
    const status = await NotificationService.getPermissionStatus();
    setPermissionGranted(status.granted);
  };

  const updatePreference = <K extends keyof UserPreferences>(
    key: K,
    value: UserPreferences[K]
  ) => {
    setPreferences((prev) => ({ ...prev, [key]: value }));
  };

  // Get current offsets array (with fallback to legacy format)
  const getCurrentOffsets = (): number[] => {
    if (preferences.reminderOffsetsMinutes && preferences.reminderOffsetsMinutes.length > 0) {
      return preferences.reminderOffsetsMinutes;
    }
    if (preferences.reminderOffsets) {
      return reminderOffsetsToArray(preferences.reminderOffsets);
    }
    return [-5, 0, 5];
  };

  const handleSave = async () => {
    try {
      // Validate offsets
      const offsets = getCurrentOffsets();
      const validation = validateOffsets(offsets);
      if (!validation.valid) {
        Alert.alert('Invalid Offsets', validation.errors.join('\n'));
        return;
      }

      // Sync legacy format for backward compatibility
      const updatedPrefs = {
        ...preferences,
        reminderOffsetsMinutes: offsets,
        reminderOffsets: arrayToReminderOffsets(offsets),
      };

      await StorageService.saveUserPreferences(updatedPrefs);
      // Force full reschedule - offsets changed, so old notifications need to be cleared
      await NotificationService.forceFullReschedule();
      Alert.alert('Success', 'Schedule settings saved successfully!', [
        {
          text: 'OK',
          onPress: () => navigation.goBack(),
        },
      ]);
    } catch (error) {
      Alert.alert('Error', 'Failed to save settings. Please try again.');
    }
  };

  const addOffset = () => {
    const trimmed = newOffsetInput.trim();
    if (!trimmed) return;

    const num = parseInt(trimmed, 10);
    if (isNaN(num)) {
      Alert.alert('Invalid Input', 'Please enter a valid number');
      return;
    }

    if (num < OFFSET_MIN || num > OFFSET_MAX) {
      Alert.alert('Invalid Range', `Offset must be between ${OFFSET_MIN} and ${OFFSET_MAX} minutes`);
      return;
    }

    const currentOffsets = getCurrentOffsets();
    if (currentOffsets.includes(num)) {
      Alert.alert('Duplicate', 'This offset already exists');
      return;
    }

    const newOffsets = [...currentOffsets, num].sort((a, b) => a - b);
    updatePreference('reminderOffsetsMinutes', newOffsets);
    setNewOffsetInput('');
  };

  const removeOffset = (offset: number) => {
    const currentOffsets = getCurrentOffsets();
    if (currentOffsets.length <= 1) {
      Alert.alert('Minimum Required', 'You must have at least one reminder offset');
      return;
    }
    const newOffsets = currentOffsets.filter(o => o !== offset);
    updatePreference('reminderOffsetsMinutes', newOffsets);
  };

  const updateReminderOffset = <K extends keyof ReminderOffsets>(
    key: K,
    value: ReminderOffsets[K]
  ) => {
    const currentOffsets = preferences.reminderOffsets || {
      beforeMinutes: 5,
      atTime: true,
      afterMinutes: 5,
    };
    updatePreference('reminderOffsets', { ...currentOffsets, [key]: value });
  };

  const validateTimeFormat = (time: string) => {
    const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
    return timeRegex.test(time);
  };

  const handleTimeChange = (key: keyof UserPreferences, value: string) => {
    // Allow user to type, validation on save
    updatePreference(key, value);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView style={styles.scrollView}>
        <View style={styles.content}>
          {/* Info Card */}
          <View style={[styles.infoCard, { backgroundColor: isDark ? `${colors.primary}15` : '#E8F4FF' }]}>
            <MaterialIcons name="info-outline" size={24} color={colors.primary} />
            <Text style={[styles.infoText, { color: colors.primary }]}>
              Set your daily schedule to organize medication reminders throughout the day.
              Times should be in 24-hour format (e.g., 14:00 for 2:00 PM).
            </Text>
          </View>

          {/* Daily Schedule Section */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Daily Schedule</Text>

            <View style={[styles.settingRow, { backgroundColor: colors.surface }]}>
              <View style={styles.settingLabel}>
                <View style={[styles.iconCircle, { backgroundColor: isDark ? 'rgba(255, 149, 0, 0.2)' : '#FFF5E6' }]}>
                  <MaterialIcons name="wb-sunny" size={24} color="#FF9500" />
                </View>
                <View style={styles.labelTextContainer}>
                  <Text style={[styles.settingText, { color: colors.text }]}>Wake Time</Text>
                  <Text style={[styles.settingDescription, { color: colors.textSecondary }]}>
                    When you typically wake up
                  </Text>
                </View>
              </View>
              <TextInput
                style={[styles.timeInput, { backgroundColor: colors.inputBackground, color: colors.text }]}
                value={preferences.wakeTime}
                onChangeText={(text) => handleTimeChange('wakeTime', text)}
                placeholder="07:00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
              />
            </View>

            <View style={[styles.settingRow, { backgroundColor: colors.surface }]}>
              <View style={styles.settingLabel}>
                <View style={[styles.iconCircle, { backgroundColor: isDark ? 'rgba(94, 53, 177, 0.2)' : '#F3E8FF' }]}>
                  <MaterialIcons name="nightlight" size={24} color="#5E35B1" />
                </View>
                <View style={styles.labelTextContainer}>
                  <Text style={[styles.settingText, { color: colors.text }]}>Sleep Time</Text>
                  <Text style={[styles.settingDescription, { color: colors.textSecondary }]}>
                    When you typically go to bed
                  </Text>
                </View>
              </View>
              <TextInput
                style={[styles.timeInput, { backgroundColor: colors.inputBackground, color: colors.text }]}
                value={preferences.sleepTime}
                onChangeText={(text) => handleTimeChange('sleepTime', text)}
                placeholder="22:00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
              />
            </View>
          </View>

          {/* Meal Times Section */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Meal Times</Text>
            <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
              Optional: Set meal times if medications need to be taken with food
            </Text>

            <View style={[styles.settingRow, { backgroundColor: colors.surface }]}>
              <View style={styles.settingLabel}>
                <View style={[styles.iconCircle, { backgroundColor: isDark ? 'rgba(255, 107, 107, 0.2)' : '#FFE8E8' }]}>
                  <MaterialIcons name="free-breakfast" size={24} color="#FF6B6B" />
                </View>
                <View style={styles.labelTextContainer}>
                  <Text style={[styles.settingText, { color: colors.text }]}>Breakfast</Text>
                  <Text style={[styles.settingDescription, { color: colors.textSecondary }]}>Morning meal time</Text>
                </View>
              </View>
              <TextInput
                style={[styles.timeInput, { backgroundColor: colors.inputBackground, color: colors.text }]}
                value={preferences.mealTimes?.breakfast || ''}
                onChangeText={(text) =>
                  updatePreference('mealTimes', {
                    ...(preferences.mealTimes || {}),
                    breakfast: text,
                  })
                }
                placeholder="08:00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
              />
            </View>

            <View style={[styles.settingRow, { backgroundColor: colors.surface }]}>
              <View style={styles.settingLabel}>
                <View style={[styles.iconCircle, { backgroundColor: isDark ? 'rgba(78, 205, 196, 0.2)' : '#E8FFF9' }]}>
                  <MaterialIcons name="lunch-dining" size={24} color="#4ECDC4" />
                </View>
                <View style={styles.labelTextContainer}>
                  <Text style={[styles.settingText, { color: colors.text }]}>Lunch</Text>
                  <Text style={[styles.settingDescription, { color: colors.textSecondary }]}>Midday meal time</Text>
                </View>
              </View>
              <TextInput
                style={[styles.timeInput, { backgroundColor: colors.inputBackground, color: colors.text }]}
                value={preferences.mealTimes?.lunch || ''}
                onChangeText={(text) =>
                  updatePreference('mealTimes', {
                    ...(preferences.mealTimes || {}),
                    lunch: text,
                  })
                }
                placeholder="12:00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
              />
            </View>

            <View style={[styles.settingRow, { backgroundColor: colors.surface }]}>
              <View style={styles.settingLabel}>
                <View style={[styles.iconCircle, { backgroundColor: isDark ? 'rgba(255, 179, 71, 0.2)' : '#FFF5E6' }]}>
                  <MaterialIcons name="dinner-dining" size={24} color="#FFB347" />
                </View>
                <View style={styles.labelTextContainer}>
                  <Text style={[styles.settingText, { color: colors.text }]}>Dinner</Text>
                  <Text style={[styles.settingDescription, { color: colors.textSecondary }]}>Evening meal time</Text>
                </View>
              </View>
              <TextInput
                style={[styles.timeInput, { backgroundColor: colors.inputBackground, color: colors.text }]}
                value={preferences.mealTimes?.dinner || ''}
                onChangeText={(text) =>
                  updatePreference('mealTimes', {
                    ...(preferences.mealTimes || {}),
                    dinner: text,
                  })
                }
                placeholder="18:00"
                placeholderTextColor={colors.textSecondary}
                keyboardType="numbers-and-punctuation"
              />
            </View>
          </View>

          {/* Permission Warning */}
          {!permissionGranted && (
            <View style={[styles.warningCard, { backgroundColor: isDark ? 'rgba(255, 59, 48, 0.2)' : '#FFE8E8' }]}>
              <MaterialIcons name="warning" size={24} color="#FF3B30" />
              <View style={styles.warningTextContainer}>
                <Text style={[styles.warningTitle, { color: '#FF3B30' }]}>Notifications Disabled</Text>
                <Text style={[styles.warningText, { color: colors.textSecondary }]}>
                  Enable notifications in your device settings to receive medication reminders.
                </Text>
                <TouchableOpacity
                  style={[styles.openSettingsButton, { backgroundColor: '#FF3B30' }]}
                  onPress={() => {
                    if (Platform.OS === 'ios') {
                      Linking.openURL('app-settings:');
                    } else {
                      Linking.openSettings();
                    }
                  }}
                >
                  <MaterialIcons name="settings" size={18} color="#FFFFFF" />
                  <Text style={styles.openSettingsText}>Open Settings</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Reminder Times Section - Flexible Offsets */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Reminder Notifications</Text>
            <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
              Customize when you receive reminders relative to your scheduled dose time
            </Text>

            {/* Current Offsets as Chips */}
            <View style={styles.offsetChipsContainer}>
              {getCurrentOffsets().map((offset) => (
                <View key={offset} style={[styles.offsetChip, { 
                  backgroundColor: offset === 0 
                    ? (isDark ? 'rgba(0, 122, 255, 0.3)' : '#E8F4FF')
                    : offset < 0 
                      ? (isDark ? 'rgba(52, 199, 89, 0.3)' : '#E8FFE8')
                      : (isDark ? 'rgba(255, 149, 0, 0.3)' : '#FFF5E6'),
                  borderColor: offset === 0 
                    ? colors.primary
                    : offset < 0 
                      ? '#34C759'
                      : '#FF9500',
                }]}>
                  <MaterialIcons 
                    name={offset === 0 ? 'alarm' : offset < 0 ? 'notifications-active' : 'notification-important'} 
                    size={16} 
                    color={offset === 0 ? colors.primary : offset < 0 ? '#34C759' : '#FF9500'} 
                  />
                  <Text style={[styles.offsetChipText, { color: colors.text }]}>
                    {offset === 0 ? 'At time' : offset < 0 ? `${Math.abs(offset)}m before` : `${offset}m after`}
                  </Text>
                  <TouchableOpacity 
                    onPress={() => removeOffset(offset)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <MaterialIcons name="close" size={18} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>

            {/* Add New Offset */}
            <View style={[styles.addOffsetContainer, { backgroundColor: colors.surface }]}>
              <View style={styles.addOffsetInputRow}>
                <TextInput
                  style={[styles.addOffsetInput, { backgroundColor: colors.inputBackground, color: colors.text }]}
                  value={newOffsetInput}
                  onChangeText={setNewOffsetInput}
                  placeholder="e.g., -15, 0, 10"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="numbers-and-punctuation"
                />
                <TouchableOpacity 
                  style={[styles.addOffsetButton, { backgroundColor: colors.primary }]}
                  onPress={addOffset}
                >
                  <MaterialIcons name="add" size={24} color="white" />
                </TouchableOpacity>
              </View>
              <Text style={[styles.addOffsetHint, { color: colors.textSecondary }]}>
                Negative = before dose time, 0 = at dose time, Positive = after (only if not taken)
              </Text>
            </View>

            {/* Quick Add Presets */}
            <View style={styles.presetsContainer}>
              <Text style={[styles.presetsLabel, { color: colors.textSecondary }]}>Quick add:</Text>
              <View style={styles.presetButtonsRow}>
                {[-15, -10, -5, 0, 5, 10, 15].map((offset) => {
                  const currentOffsets = getCurrentOffsets();
                  const isActive = currentOffsets.includes(offset);
                  return (
                    <TouchableOpacity
                      key={offset}
                      style={[
                        styles.presetButton,
                        { 
                          backgroundColor: isActive 
                            ? (isDark ? `${colors.primary}40` : '#E8F4FF')
                            : colors.surface,
                          borderColor: isActive ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => {
                        if (isActive) {
                          removeOffset(offset);
                        } else {
                          const newOffsets = [...currentOffsets, offset].sort((a, b) => a - b);
                          updatePreference('reminderOffsetsMinutes', newOffsets);
                        }
                      }}
                    >
                      <Text style={[
                        styles.presetButtonText, 
                        { color: isActive ? colors.primary : colors.textSecondary }
                      ]}>
                        {offset === 0 ? '0' : offset > 0 ? `+${offset}` : offset}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Reminder Info */}
            <View style={[styles.reminderInfoCard, { backgroundColor: isDark ? 'rgba(52, 199, 89, 0.15)' : '#E8FFE8' }]}>
              <MaterialIcons name="tips-and-updates" size={20} color="#34C759" />
              <Text style={[styles.reminderInfoText, { color: colors.textSecondary }]}>
                Positive offsets (after dose time) are conditional reminders that only appear if you haven't logged your dose yet.
              </Text>
            </View>
          </View>

          {/* Troubleshooting Section */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Troubleshooting</Text>
            <View style={[styles.troubleshootCard, { backgroundColor: isDark ? 'rgba(255, 59, 48, 0.1)' : '#FFF0F0' }]}>
              <MaterialIcons name="build" size={20} color="#FF3B30" />
              <View style={styles.troubleshootTextContainer}>
                <Text style={[styles.troubleshootTitle, { color: colors.text }]}>
                  Duplicate or missing notifications?
                </Text>
                <Text style={[styles.troubleshootDescription, { color: colors.textSecondary }]}>
                  Reset will cancel all scheduled notifications and reschedule them fresh.
                </Text>
              </View>
            </View>
            <TouchableOpacity 
              style={[styles.resetButton, { backgroundColor: isDark ? '#4a1c1c' : '#FFE5E5', borderColor: '#FF3B30' }]}
              onPress={async () => {
                Alert.alert(
                  'Reset Notifications',
                  'This will cancel all scheduled notifications and reschedule them from scratch. Continue?',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    { 
                      text: 'Reset', 
                      style: 'destructive',
                      onPress: async () => {
                        try {
                          await NotificationService.forceFullReschedule();
                          Alert.alert('Success', 'All notifications have been reset and rescheduled.');
                        } catch (error) {
                          Alert.alert('Error', 'Failed to reset notifications. Please try again.');
                        }
                      }
                    },
                  ]
                );
              }}
            >
              <MaterialIcons name="refresh" size={20} color="#FF3B30" />
              <Text style={[styles.resetButtonText, { color: '#FF3B30' }]}>Reset All Notifications</Text>
            </TouchableOpacity>
          </View>

          {/* Time Format Helper */}
          <View style={[styles.helperCard, { backgroundColor: isDark ? 'rgba(255, 149, 0, 0.15)' : '#FFF9E6' }]}>
            <MaterialIcons name="schedule" size={20} color={colors.textSecondary} />
            <View style={styles.helperTextContainer}>
              <Text style={[styles.helperTitle, { color: colors.textSecondary }]}>Time Format Guide</Text>
              <Text style={[styles.helperText, { color: colors.textSecondary }]}>
                Use 24-hour format: 00:00 to 23:59{'\n'}
                Examples: 7:00 AM = 07:00, 2:30 PM = 14:30
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Save Button */}
      <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
        <TouchableOpacity style={[styles.saveButton, { backgroundColor: colors.primary }]} onPress={handleSave}>
          <MaterialIcons name="save" size={24} color="white" />
          <Text style={styles.saveButtonText}>Save Schedule</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 20,
  },
  infoCard: {
    flexDirection: 'row',
    backgroundColor: '#E8F4FF',
    padding: 15,
    borderRadius: 10,
    marginBottom: 25,
  },
  infoText: {
    flex: 1,
    fontSize: 14,
    color: '#007AFF',
    marginLeft: 12,
    lineHeight: 20,
  },
  section: {
    marginBottom: 30,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  sectionSubtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 15,
    fontStyle: 'italic',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 10,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  settingLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  labelTextContainer: {
    flex: 1,
  },
  settingText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 2,
  },
  settingDescription: {
    fontSize: 13,
    color: '#999',
  },
  timeInput: {
    backgroundColor: '#F5F5F5',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 8,
    fontSize: 16,
    color: '#333',
    minWidth: 80,
    textAlign: 'center',
    fontWeight: '600',
  },
  minuteInput: {
    backgroundColor: '#F5F5F5',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    fontSize: 16,
    color: '#333',
    minWidth: 60,
    textAlign: 'center',
    fontWeight: '600',
  },
  reminderInfoCard: {
    flexDirection: 'row',
    padding: 12,
    borderRadius: 10,
    marginTop: 8,
    alignItems: 'flex-start',
  },
  reminderInfoText: {
    flex: 1,
    fontSize: 13,
    marginLeft: 10,
    lineHeight: 18,
  },
  // Offset chips styles
  offsetChipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
    paddingHorizontal: 4,
  },
  offsetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    gap: 6,
  },
  offsetChipText: {
    fontSize: 14,
    fontWeight: '500',
  },
  // Add offset input styles
  addOffsetContainer: {
    marginBottom: 16,
  },
  addOffsetInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 6,
  },
  addOffsetInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
    fontSize: 16,
    fontWeight: '500',
  },
  addOffsetButton: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 10,
  },
  addOffsetHint: {
    fontSize: 12,
    marginLeft: 4,
  },
  // Preset buttons styles
  presetsContainer: {
    marginBottom: 16,
  },
  presetsLabel: {
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 10,
  },
  presetButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  presetButton: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1.5,
  },
  presetButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  // Warning card styles
  warningCard: {
    flexDirection: 'row',
    padding: 14,
    borderRadius: 10,
    marginBottom: 16,
    alignItems: 'flex-start',
    gap: 12,
  },
  warningTextContainer: {
    flex: 1,
  },
  warningTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  warningText: {
    fontSize: 13,
    lineHeight: 18,
  },
  openSettingsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginTop: 10,
    gap: 6,
  },
  openSettingsText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  helperCard: {
    flexDirection: 'row',
    backgroundColor: '#FFF9E6',
    padding: 15,
    borderRadius: 10,
    marginTop: 10,
  },
  helperTextContainer: {
    flex: 1,
    marginLeft: 12,
  },
  helperTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
    marginBottom: 5,
  },
  helperText: {
    fontSize: 13,
    color: '#666',
    lineHeight: 18,
  },
  footer: {
    padding: 20,
    backgroundColor: 'white',
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
  },
  saveButton: {
    backgroundColor: '#007AFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 10,
  },
  saveButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  troubleshootCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
  },
  troubleshootTextContainer: {
    flex: 1,
    marginLeft: 12,
  },
  troubleshootTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  troubleshootDescription: {
    fontSize: 13,
    lineHeight: 18,
  },
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  resetButtonText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
});

export default ScheduleSettingsScreen;
