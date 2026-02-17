import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  Modal,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Medication, UserPreferences } from '@types';
import { StorageService } from '@services/StorageService';
import { SchedulingService } from '@services/SchedulingService';
import { NFCDoseConfirmationService } from '@services/NFCDoseConfirmationService';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '@types';
import { useTheme } from '../../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppData } from '../../context/AppDataContext';
import { logger } from '@utils/logger';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type ViewType = 'daily' | 'weekly' | 'monthly';

const { width } = Dimensions.get('window');
const HOUR_HEIGHT = 60;

const ScheduleCalendarScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { medications: backendMeds } = useAppData();
  const [viewType, setViewType] = useState<ViewType>('daily');
  const [medications, setMedications] = useState<Medication[]>([]);
  const [preferences, setPreferences] = useState<UserPreferences>({
    ...SchedulingService.getDefaultPreferences(),
    use24HourTime: false, // Default to 12-hour time
  });
  const [currentDate, setCurrentDate] = useState(new Date());
  
  // NFC Quick Scan state
  const [isNFCScanning, setIsNFCScanning] = useState(false);
  const [nfcAvailable, setNFCAvailable] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      loadData();
      checkNFCAvailability();
    }, [backendMeds])
  );
  
  const checkNFCAvailability = async () => {
    const status = await NFCDoseConfirmationService.isNFCAvailable();
    setNFCAvailable(status.available && status.enabled);
  };

  const loadData = async () => {
    // Merge backend medications (source of truth for which meds exist)
    // with local storage (source of truth for schedule data like reminderTimes/reminderDays/RFID).
    // Only medications that exist in the backend are shown.
    const localMeds = await StorageService.getMedications();
    const prefs = await StorageService.getUserPreferences();
    if (prefs) {
      setPreferences(prefs);
    }

    // Build a lookup of local meds by stringified id and medication_key
    const localLookup = new Map<string, Medication>();
    for (const lm of localMeds) {
      localLookup.set(String(lm.id), lm);
      if (lm.medication_key) {
        localLookup.set(lm.medication_key, lm);
      }
    }

    // Map backend medications to the frontend Medication shape,
    // merging schedule fields from local storage when available.
    const merged: Medication[] = (backendMeds || []).map((bm: any) => {
      const local = localLookup.get(String(bm.id)) ||
                    (bm.medication_key ? localLookup.get(bm.medication_key) : undefined);
      return {
        id: String(bm.id),
        user_key: bm.user_key,
        medication_key: bm.medication_key ?? undefined,
        drugName: bm.drug_name ?? '',
        strength: bm.strength ?? '',
        dosage: local?.dosage ?? bm.qty_text ?? '',
        frequency: local?.frequency ?? bm.frequency_text ?? '',
        instructions: local?.instructions ?? bm.instruction ?? '',
        startDate: local?.startDate ?? new Date(),
        reminderTimes: local?.reminderTimes ?? [],
        reminderDays: local?.reminderDays ?? undefined,
        rfidTagId: local?.rfidTagId ?? undefined,
        requiresRFIDConfirmation: local?.requiresRFIDConfirmation ?? false,
        isActive: bm.is_active ?? true,
      } as Medication;
    });

    setMedications(merged);
  };

  const handleEditSchedule = () => {
    navigation.navigate('ScheduleSettings');
  };

  const handleQuickNFCScan = async () => {
    // Check if there are any medications with NFC tags
    const nfcMeds = medications.filter(m => m.rfidTagId);
    if (nfcMeds.length === 0) {
      Alert.alert(
        'No NFC Tags Linked',
        'None of your medications have NFC tags linked. Add a tag first from the medication details screen.',
        [{ text: 'OK' }]
      );
      return;
    }
    
    setIsNFCScanning(true);
    
    try {
      // Use quick scan and confirm - scans tag, finds medication, confirms dose
      const result = await NFCDoseConfirmationService.quickScanAndConfirm(
        medications,
        30 // 30 minute window
      );
      
      setIsNFCScanning(false);
      
      if (result.success && result.medication && result.adherenceRecord) {
        Alert.alert(
          'Dose Confirmed!',
          `${result.medication.drugName} dose confirmed via NFC.`,
          [{ text: 'OK' }]
        );
        // Reload data to update UI
        loadData();
      } else {
        // Handle specific errors
        let message = result.errorMessage || 'Failed to confirm dose.';
        let title = 'Scan Failed';
        
        if (result.error === 'WRONG_MEDICATION') {
          title = 'Unknown Tag';
          message = 'This tag is not linked to any of your medications.';
        } else if (result.error === 'SCAN_TIMEOUT') {
          title = 'Scan Timeout';
          message = 'No tag detected. Hold your phone near the NFC tag and try again.';
        } else if (result.error === 'NFC_DISABLED') {
          title = 'NFC Disabled';
          message = 'Please enable NFC in your device settings.';
        }
        
        Alert.alert(title, message, [{ text: 'OK' }]);
      }
    } catch (error) {
      setIsNFCScanning(false);
      Alert.alert('Error', 'An unexpected error occurred. Please try again.');
      logger.error('[Schedule] Quick NFC scan error', error);
    }
  };
  
  const handleCancelNFCScan = async () => {
    await NFCDoseConfirmationService.cancelScan();
    setIsNFCScanning(false);
  };

  const getTimeSlots = () => {
    const slots = [];
    for (let hour = 0; hour < 24; hour++) {
      slots.push(`${hour.toString().padStart(2, '0')}:00`);
    }
    return slots;
  };

  // Format time for display (12-hour or 24-hour based on preferences)
  const formatTimeSlot = (timeSlot: string): string => {
    const hour = parseInt(timeSlot.split(':')[0], 10);
    if (preferences.use24HourTime) {
      return timeSlot;
    }
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 || 12;
    return `${displayHour}:00 ${ampm}`;
  };

  // Go to today
  const goToToday = () => {
    setCurrentDate(new Date());
  };

  const getMedicationsForTime = (timeSlot: string) => {
    const medList = Array.isArray(medications) ? medications : [];
    const slotHour = parseInt(timeSlot.split(':')[0]);
    const currentDayOfWeek = currentDate.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday
    
    return medList.filter((med) => {
      // Check if medication is scheduled for this day of week
      if (med.reminderDays && med.reminderDays.length > 0) {
        if (!med.reminderDays.includes(currentDayOfWeek)) {
          return false; // Not scheduled for this day
        }
      }
      
      const times = Array.isArray(med.reminderTimes) ? med.reminderTimes : [];
      if (times.length === 0) return false;
      
      return times.some((time) => {
        // Handle both string times ("08:00") and Date objects
        let medHour: number;
        if (typeof time === 'string') {
          // String format like "08:00" or "14:30"
          medHour = parseInt(time.split(':')[0], 10);
        } else if (time instanceof Date) {
          medHour = time.getHours();
        } else {
          // Try parsing as Date
          const timeDate = new Date(time);
          if (!isNaN(timeDate.getTime())) {
            medHour = timeDate.getHours();
          } else {
            return false;
          }
        }
        return medHour === slotHour;
      });
    });
  };

  const getDayOfWeek = (date: Date) => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return days[date.getDay()];
  };

  const getMonthName = (date: Date) => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    return months[date.getMonth()];
  };

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    return { daysInMonth, firstDayOfMonth };
  };

  const getMedicationsForDate = (date: Date) => {
    const dayOfWeek = date.getDay(); // 0=Sunday, 1=Monday, ..., 6=Saturday
    
    return medications.filter((med) => {
      // Check if medication is scheduled for this day of week
      if (med.reminderDays && med.reminderDays.length > 0) {
        return med.reminderDays.includes(dayOfWeek);
      }
      // If no reminderDays set, show every day
      return true;
    });
  };

  // Navigate to daily view for a specific date
  const navigateToDailyView = (date: Date) => {
    setCurrentDate(date);
    setViewType('daily');
  };

  const changeDate = (direction: 'prev' | 'next') => {
    const newDate = new Date(currentDate);
    if (viewType === 'daily') {
      newDate.setDate(newDate.getDate() + (direction === 'next' ? 1 : -1));
    } else if (viewType === 'weekly') {
      newDate.setDate(newDate.getDate() + (direction === 'next' ? 7 : -7));
    } else {
      newDate.setMonth(newDate.getMonth() + (direction === 'next' ? 1 : -1));
    }
    setCurrentDate(newDate);
  };

  const renderDailyView = () => {
    const timeSlots = getTimeSlots();
    const wakeHour = parseInt(preferences.wakeTime?.split(':')[0] || '7');
    const sleepHour = parseInt(preferences.sleepTime?.split(':')[0] || '22');

    return (
      <ScrollView style={styles.timelineContainer}>
        <View style={styles.timeline}>
          {timeSlots.map((timeSlot, index) => {
            const hour = parseInt(timeSlot.split(':')[0]);
            const isAwakeHours = hour >= wakeHour && hour <= sleepHour;
            const medsAtTime = getMedicationsForTime(timeSlot);

            return (
              <View key={timeSlot} style={[styles.timeSlotRow, { borderBottomColor: colors.border }]}>
                <View style={styles.timeColumn}>
                  <Text style={[styles.timeText, { color: colors.textSecondary }]}>{formatTimeSlot(timeSlot)}</Text>
                  {!isAwakeHours && (
                    <MaterialIcons name="nightlight" size={16} color={colors.textSecondary} />
                  )}
                </View>
                <View
                  style={[
                    styles.eventColumn,
                    !isAwakeHours && { backgroundColor: isDark ? colors.inputBackground : '#F9F9F9' },
                  ]}
                >
                  {medsAtTime.map((med) => (
                    <TouchableOpacity
                      key={med.id}
                      style={[styles.medicationCard, { backgroundColor: colors.surface }]}
                      onPress={() =>
                        navigation.navigate('MedicationDetails', { medication: med })
                      }
                    >
                      <View style={[styles.medicationIcon, { backgroundColor: isDark ? `${colors.primary}20` : '#E8F4FF' }]}>
                        <MaterialIcons name="medication" size={20} color={colors.primary} />
                      </View>
                      <View style={styles.medicationInfo}>
                        <Text style={[styles.medicationName, { color: colors.text }]}>{med.drugName}</Text>
                        <Text style={[styles.medicationDose, { color: colors.textSecondary }]}>
                          {med.dosage} • {med.frequency}
                        </Text>
                      </View>
                      {med.rfidTagId && (
                        <MaterialIcons name="nfc" size={16} color="#34C759" />
                      )}
                    </TouchableOpacity>
                  ))}
                  {/* Meal Time Indicators */}
                  {preferences.mealTimes?.breakfast === timeSlot && (
                    <View style={[styles.mealIndicator, { backgroundColor: isDark ? 'rgba(255, 107, 107, 0.2)' : '#FFF9E6' }]}>
                      <MaterialIcons name="free-breakfast" size={16} color="#FF6B6B" />
                      <Text style={[styles.mealText, { color: colors.textSecondary }]}>Breakfast</Text>
                    </View>
                  )}
                  {preferences.mealTimes?.lunch === timeSlot && (
                    <View style={[styles.mealIndicator, { backgroundColor: isDark ? 'rgba(78, 205, 196, 0.2)' : '#E6FFF9' }]}>
                      <MaterialIcons name="lunch-dining" size={16} color="#4ECDC4" />
                      <Text style={[styles.mealText, { color: colors.textSecondary }]}>Lunch</Text>
                    </View>
                  )}
                  {preferences.mealTimes?.dinner === timeSlot && (
                    <View style={[styles.mealIndicator, { backgroundColor: isDark ? 'rgba(255, 179, 71, 0.2)' : '#FFF3E6' }]}>
                      <MaterialIcons name="dinner-dining" size={16} color="#FFB347" />
                      <Text style={[styles.mealText, { color: colors.textSecondary }]}>Dinner</Text>
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    );
  };

  const renderWeeklyView = () => {
    const weekDays = [];
    const startOfWeek = new Date(currentDate);
    startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());

    for (let i = 0; i < 7; i++) {
      const day = new Date(startOfWeek);
      day.setDate(startOfWeek.getDate() + i);
      weekDays.push(day);
    }

    return (
      <ScrollView 
        horizontal 
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.weekScrollContent}
        style={styles.weekScrollView}
      >
        {weekDays.map((day, index) => {
          const isToday =
            day.toDateString() === new Date().toDateString();
          const dayMeds = getMedicationsForDate(day);

          return (
            <View
              key={index}
              style={[styles.weekDayCard, { backgroundColor: colors.surface }, isToday && { borderColor: colors.primary, borderWidth: 2 }]}
            >
              <TouchableOpacity 
                style={[styles.weekDayHeader, { borderBottomColor: colors.border }]}
                onPress={() => navigateToDailyView(day)}
              >
                <Text style={[styles.weekDayName, { color: colors.textSecondary }, isToday && { color: colors.primary }]}>
                  {getDayOfWeek(day).substring(0, 3)}
                </Text>
                <Text style={[styles.weekDayDate, { color: colors.text }, isToday && { color: colors.primary }]}>
                  {day.getDate()}
                </Text>
              </TouchableOpacity>
              <ScrollView style={styles.weekDayMeds}>
                {dayMeds.map((med) => (
                  <TouchableOpacity
                    key={med.id}
                    style={[styles.weekMedicationItem, { backgroundColor: isDark ? colors.inputBackground : '#F5F5F5' }]}
                    onPress={() =>
                      navigation.navigate('MedicationDetails', { medication: med })
                    }
                  >
                    <View style={[styles.weekMedIcon, { backgroundColor: isDark ? `${colors.primary}20` : '#E8F4FF' }]}>
                      <MaterialIcons name="medication" size={16} color={colors.primary} />
                    </View>
                    <Text style={[styles.weekMedName, { color: colors.text }]} numberOfLines={2}>
                      {med.drugName}
                    </Text>
                    {Array.isArray(med.reminderTimes) && med.reminderTimes.length > 0 && (
                      <View style={[styles.doseBadge, { backgroundColor: colors.primary }]}>
                        <Text style={styles.doseBadgeText}>
                          {Array.isArray(med.reminderTimes) ? med.reminderTimes.length : 0}x
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          );
        })}
      </ScrollView>
    );
  };

  const renderMonthlyView = () => {
    const { daysInMonth, firstDayOfMonth } = getDaysInMonth(currentDate);
    const weeks = [];
    let days = [];

    // Add empty cells for days before the first day of the month
    for (let i = 0; i < firstDayOfMonth; i++) {
      days.push(null);
    }

    // Add all days of the month
    for (let day = 1; day <= daysInMonth; day++) {
      days.push(day);
      if (Array.isArray(days) && days.length === 7) {
        weeks.push(days);
        days = [];
      }
    }

    // Add remaining days to complete the last week
    if (Array.isArray(days) && days.length > 0) {
      while (Array.isArray(days) && days.length < 7) {
        days.push(null);
      }
      weeks.push(days);
    }

    return (
      <ScrollView>
        <View style={styles.monthGrid}>
          {/* Day headers */}
          <View style={styles.monthDayHeaders}>
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <Text key={day} style={[styles.monthDayHeader, { color: colors.textSecondary }]}>
                {day}
              </Text>
            ))}
          </View>

          {/* Calendar grid */}
          {weeks.map((week, weekIndex) => (
            <View key={weekIndex} style={styles.monthWeekRow}>
              {week.map((day, dayIndex) => {
                if (!day) {
                  return <View key={dayIndex} style={[styles.monthDayCell, { backgroundColor: colors.surface }]} />;
                }

                const date = new Date(
                  currentDate.getFullYear(),
                  currentDate.getMonth(),
                  day
                );
                const isToday = date.toDateString() === new Date().toDateString();
                const dayMeds = getMedicationsForDate(date);

                return (
                  <TouchableOpacity
                    key={dayIndex}
                    style={[
                      styles.monthDayCell,
                      { backgroundColor: colors.surface },
                      isToday && { backgroundColor: isDark ? `${colors.primary}20` : '#E8F4FF', borderWidth: 2, borderColor: colors.primary },
                    ]}
                    onPress={() => {
                      setCurrentDate(date);
                      setViewType('daily');
                    }}
                  >
                    <Text
                      style={[
                        styles.monthDayNumber,
                        { color: colors.text },
                        isToday && { color: colors.primary },
                      ]}
                    >
                      {day}
                    </Text>
                    {Array.isArray(dayMeds) && dayMeds.length > 0 && (
                      <View style={[styles.monthMedIndicator, { backgroundColor: colors.primary }]}>
                        <Text style={styles.monthMedCount}>{Array.isArray(dayMeds) ? dayMeds.length : 0}</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    );
  };

  const getDateRangeText = () => {
    const isToday = currentDate.toDateString() === new Date().toDateString();
    if (viewType === 'daily') {
      const todayLabel = isToday ? ' (Today)' : '';
      return `${getDayOfWeek(currentDate)}, ${getMonthName(currentDate)} ${currentDate.getDate()}, ${currentDate.getFullYear()}${todayLabel}`;
    } else if (viewType === 'weekly') {
      const startOfWeek = new Date(currentDate);
      startOfWeek.setDate(currentDate.getDate() - currentDate.getDay());
      const endOfWeek = new Date(startOfWeek);
      endOfWeek.setDate(startOfWeek.getDate() + 6);
      return `${getMonthName(startOfWeek)} ${startOfWeek.getDate()} - ${getMonthName(endOfWeek)} ${endOfWeek.getDate()}, ${endOfWeek.getFullYear()}`;
    } else {
      return `${getMonthName(currentDate)} ${currentDate.getFullYear()}`;
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Page Header */}
      <View style={[styles.pageHeader, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top }]}>
        <View style={styles.headerPlaceholder} />
        <Text style={[styles.pageHeaderTitle, { color: colors.text }]}>Schedule</Text>
        <View style={styles.headerPlaceholder} />
      </View>
      
      {/* Controls Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.headerTop}>
          <TouchableOpacity
            style={[styles.editScheduleButton, { backgroundColor: isDark ? `${colors.primary}20` : '#E8F4FF' }]}
            onPress={handleEditSchedule}
          >
            <MaterialIcons name="access-time" size={20} color={colors.primary} />
            <Text style={[styles.editScheduleText, { color: colors.primary }]}>Edit Schedule</Text>
          </TouchableOpacity>
        </View>

        {/* View Type Selector */}
        <View style={styles.viewSelector}>
          <TouchableOpacity
            style={[styles.viewButton, { backgroundColor: isDark ? colors.inputBackground : '#F5F5F5' }, viewType === 'daily' && { backgroundColor: colors.primary }]}
            onPress={() => setViewType('daily')}
          >
            <Text
              style={[
                styles.viewButtonText,
                { color: colors.textSecondary },
                viewType === 'daily' && styles.viewButtonTextActive,
              ]}
            >
              Daily
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewButton, { backgroundColor: isDark ? colors.inputBackground : '#F5F5F5' }, viewType === 'weekly' && { backgroundColor: colors.primary }]}
            onPress={() => setViewType('weekly')}
          >
            <Text
              style={[
                styles.viewButtonText,
                { color: colors.textSecondary },
                viewType === 'weekly' && styles.viewButtonTextActive,
              ]}
            >
              Weekly
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewButton, { backgroundColor: isDark ? colors.inputBackground : '#F5F5F5' }, viewType === 'monthly' && { backgroundColor: colors.primary }]}
            onPress={() => setViewType('monthly')}
          >
            <Text
              style={[
                styles.viewButtonText,
                { color: colors.textSecondary },
                viewType === 'monthly' && styles.viewButtonTextActive,
              ]}
            >
              Monthly
            </Text>
          </TouchableOpacity>
        </View>

        {/* Date Navigation */}
        <View style={styles.dateNavigation}>
          <TouchableOpacity
            style={styles.navButton}
            onPress={() => changeDate('prev')}
          >
            <MaterialIcons name="chevron-left" size={28} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={goToToday}>
            <Text style={[styles.dateRangeText, { color: colors.text }]}>{getDateRangeText()}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.navButton}
            onPress={() => changeDate('next')}
          >
            <MaterialIcons name="chevron-right" size={28} color={colors.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Content */}
      {viewType === 'daily' && renderDailyView()}
      {viewType === 'weekly' && renderWeeklyView()}
      {viewType === 'monthly' && renderMonthlyView()}
      
      {/* Quick NFC Scan FAB */}
      {nfcAvailable && medications.some(m => m.rfidTagId) && (
        <TouchableOpacity
          style={[styles.nfcFab, { backgroundColor: colors.primary }]}
          onPress={handleQuickNFCScan}
          activeOpacity={0.8}
        >
          <MaterialIcons name="nfc" size={28} color="#FFFFFF" />
        </TouchableOpacity>
      )}
      
      {/* NFC Scanning Modal */}
      <Modal
        visible={isNFCScanning}
        transparent={true}
        animationType="fade"
        onRequestClose={handleCancelNFCScan}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.nfcScanModal, { backgroundColor: colors.surface }]}>
            <ActivityIndicator size="large" color={colors.primary} />
            <MaterialIcons 
              name="nfc" 
              size={64} 
              color={colors.primary} 
              style={styles.nfcScanIcon} 
            />
            <Text style={[styles.nfcScanTitle, { color: colors.text }]}>
              Scanning for NFC Tag...
            </Text>
            <Text style={[styles.nfcScanSubtitle, { color: colors.textSecondary }]}>
              Hold your phone near the medication's NFC tag
            </Text>
            <TouchableOpacity
              style={[styles.nfcCancelButton, { borderColor: colors.primary }]}
              onPress={handleCancelNFCScan}
            >
              <Text style={[styles.nfcCancelText, { color: colors.primary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerPlaceholder: {
    width: 40,
  },
  pageHeaderTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  header: {
    paddingTop: 15,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 20,
    marginBottom: 15,
  },
  editScheduleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F4FF',
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 20,
  },
  editScheduleText: {
    color: '#007AFF',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 5,
  },
  viewSelector: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    marginBottom: 15,
  },
  viewButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    marginHorizontal: 5,
    borderRadius: 8,
  },
  viewButtonActive: {
    backgroundColor: '#007AFF',
  },
  viewButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
  },
  viewButtonTextActive: {
    color: 'white',
  },
  dateNavigation: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  navButton: {
    padding: 5,
  },
  dateRangeText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
  },
  // Daily View Styles
  timelineContainer: {
    flex: 1,
  },
  timeline: {
    padding: 15,
  },
  timeSlotRow: {
    flexDirection: 'row',
    minHeight: HOUR_HEIGHT,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  timeColumn: {
    width: 70,
    paddingTop: 5,
    paddingRight: 10,
    alignItems: 'flex-end',
  },
  timeText: {
    fontSize: 14,
    color: '#666',
    fontWeight: '500',
  },
  eventColumn: {
    flex: 1,
    paddingLeft: 15,
    paddingVertical: 5,
  },
  sleepHours: {
    backgroundColor: '#F9F9F9',
  },
  medicationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'white',
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  medicationIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#E8F4FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  medicationInfo: {
    flex: 1,
  },
  medicationName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333',
    marginBottom: 2,
  },
  medicationDose: {
    fontSize: 13,
    color: '#666',
  },
  mealIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF9E6',
    padding: 8,
    borderRadius: 8,
    marginTop: 5,
  },
  mealText: {
    fontSize: 13,
    color: '#666',
    marginLeft: 8,
    fontStyle: 'italic',
  },
  // Weekly View Styles
  weekScrollView: {
    flex: 1,
  },
  weekScrollContent: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  weekDayCard: {
    width: width * 0.4, // Show ~2.5 days at a time
    backgroundColor: 'white',
    borderRadius: 10,
    marginHorizontal: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    height: 450,
  },
  todayCard: {
    borderWidth: 2,
    borderColor: '#007AFF',
  },
  weekDayHeader: {
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  weekDayName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#666',
    marginBottom: 4,
  },
  weekDayDate: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
  },
  todayText: {
    color: '#007AFF',
  },
  weekDayMeds: {
    flex: 1,
    padding: 8,
  },
  weekMedicationItem: {
    backgroundColor: '#F5F5F5',
    padding: 10,
    borderRadius: 8,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  weekMedIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E8F4FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  weekMedName: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#333',
  },
  doseBadge: {
    backgroundColor: '#007AFF',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  doseBadgeText: {
    color: 'white',
    fontSize: 11,
    fontWeight: '600',
  },
  // Monthly View Styles
  monthGrid: {
    padding: 15,
  },
  monthDayHeaders: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  monthDayHeader: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: '#666',
  },
  monthWeekRow: {
    flexDirection: 'row',
    marginBottom: 5,
  },
  monthDayCell: {
    flex: 1,
    aspectRatio: 1,
    backgroundColor: 'white',
    marginHorizontal: 2,
    borderRadius: 8,
    padding: 5,
    justifyContent: 'flex-start',
    alignItems: 'center',
  },
  monthTodayCell: {
    backgroundColor: '#E8F4FF',
    borderWidth: 2,
    borderColor: '#007AFF',
  },
  monthDayNumber: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 2,
  },
  monthTodayNumber: {
    color: '#007AFF',
  },
  monthMedIndicator: {
    backgroundColor: '#007AFF',
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  monthMedCount: {
    color: 'white',
    fontSize: 11,
    fontWeight: '600',
  },
  // NFC Quick Scan Styles
  nfcFab: {
    position: 'absolute',
    right: 20,
    bottom: 30,
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  nfcScanModal: {
    width: width * 0.8,
    padding: 30,
    borderRadius: 16,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 10,
  },
  nfcScanIcon: {
    marginVertical: 20,
  },
  nfcScanTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  nfcScanSubtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
  },
  nfcCancelButton: {
    paddingHorizontal: 30,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  nfcCancelText: {
    fontSize: 16,
    fontWeight: '500',
  },
});

export default ScheduleCalendarScreen;
