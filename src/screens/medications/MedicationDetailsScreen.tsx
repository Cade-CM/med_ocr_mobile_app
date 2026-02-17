import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {RootStackParamList, Medication} from '@types';
import { deleteMedication } from '@services/BackendService';
import { StorageService } from '@services/StorageService';
import { NotificationService } from '@services/notifications';
import {SchedulingService} from '@services/SchedulingService';
import {MaterialIcons as Icon} from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useFocusEffect } from '@react-navigation/native';
import { logger } from '@utils/logger';

type Props = NativeStackScreenProps<RootStackParamList, 'MedicationDetails'>;

const MedicationDetailsScreen: React.FC<Props> = ({route, navigation}) => {
  const { colors, isDark } = useTheme();
  const {medication: initialMedication} = route.params;
  
  // State to hold the freshest medication data
  const [medication, setMedication] = useState<Medication>(initialMedication);

  // Reload medication data from storage when screen is focused
  useFocusEffect(
    useCallback(() => {
      const refreshMedication = async () => {
        try {
          const medications = await StorageService.getMedications();
          // Use string comparison to handle numeric vs string ID mismatch
          const initialId = String(initialMedication.id);
          const initialMedKey = (initialMedication as any).medication_key;
          const fresh = medications.find(
            (m) => String(m.id) === initialId || 
                   (initialMedKey && m.medication_key === initialMedKey)
          );
          if (fresh) {
            setMedication(fresh);
          }
        } catch (error) {
          logger.error('Error refreshing medication', error);
        }
      };
      refreshMedication();
    }, [initialMedication.id])
  );

  // Allow access to backend-style snake_case fields
  const raw = medication as any;

  // Normalized display fields so we handle BOTH backend rows and app-shaped meds
  const name: string = medication.drugName ?? raw.drug_name ?? 'Medication';
  const strength: string = medication.strength ?? raw.strength ?? '';
  const dosage: string = medication.dosage ?? raw.dosage ?? raw.qty_text ?? '';
  const frequency: string = medication.frequency ?? raw.frequency ?? raw.frequency_text ?? '';
  const instructions: string = medication.instructions ?? raw.instructions ?? raw.instruction ?? '';
  const rfidTagId: string = medication.rfidTagId ?? raw.rfid_tag_id ?? '';
  const quantity: string = medication.quantity ?? raw.quantity ?? raw.qty ?? raw.qty_text ?? '';
  const refills: string = medication.refills ?? raw.refills ?? raw.refills_text ?? '';
  const isActive: boolean = medication.isActive ?? raw.isActive ?? raw.is_active ?? true;
  const createdAt: Date | undefined = medication.createdAt ?? (raw.created_at ? new Date(raw.created_at) : undefined);
  const updatedAt: Date | undefined = medication.updatedAt ?? (raw.updated_at ? new Date(raw.updated_at) : undefined);
  const medicationKey: string = medication.medication_key ?? raw.medication_key ?? '';
  const userKey: string = medication.user_key ?? raw.user_key ?? '';
  // Normalize reminderTimes (it might not exist on raw backend rows)
  // Can be string[] or Date[] - SchedulingService.formatTime handles both
  const reminderTimes: (Date | string)[] = Array.isArray(raw.reminderTimes)
    ? raw.reminderTimes
    : [];

  const nextDose = SchedulingService.getNextDoseTime({
    ...medication,
    reminderTimes,
  });

  const handleDeleteMedication = () => {
    Alert.alert(
      'Delete Medication',
      'Are you sure you want to delete this medication?',
      [
        {
          text: 'No',
          style: 'cancel',
        },
        {
          text: 'Yes',
          style: 'destructive',
          onPress: async () => {
            try {
              const raw = medication as any;
              // For backend deletion: prefer numeric id, then medication_key
              const backendId = raw.id;
              const identifier = raw.medication_key || medication.medication_key || backendId;
              // For local storage deletion: always use string id
              const localId = String(medication.id);
              logger.debug('Deleting medication', { identifier, localId });
              // Cancel notifications for this medication
              await NotificationService.cancelNotifications(localId);
              await deleteMedication(identifier);
              await StorageService.deleteMedication(localId);
              navigation.goBack();
            } catch (error) {
              logger.error('Error deleting medication', error);
              Alert.alert('Delete Error', 'Failed to delete medication.');
            }
          },
        },
      ]
    );
  };

  const handleConfirmMeds = () => {
    navigation.navigate('MedicationConfirmation', {
      medicationId: medication.id,
      scheduledTime: nextDose || new Date(),
      requiresRFIDConfirmation: medication.requiresRFIDConfirmation,
      rfidTagId: rfidTagId || undefined,
    });
  };

  const handleEditMedication = () => {
    navigation.navigate('MedicationReview', {
      imageUri: medication.capturedImageUri || '',
      rawOcrText: medication.rawOcrText || '',
      parsedData: undefined,
      editMode: true,
      existingMedication: {
        ...medication,
        drugName: name,
        dosage,
        frequency,
        strength,
        instructions,
        rfidTagId,
        quantity,
        refills,
        isActive,
        createdAt,
        updatedAt,
        medication_key: medicationKey,
        user_key: userKey,
      },
    });
  };

  const handleEditSchedule = () => {
    // Pass the medication with reminderTimes and reminderDays preserved for editing
    navigation.navigate('MedicationSchedule', {
      medication: {
        ...medication,
        drugName: name,
        dosage,
        frequency,
        strength,
        instructions,
        rfidTagId,
        quantity,
        refills,
        isActive,
        createdAt,
        updatedAt,
        medication_key: medicationKey,
        user_key: userKey,
        reminderTimes: reminderTimes,
        reminderDays: (medication as any).reminderDays,
      },
      editMode: true,
    });
  };

  const handleLinkRFID = () => {
    navigation.navigate('LinkRFID', {
      medication: {
        ...medication,
        drugName: name,
        dosage,
        frequency,
        strength,
        instructions,
        rfidTagId,
          // Do not pass reminderTimes if not in Medication type
      },
    });
  };

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        {/* Medication Header */}
        <View style={[styles.headerCard, { backgroundColor: colors.surface }]}>
          <View style={[styles.iconContainer, { backgroundColor: isDark ? `${colors.primary}20` : '#F0F7FF' }]}>
            <Icon name="medication" size={48} color={colors.primary} />
          </View>
          <Text style={[styles.medicationName, { color: colors.text }]}>{name}</Text>
          {strength ? (
            <Text style={[styles.medicationStrength, { color: colors.textSecondary }]}>{strength}</Text>
          ) : null}
        </View>

        {/* Medication Info */}
        <View style={[styles.infoCard, { backgroundColor: colors.surface }]}>
          <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
            <Icon name="local-pharmacy" size={24} color={colors.primary} />
            <View style={styles.infoTextContainer}>
              <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Dosage</Text>
              <Text style={[styles.infoValue, { color: colors.text }]}>{dosage || 'Not specified'}</Text>
            </View>
          </View>

          <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
            <Icon name="schedule" size={24} color={colors.primary} />
            <View style={styles.infoTextContainer}>
              <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Frequency</Text>
              <Text style={[styles.infoValue, { color: colors.text }]}>{frequency || 'Not specified'}</Text>
            </View>
          </View>

          {instructions && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="info-outline" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Instructions</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{instructions}</Text>
              </View>
            </View>
          )}

          {quantity && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="inventory" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Quantity</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{quantity}</Text>
              </View>
            </View>
          )}

          {refills && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="autorenew" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Refills</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{refills}</Text>
              </View>
            </View>
          )}

          {isActive !== undefined && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="check-circle" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Active</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{isActive ? 'Yes' : 'No'}</Text>
              </View>
            </View>
          )}

          {createdAt && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="event" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Created</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{String(createdAt)}</Text>
              </View>
            </View>
          )}

          {updatedAt && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="update" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Updated</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{String(updatedAt)}</Text>
              </View>
            </View>
          )}

          {medicationKey && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="vpn-key" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>MedKey</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{String(medicationKey)}</Text>
              </View>
            </View>
          )}

          {userKey && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="person" size={24} color={colors.primary} />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>UserKey</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{String(userKey)}</Text>
              </View>
            </View>
          )}

          {nextDose && (
            <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
              <Icon name="access-time" size={24} color="#34C759" />
              <View style={styles.infoTextContainer}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Next Dose</Text>
                <Text style={[styles.infoValue, { color: colors.text }]}>{SchedulingService.formatTime(nextDose)}</Text>
              </View>
            </View>
          )}
        </View>

        {/* Reminder Times */}
        <View style={[styles.section, { backgroundColor: colors.surface }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Daily Reminder Times</Text>
          <View style={styles.timesList}>
            {reminderTimes.length === 0 ? (
              <Text style={[styles.noTimesText, { color: colors.textSecondary }]}>No reminders set</Text>
            ) : (
              reminderTimes.map((time, index) => (
                <View key={index} style={[styles.timeCard, { backgroundColor: isDark ? `${colors.primary}20` : '#F0F7FF' }]}>
                  <Icon name="notifications" size={20} color={colors.primary} />
                  <Text style={[styles.timeText, { color: colors.primary }]}>
                    {SchedulingService.formatTime(time)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </View>

        {/* RFID Status */}
        {rfidTagId && (
          <View style={[styles.rfidStatusCard, { backgroundColor: isDark ? 'rgba(52, 199, 89, 0.15)' : '#F0FDF4' }]}>
            <Icon name="nfc" size={24} color="#34C759" />
            <View style={styles.rfidStatusText}>
              <Text style={styles.rfidStatusLabel}>RFID Tag Linked</Text>
              <Text style={[styles.rfidStatusValue, { color: colors.textSecondary }]}>
                {rfidTagId.substring(0, 16)}...
              </Text>
            </View>
          </View>
        )}

        {/* Action Buttons */}
        <View style={styles.actionsContainer}>
          <TouchableOpacity
            style={[styles.actionButton, {backgroundColor: '#FF3B30'}]}
            onPress={handleDeleteMedication}>
            <Icon name="delete" size={24} color="white" />
            <Text style={styles.actionButtonText}>Delete Medication</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, { backgroundColor: colors.primary }]}
            onPress={handleEditMedication}>
            <Icon name="edit" size={24} color="white" />
            <Text style={styles.actionButtonText}>Edit Medication</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, { backgroundColor: colors.primary }]}
            onPress={handleEditSchedule}>
            <Icon name="schedule" size={24} color="white" />
            <Text style={styles.actionButtonText}>Edit Schedule</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, styles.rfidButton]}
            onPress={handleLinkRFID}>
            <Icon name="nfc" size={24} color="white" />
            <Text style={styles.actionButtonText}>
              {rfidTagId ? 'Update RFID Tag' : 'Link RFID Tag'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionButton, {backgroundColor: '#FF9500'}]}
            onPress={handleConfirmMeds}>
            <Icon name="check-circle" size={24} color="white" />
            <Text style={styles.actionButtonText}>Confirm Meds</Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  content: {
    padding: 20,
  },
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  iconContainer: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#F0F7FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  medicationName: {
    fontSize: 22,
    fontWeight: '700',
    color: '#333',
    textAlign: 'center',
    marginBottom: 4,
  },
  medicationStrength: {
    fontSize: 15,
    color: '#666',
    textAlign: 'center',
    fontWeight: '500',
  },
  infoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 4,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F5F5',
  },
  infoTextContainer: {
    marginLeft: 14,
    flex: 1,
  },
  infoLabel: {
    fontSize: 12,
    color: '#999',
    marginBottom: 2,
    fontWeight: '500',
  },
  infoValue: {
    fontSize: 16,
    color: '#333',
    fontWeight: '500',
  },
  section: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 14,
  },
  timesList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  noTimesText: {
    fontSize: 14,
    color: '#999',
  },
  timeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F7FF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    marginRight: 8,
    marginBottom: 8,
  },
  timeText: {
    fontSize: 14,
    color: '#007AFF',
    fontWeight: '600',
    marginLeft: 6,
  },
  rfidStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    padding: 16,
    borderRadius: 14,
    marginBottom: 20,
  },
  rfidStatusText: {
    marginLeft: 12,
    flex: 1,
  },
  rfidStatusLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#34C759',
    marginBottom: 4,
  },
  rfidStatusValue: {
    fontSize: 12,
    color: '#666',
    fontFamily: 'monospace',
  },
  actionsContainer: {
    gap: 10,
    marginBottom: 30,
  },
  actionButton: {
    backgroundColor: '#007AFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 14,
    shadowColor: '#007AFF',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 3,
  },
  rfidButton: {
    backgroundColor: '#34C759',
    shadowColor: '#34C759',
  },
  actionButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 10,
  },
});

export default MedicationDetailsScreen;
