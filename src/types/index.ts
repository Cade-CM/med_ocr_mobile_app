/**
 * Type definitions for the Medication Adherence App
 */

/**
 * Medication record
 */
export interface Medication {
  id: string;
  medication_key?: string; // Backend-generated unique key
  user_key: string;
  patientName?: string;
  drugName: string;
  strength?: string;
  dosage: string;
  frequency: string;
  duration?: string;
  instructions?: string;
  additionalInstructions?: string;
  rxNumber?: string;
  quantity?: string;
  refills?: string;
  refillsBeforeDate?: string;
  pharmacy?: string;
  pharmacyPhone?: string;
  prescriber?: string; // Prescribing doctor
  /** 
   * Reminder times as strings in "HH:MM" format or Date objects.
   * Strings preferred for new code.
   */
  reminderTimes: (string | Date)[];
  startDate: Date;
  endDate?: Date;
  capturedImageUri?: string;
  rawOcrText?: string;
  rfidTagId?: string; // RFID tag linked to this medication
  requiresRFIDConfirmation?: boolean; // Whether RFID scan is required
  isActive?: boolean; // Whether medication is currently active
  createdAt?: Date;
  updatedAt?: Date;
  /** 
   * Per-medication reminder offsets (minutes from dose time).
   * If not set, uses global user preferences.
   * Negative = before, 0 = at time, positive = after (conditional).
   */
  reminderOffsetsMinutes?: number[];
  /** Timezone when reminders were configured (IANA format) */
  reminderTimezone?: string;
  /** Whether notifications are enabled for this medication */
  notificationsEnabled?: boolean;
  /**
   * Days of the week when reminders are active.
   * Array of numbers 0-6 (0=Sunday, 1=Monday, ..., 6=Saturday).
   * If not set or empty, reminders are active every day.
   */
  reminderDays?: number[];
}

/**
 * Parsed data from OCR
 */
export interface ParsedMedicationData {
  patientName?: string;
  drugName?: string;
  strength?: string;
  dosage?: string;
  frequency?: string;
  duration?: string;
  instructions?: string;
  additionalInstructions?: string;
  rxNumber?: string;
  quantity?: string | number;
  refills?: string | number;
  refillsBeforeDate?: string;
  fillDate?: string;
  expirationDate?: string;
  pharmacy?: string;
  pharmacyPhone?: string;
  prescriber?: string;
  confidence: number;
}

/**
 * Adherence tracking record
 */
export interface AdherenceRecord {
  id: string;
  medicationId: string;
  scheduledTime: Date;
  takenTime?: Date;
  confirmedTime?: Date; // When user confirmed they took it
  status: 'taken' | 'missed' | 'skipped' | 'pending';
  confirmationMethod?: 'rfid' | 'manual' | 'skipped'; // How it was confirmed
  rfidTagId?: string; // RFID tag scanned for confirmation
  isOnTime?: boolean; // Within acceptable time window
  lateness?: number; // in minutes
  notes?: string;
}

/**
 * Custom reminder offset configuration (legacy - for simple before/at/after)
 * @deprecated Use reminderOffsetsMinutes array instead for flexible configuration
 */
export interface ReminderOffsets {
  beforeMinutes: number;  // Minutes before scheduled time (e.g., 5)
  atTime: boolean;        // Notify at exact scheduled time
  afterMinutes: number;   // Minutes after if not taken (e.g., 5)
}

/**
 * Convert legacy ReminderOffsets to array of minutes
 */
export function reminderOffsetsToArray(offsets: ReminderOffsets): number[] {
  const result: number[] = [];
  if (offsets.beforeMinutes > 0) {
    result.push(-offsets.beforeMinutes);
  }
  if (offsets.atTime) {
    result.push(0);
  }
  if (offsets.afterMinutes > 0) {
    result.push(offsets.afterMinutes);
  }
  return result;
}

/**
 * Convert array of minutes to legacy ReminderOffsets
 */
export function arrayToReminderOffsets(minutes: number[]): ReminderOffsets {
  const beforeMinutes = minutes.filter(m => m < 0).map(m => Math.abs(m))[0] || 0;
  const atTime = minutes.includes(0);
  const afterMinutes = minutes.filter(m => m > 0)[0] || 0;
  return { beforeMinutes, atTime, afterMinutes };
}

/**
 * User preferences
 */
export interface UserPreferences {
  wakeTime: string;
  sleepTime: string;
  mealTimes?: {
    breakfast?: string;
    lunch?: string;
    dinner?: string;
  };
  notificationEnabled: boolean;
  notificationSound: boolean;
  notificationsEnabled?: boolean;
  soundEnabled?: boolean;
  vibrationEnabled?: boolean;
  reminderAdvanceMinutes?: number;
  theme?: 'light' | 'dark' | 'auto';
  language?: string;
  useRFIDConfirmation?: boolean; // Enable RFID confirmation mode
  confirmationWindowMinutes?: number; // Time window for "on-time" (default: 30)
  reminderOffsets?: ReminderOffsets; // Legacy: Custom reminder timing offsets
  /** 
   * Flexible reminder offsets as array of minutes.
   * Negative = before, 0 = at time, positive = after (conditional).
   * Example: [-15, -5, 0, 5, 10]
   */
  reminderOffsetsMinutes?: number[];
  /** Use 24-hour time format (default: false for 12-hour) */
  use24HourTime?: boolean;
}

/**
 * Reminder schedule interface
 */
export interface ReminderSchedule {
  times: Date[];
  frequency: string;
}

/**
 * Patient statistics
 */
export interface PatientStats {
  totalMedications: number;
  adherencePercentage: number;
  currentStreak: number;
  longestStreak: number;
  missedDoses: number;
  onTimeDoses: number;
}

/**
 * Navigation stack parameter list
 */
export type RootStackParamList = {
  Login: undefined;
  SignUp: undefined;
  ProfileSetup: {
    email: string;
    authMethod: 'email' | 'google' | 'apple';
  };
  Home: undefined;
  HomeTab: undefined;
  PetTab: undefined;
  SettingsTab: undefined;
  LabelCapture: undefined;
  LiveScanner: undefined;
  MedicationReview: {
    imageUri: string;
    rawOcrText?: string;
    parsedData?: ParsedMedicationData;
    editMode?: boolean;
    existingMedication?: Medication;
  };
  MedicationSchedule: {
    medication: Omit<Medication, 'reminderTimes'>;
    editMode?: boolean;
  };
  MedicationDetails: {
    medication: Medication;
  };
  LinkRFID: {
    medication: Medication;
  };
  ScheduleCalendar: undefined;
  ScheduleSettings: undefined;
  PetHome: undefined;
  PetSetup: undefined;
  GroupManagement: undefined;
  GroupPetField: { groupId?: string } | undefined;
  MedicationConfirmation: {
    medicationId: string;
    scheduledTime: Date;
    requiresRFIDConfirmation?: boolean;
    rfidTagId?: string;
  };
  AdherenceHistory: {
    medicationId: string;
  };
  EditProfileScreen: undefined;
  SettingsDetail: undefined;
  ChangePasswordScreen: undefined;
  AsyncStorageDebugScreen: undefined;
  TileDevScreen: undefined;
  ThemeSettings: undefined;
  ProfileTab: undefined;
};
