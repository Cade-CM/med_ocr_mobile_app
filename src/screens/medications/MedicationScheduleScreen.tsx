import React, {useState, useEffect} from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  Modal,
  FlatList,
  Dimensions,
} from 'react-native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {RootStackParamList, Medication, UserPreferences} from '@types';
import {SchedulingService} from '@services/SchedulingService';
import {OCRService} from '@services/OCRService';
import {StorageService} from '@services/StorageService';
import { NotificationService } from '@services/notifications';
import {MaterialIcons as Icon} from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

type Props = NativeStackScreenProps<RootStackParamList, 'MedicationSchedule'>;

const MedicationScheduleScreen: React.FC<Props> = ({route, navigation}) => {
  const { colors, isDark } = useTheme();
  const {medication, editMode} = route.params;
  
  const [preferences, setPreferences] = useState<UserPreferences>(
    SchedulingService.getDefaultPreferences(),
  );
  
  const [wakeTime, setWakeTime] = useState(preferences.wakeTime);
  const [sleepTime, setSleepTime] = useState(preferences.sleepTime);
  const [withFood, setWithFood] = useState(false);

  const timesPerDay = OCRService.parseFrequencyToTimesPerDay(medication.frequency);
  const generatedTimes = SchedulingService.generateReminderSchedule(
    medication,
    {...preferences, wakeTime, sleepTime},
    timesPerDay,
  );

  // Normalize time to string format "HH:MM"
  const normalizeTime = (time: any): string => {
    if (typeof time === 'string') {
      return time;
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
  };

  // Editable reminder times (initialize from medication or generate new)
  const [reminderTimes, setReminderTimes] = useState<string[]>(() => {
    if (medication.reminderTimes?.length > 0) {
      return medication.reminderTimes.map(normalizeTime);
    }
    return generatedTimes.map(normalizeTime);
  });
  
  // Time picker state
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [editingTimeIndex, setEditingTimeIndex] = useState<number | null>(null);
  const [selectedHour, setSelectedHour] = useState(8); // 1-12
  const [selectedMinute, setSelectedMinute] = useState(0); // 0-59
  const [selectedAmPm, setSelectedAmPm] = useState<'AM' | 'PM'>('AM');

  // Day-of-week selection (0=Sun, 1=Mon, ..., 6=Sat)
  // Default to all days if not set
  const [selectedDays, setSelectedDays] = useState<number[]>(() => {
    if (medication.reminderDays && medication.reminderDays.length > 0) {
      return medication.reminderDays;
    }
    return [0, 1, 2, 3, 4, 5, 6]; // All days by default
  });

  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Toggle a day on/off
  const toggleDay = (dayIndex: number) => {
    setSelectedDays((prev) => {
      if (prev.includes(dayIndex)) {
        // Don't allow removing all days
        if (prev.length === 1) {
          Alert.alert('Cannot Remove', 'At least one day must be selected');
          return prev;
        }
        return prev.filter((d) => d !== dayIndex);
      } else {
        return [...prev, dayIndex].sort();
      }
    });
  };

  // Generate picker options
  const hours12 = Array.from({ length: 12 }, (_, i) => i + 1); // 1-12
  const minutes = Array.from({ length: 60 }, (_, i) => i); // 0-59
  const ampmOptions: ('AM' | 'PM')[] = ['AM', 'PM'];

  // Apply "with food" adjustment
  useEffect(() => {
    if (withFood) {
      const adjusted = SchedulingService.adjustForMeals(reminderTimes, preferences, true);
      setReminderTimes(adjusted);
    }
  }, [withFood]);

  // Format the selected time for display
  const formatSelectedTime = (): string => {
    return `${selectedHour}:${selectedMinute.toString().padStart(2, '0')} ${selectedAmPm}`;
  };

  // Format time string to display format
  const formatTimeDisplay = (time: string): string => {
    if (!time || typeof time !== 'string') {
      return '12:00 PM';
    }
    const parts = time.split(':');
    const hour24 = parseInt(parts[0] || '12', 10);
    const minute = parseInt(parts[1] || '0', 10);
    const ampm = hour24 >= 12 ? 'PM' : 'AM';
    const displayHour = hour24 % 12 || 12;
    return `${displayHour}:${minute.toString().padStart(2, '0')} ${ampm}`;
  };

  // Open picker to edit a time
  const openTimePicker = (index: number) => {
    const currentTime = reminderTimes[index] || '08:00';
    const parts = typeof currentTime === 'string' ? currentTime.split(':') : ['8', '0'];
    const hour24 = parseInt(parts[0] || '8', 10);
    const minute = parseInt(parts[1] || '0', 10);
    const ampm = hour24 >= 12 ? 'PM' : 'AM';
    const hour12 = hour24 % 12 || 12;
    setSelectedHour(hour12);
    setSelectedMinute(minute);
    setSelectedAmPm(ampm as 'AM' | 'PM');
    setEditingTimeIndex(index);
    setShowTimePicker(true);
  };

  // Open picker to add a new time
  const openAddTimePicker = () => {
    setSelectedHour(8);
    setSelectedMinute(0);
    setSelectedAmPm('AM');
    setEditingTimeIndex(null);
    setShowTimePicker(true);
  };

  // Confirm time selection
  const confirmTimeSelection = () => {
    // Convert 12-hour to 24-hour format
    let hour24 = selectedHour;
    if (selectedAmPm === 'PM' && selectedHour !== 12) {
      hour24 = selectedHour + 12;
    } else if (selectedAmPm === 'AM' && selectedHour === 12) {
      hour24 = 0;
    }
    const timeStr = `${hour24.toString().padStart(2, '0')}:${selectedMinute.toString().padStart(2, '0')}`;
    
    if (editingTimeIndex !== null) {
      // Editing existing time
      const updated = [...reminderTimes];
      updated[editingTimeIndex] = timeStr;
      setReminderTimes(updated.sort());
    } else {
      // Adding new time
      if (reminderTimes.includes(timeStr)) {
        Alert.alert('Duplicate Time', 'This time is already in your schedule');
        setShowTimePicker(false);
        return;
      }
      setReminderTimes([...reminderTimes, timeStr].sort());
    }
    setShowTimePicker(false);
  };

  // Remove a reminder time
  const removeTime = (index: number) => {
    if (reminderTimes.length <= 1) {
      Alert.alert('Cannot Remove', 'You need at least one reminder time');
      return;
    }
    setReminderTimes(reminderTimes.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    const finalMedication = {
      ...medication,
      reminderTimes: reminderTimes,
      reminderDays: selectedDays,
      ...(medication.medication_key ? { medication_key: medication.medication_key } : {}),
      ...(medication.id ? { id: medication.id } : {}),
    } as Medication;

    let saveError = null;
    try {
      if (editMode) {
        try {
          await StorageService.updateMedication(finalMedication);
          // Reschedule notifications - cancels old ones first, then schedules new
          await NotificationService.rescheduleMedicationReminders(finalMedication.id, finalMedication);
        } catch (err) {
          try {
            const medsFromBackend = await import('@services/BackendService').then(m => m.fetchMedications());
            const dbMed: any = medsFromBackend.find((m) => String(m.id) === String(medication.id));
            if (dbMed) {
              const mappedMed: Medication = {
                id: String(dbMed.id),
                user_key: dbMed.user_key,
                drugName: dbMed.drug_name || dbMed.drugName || '',
                dosage: dbMed.qty_text || dbMed.dosage || '',
                frequency: dbMed.frequency_text || dbMed.frequency || '',
                strength: dbMed.strength || '',
                instructions: dbMed.instruction || dbMed.instructions || '',
                reminderTimes: reminderTimes,
                reminderDays: selectedDays,
                startDate: new Date(),
                medication_key: dbMed.medication_key,
              };
              await StorageService.saveMedication(mappedMed);
              // Reschedule notifications - cancels old ones first
              await NotificationService.rescheduleMedicationReminders(mappedMed.id, mappedMed);
            } else {
              if (medication) {
                const medToSave = { ...medication, reminderTimes: reminderTimes, reminderDays: selectedDays };
                await StorageService.saveMedication(medToSave);
                // Reschedule notifications
                await NotificationService.rescheduleMedicationReminders(medToSave.id, medToSave as Medication);
              }
            }
          } catch (dbErr) {
            saveError = dbErr;
          }
        }
        // Always navigate to Home after edit
        navigation.reset({
          index: 0,
          routes: [{ name: 'Home' }],
        });
      } else {
        try {
          await StorageService.saveMedication(finalMedication);
          // Schedule notifications for the new medication (no old ones to cancel)
          await NotificationService.scheduleMedicationReminders(finalMedication);
        } catch (err) {
          saveError = err;
        }
        // Always navigate to LinkRFID after save
        navigation.navigate('LinkRFID', {
          medication: finalMedication,
        });
      }
    } catch (error) {
      saveError = error;
    }
    if (saveError) {
      Alert.alert('Warning', `Medication was saved, but there was a problem: ${saveError.message || saveError}`);
    }
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        <Text style={[styles.title, { color: colors.text }]}>
          {editMode ? 'Update Reminder Schedule' : 'Set Reminder Schedule'}
        </Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {editMode 
            ? `Update when you'd like to be reminded to take ${medication.drugName}`
            : `Customize when you'd like to be reminded to take ${medication.drugName}`}
        </Text>

        {/* Medication Summary */}
        <View style={[styles.summaryCard, { backgroundColor: colors.surface }]}>
          <View style={styles.summaryRow}>
            <Icon name="medication" size={24} color={colors.primary} />
            <View style={styles.summaryText}>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Medication</Text>
              <Text style={[styles.summaryValue, { color: colors.text }]}>{medication.drugName}</Text>
            </View>
          </View>
          <View style={styles.summaryRow}>
            <Icon name="local-pharmacy" size={24} color={colors.primary} />
            <View style={styles.summaryText}>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Dosage</Text>
              <Text style={[styles.summaryValue, { color: colors.text }]}>{medication.dosage}</Text>
            </View>
          </View>
          <View style={styles.summaryRow}>
            <Icon name="schedule" size={24} color={colors.primary} />
            <View style={styles.summaryText}>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Frequency</Text>
              <Text style={[styles.summaryValue, { color: colors.text }]}>
                {medication.frequency} ({timesPerDay}x daily)
              </Text>
            </View>
          </View>
        </View>

        {/* Schedule Preferences */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Schedule Preferences</Text>
          
          <View style={[styles.preferenceRow, { backgroundColor: colors.surface }]}>
            <Text style={[styles.preferenceLabel, { color: colors.text }]}>Take with food</Text>
            <Switch
              value={withFood}
              onValueChange={setWithFood}
              trackColor={{false: colors.border, true: colors.primary}}
              thumbColor="white"
            />
          </View>
        </View>

        {/* Reminder Times - Scroll Picker */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Reminder Times</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
            Tap a time to change it, or add new times:
          </Text>
          
          {reminderTimes.map((time, index) => (
            <TouchableOpacity 
              key={index} 
              style={[styles.timeCard, { backgroundColor: colors.surface }]}
              onPress={() => openTimePicker(index)}
            >
              <Icon name="schedule" size={24} color={colors.primary} />
              <Text style={[styles.timeDisplayText, { color: colors.text }]}>
                {formatTimeDisplay(time)}
              </Text>
              <View style={styles.timeCardActions}>
                <Icon name="edit" size={20} color={colors.textSecondary} />
                <TouchableOpacity 
                  style={styles.removeButton}
                  onPress={() => removeTime(index)}
                >
                  <Icon name="remove-circle" size={24} color={colors.error || '#FF3B30'} />
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          ))}
          
          {/* Add New Time Button */}
          <TouchableOpacity 
            style={[styles.addTimeButton, { backgroundColor: colors.surface, borderColor: colors.primary }]}
            onPress={openAddTimePicker}
          >
            <Icon name="add-circle" size={24} color={colors.primary} />
            <Text style={[styles.addTimeButtonText, { color: colors.primary }]}>Add Reminder Time</Text>
          </TouchableOpacity>
        </View>

        {/* Day-of-Week Selection */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Active Days</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
            Select which days this medication should remind you:
          </Text>
          
          <View style={styles.daysContainer}>
            {dayLabels.map((label, index) => {
              const isSelected = selectedDays.includes(index);
              return (
                <TouchableOpacity
                  key={index}
                  style={[
                    styles.dayButton,
                    { 
                      backgroundColor: isSelected ? colors.primary : colors.surface,
                      borderColor: isSelected ? colors.primary : colors.border,
                    }
                  ]}
                  onPress={() => toggleDay(index)}
                >
                  <Text style={[
                    styles.dayButtonText,
                    { color: isSelected ? 'white' : colors.text }
                  ]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          
          {/* Quick select buttons */}
          <View style={styles.quickSelectContainer}>
            <TouchableOpacity
              style={[styles.quickSelectButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => setSelectedDays([0, 1, 2, 3, 4, 5, 6])}
            >
              <Text style={[styles.quickSelectText, { color: colors.primary }]}>Every Day</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickSelectButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => setSelectedDays([1, 2, 3, 4, 5])}
            >
              <Text style={[styles.quickSelectText, { color: colors.primary }]}>Weekdays</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickSelectButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => setSelectedDays([0, 6])}
            >
              <Text style={[styles.quickSelectText, { color: colors.primary }]}>Weekends</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Time Picker Modal */}
        <Modal
          visible={showTimePicker}
          transparent
          animationType="slide"
          onRequestClose={() => setShowTimePicker(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.modalContent, { backgroundColor: colors.surface }]}>
              <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
                <TouchableOpacity onPress={() => setShowTimePicker(false)}>
                  <Text style={[styles.modalCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  {editingTimeIndex !== null ? 'Edit Time' : 'Add Time'}
                </Text>
                <TouchableOpacity onPress={confirmTimeSelection}>
                  <Text style={[styles.modalDoneText, { color: colors.primary }]}>Done</Text>
                </TouchableOpacity>
              </View>
              
              {/* Three Column Time Picker */}
              <View style={styles.threeColumnPicker}>
                {/* Hour Picker (1-12) */}
                <View style={styles.pickerColumn}>
                  <Text style={[styles.pickerColumnLabel, { color: colors.textSecondary }]}>Hour</Text>
                  <FlatList
                    data={hours12}
                    keyExtractor={(item) => `h${item}`}
                    showsVerticalScrollIndicator={false}
                    snapToInterval={50}
                    decelerationRate="fast"
                    contentContainerStyle={styles.columnPickerList}
                    initialScrollIndex={selectedHour - 1}
                    getItemLayout={(_, index) => ({
                      length: 50,
                      offset: 50 * index,
                      index,
                    })}
                    renderItem={({ item: hour }) => (
                      <TouchableOpacity
                        style={[
                          styles.columnPickerItem,
                          selectedHour === hour && { backgroundColor: isDark ? '#1A3A5C' : '#E8F4FF' },
                        ]}
                        onPress={() => setSelectedHour(hour)}
                      >
                        <Text
                          style={[
                            styles.columnPickerItemText,
                            { color: selectedHour === hour ? colors.primary : colors.text },
                            selectedHour === hour && styles.columnPickerItemTextSelected,
                          ]}
                        >
                          {hour}
                        </Text>
                      </TouchableOpacity>
                    )}
                  />
                </View>

                {/* Minute Picker (0-59) */}
                <View style={styles.pickerColumn}>
                  <Text style={[styles.pickerColumnLabel, { color: colors.textSecondary }]}>Min</Text>
                  <FlatList
                    data={minutes}
                    keyExtractor={(item) => `m${item}`}
                    showsVerticalScrollIndicator={false}
                    snapToInterval={50}
                    decelerationRate="fast"
                    contentContainerStyle={styles.columnPickerList}
                    initialScrollIndex={selectedMinute}
                    getItemLayout={(_, index) => ({
                      length: 50,
                      offset: 50 * index,
                      index,
                    })}
                    renderItem={({ item: minute }) => (
                      <TouchableOpacity
                        style={[
                          styles.columnPickerItem,
                          selectedMinute === minute && { backgroundColor: isDark ? '#1A3A5C' : '#E8F4FF' },
                        ]}
                        onPress={() => setSelectedMinute(minute)}
                      >
                        <Text
                          style={[
                            styles.columnPickerItemText,
                            { color: selectedMinute === minute ? colors.primary : colors.text },
                            selectedMinute === minute && styles.columnPickerItemTextSelected,
                          ]}
                        >
                          {minute.toString().padStart(2, '0')}
                        </Text>
                      </TouchableOpacity>
                    )}
                  />
                </View>

                {/* AM/PM Picker */}
                <View style={styles.pickerColumn}>
                  <Text style={[styles.pickerColumnLabel, { color: colors.textSecondary }]}>AM/PM</Text>
                  <FlatList
                    data={ampmOptions}
                    keyExtractor={(item) => item}
                    showsVerticalScrollIndicator={false}
                    snapToInterval={50}
                    decelerationRate="fast"
                    contentContainerStyle={styles.columnPickerList}
                    renderItem={({ item: ampm }) => (
                      <TouchableOpacity
                        style={[
                          styles.columnPickerItem,
                          selectedAmPm === ampm && { backgroundColor: isDark ? '#1A3A5C' : '#E8F4FF' },
                        ]}
                        onPress={() => setSelectedAmPm(ampm)}
                      >
                        <Text
                          style={[
                            styles.columnPickerItemText,
                            { color: selectedAmPm === ampm ? colors.primary : colors.text },
                            selectedAmPm === ampm && styles.columnPickerItemTextSelected,
                          ]}
                        >
                          {ampm}
                        </Text>
                      </TouchableOpacity>
                    )}
                  />
                </View>
              </View>
              
              {/* Selected Time Preview */}
              <View style={[styles.selectedTimePreview, { backgroundColor: isDark ? '#2A2A2A' : '#F5F5F5' }]}>
                <Icon name="notifications-active" size={24} color={colors.primary} />
                <Text style={[styles.selectedTimeText, { color: colors.text }]}>
                  {formatSelectedTime()}
                </Text>
              </View>
            </View>
          </View>
        </Modal>

        {/* Save Button */}
        <TouchableOpacity style={[styles.saveButton, { backgroundColor: colors.primary }]} onPress={handleSave}>
          <Icon name="check" size={24} color="white" />
          <Text style={styles.saveButtonText}>
            {editMode ? 'Update Medication' : 'Save & Set Reminders'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.backButton, { borderColor: colors.primary }]}
          onPress={() => navigation.goBack()}>
          <Text style={[styles.backButtonText, { color: colors.primary }]}>Go Back</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  content: {
    padding: 20,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 20,
  },
  summaryCard: {
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 15,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  summaryText: {
    marginLeft: 15,
    flex: 1,
  },
  summaryLabel: {
    fontSize: 12,
    color: '#666',
    marginBottom: 2,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  section: {
    marginBottom: 25,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 5,
  },
  sectionSubtitle: {
    fontSize: 14,
    color: '#666',
    marginBottom: 15,
  },
  preferenceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 8,
  },
  preferenceLabel: {
    fontSize: 16,
    color: '#333',
  },
  timeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 15,
    borderRadius: 8,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  timeText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginLeft: 15,
  },
  saveButton: {
    backgroundColor: '#007AFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 10,
    marginBottom: 10,
  },
  saveButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  backButton: {
    backgroundColor: 'transparent',
    padding: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#007AFF',
    marginBottom: 30,
  },
  backButtonText: {
    color: '#007AFF',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
  },
  // Time display styles
  timeDisplayText: {
    flex: 1,
    fontSize: 20,
    fontWeight: '600',
    marginLeft: 15,
  },
  timeCardActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  removeButton: {
    padding: 8,
  },
  addTimeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 10,
    borderWidth: 2,
    borderStyle: 'dashed',
    marginTop: 8,
    gap: 8,
  },
  addTimeButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 40,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  modalCancelText: {
    fontSize: 16,
  },
  modalDoneText: {
    fontSize: 16,
    fontWeight: '600',
  },
  pickerContainer: {
    height: 300,
    paddingHorizontal: 20,
  },
  pickerList: {
    paddingVertical: 120,
  },
  pickerItem: {
    height: 60,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    marginVertical: 2,
  },
  pickerItemText: {
    fontSize: 22,
  },
  pickerItemTextSelected: {
    fontWeight: '700',
    fontSize: 26,
  },
  // Three-column time picker styles
  threeColumnPicker: {
    flexDirection: 'row',
    height: 250,
    paddingHorizontal: 10,
  },
  pickerColumn: {
    flex: 1,
    alignItems: 'center',
  },
  pickerColumnLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    marginTop: 8,
  },
  columnPickerList: {
    paddingVertical: 100,
  },
  columnPickerItem: {
    height: 50,
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
    marginVertical: 1,
  },
  columnPickerItemText: {
    fontSize: 20,
  },
  columnPickerItemTextSelected: {
    fontWeight: '700',
    fontSize: 24,
  },
  selectedTimePreview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    marginHorizontal: 20,
    marginTop: 10,
    borderRadius: 12,
    gap: 12,
  },
  selectedTimeText: {
    fontSize: 24,
    fontWeight: '700',
  },
  // Day-of-week picker styles
  daysContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  dayButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
  },
  dayButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  quickSelectContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  quickSelectButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  quickSelectText: {
    fontSize: 12,
    fontWeight: '600',
  },
});

export default MedicationScheduleScreen;
