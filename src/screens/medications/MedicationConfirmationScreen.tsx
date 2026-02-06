import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList, Medication, UserPreferences } from '@types';
import { MaterialIcons } from '@expo/vector-icons';
import { StorageService } from '@services/StorageService';
import * as BackendService from '@services/BackendService';
import { useTheme } from '../../context/ThemeContext';
import { onDoseMarkedTaken } from '@services/notifications';

// Utility to map backend medication_key to frontend id
function mapBackendMedication(med: any): Medication {
  return {
    ...med,
    id: med.medication_key || med.id,
    drugName: med.drug_name || med.drugName,
    strength: med.strength,
    dosage: med.dosage,
    instructions: med.instructions,
    rfidTagId: med.rfid_tag_id || med.rfidTagId,
    // add other mappings as needed
  };
}
import { logMedEvent } from '@services/BackendService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NFCService } from '@services/NFCService';

type Props = NativeStackScreenProps<RootStackParamList, 'MedicationConfirmation'>;

const MedicationConfirmationScreen: React.FC<Props> = ({ route, navigation }) => {
  const { colors, isDark } = useTheme();
  const { medicationId, scheduledTime } = route.params;
  
  const [medication, setMedication] = useState<Medication | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [nfcSupported, setNfcSupported] = useState(true);

  useEffect(() => {
    loadData();
    checkNFCSupport();
    
    return () => {
      // Cleanup NFC on unmount
      NFCService.cancel();
    };
  }, []);

  const loadData = async () => {
    try {
      setIsLoading(true);
      // Load medications from backend - no user_key needed, service uses session
      const backendMeds = await BackendService.fetchMedications();
      // Map backend meds and preserve medication_key
      const medications = backendMeds.map(med => ({
        ...mapBackendMedication(med),
        medication_key: med.medication_key // ensure medication_key is present
      }));
      
      // Search by id (which is medication_key after mapping) or by medication_key directly
      const med = medications.find(m => 
        String(m.id) === String(medicationId) || 
        String(m.medication_key) === String(medicationId)
      );
      
      if (!med) {
        console.warn('MedicationConfirmationScreen: Medication not found for id:', medicationId);
        // Also try to find in raw backend meds by medication_key
        const backendMed = backendMeds.find(m => 
          String(m.medication_key) === String(medicationId) ||
          String(m.id) === String(medicationId)
        );
        
        if (backendMed) {
          const mappedMed = {
            ...mapBackendMedication(backendMed),
            medication_key: backendMed.medication_key
          };
          setMedication(mappedMed);
        } else {
          Alert.alert('Error', 'Medication not found.');
          navigation.goBack();
          return;
        }
      } else {
        setMedication(med);
      }
      // Load preferences
      const prefs = await StorageService.getUserPreferences();
      setPreferences(prefs);
    } catch (error) {
      console.error('Error loading data:', error);
      Alert.alert('Error', 'Failed to load medication information');
    } finally {
      setIsLoading(false);
    }
  };

  const checkNFCSupport = async () => {
    const supported = await NFCService.initialize();
    setNfcSupported(supported);
    
    if (!supported) {
      console.log('⚠️ NFC not supported - will use manual confirmation only');
    }
  };

  const handleRFIDScan = async () => {
    if (!medication) return;
    
    // Check if medication has RFID tag linked
    if (!medication.rfidTagId) {
      Alert.alert(
        'No RFID Tag Linked',
        'This medication does not have an RFID tag linked. Would you like to link one now?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Link Tag', onPress: () => navigation.navigate('MedicationReview', {
            imageUri: '',
            editMode: true,
            existingMedication: medication,
          })},
        ]
      );
      return;
    }
    
    setIsScanning(true);
    
    try {
      Alert.alert(
        'Scan RFID Tag',
        'Hold your device near the medication bottle tag',
        [{ text: 'Cancel', onPress: () => setIsScanning(false) }]
      );
      
      const result = await NFCService.readTagWithTimeout(10000);
      
      if (!result.success) {
        Alert.alert('Scan Failed', result.error || 'Could not read tag');
        return;
      }
      
      // Verify tag matches medication
      if (result.tagId === medication.rfidTagId) {
        await confirmMedication('rfid', result.tagId);
      } else {
        Alert.alert(
          'Wrong Medication',
          `The scanned tag doesn't match this medication.\n\nExpected: ${medication.drugName}\nScanned tag: ${result.tagId}`,
          [
            { text: 'Try Again', onPress: handleRFIDScan },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
      }
      
    } catch (error) {
      console.error('Error scanning RFID:', error);
      Alert.alert('Error', 'Failed to scan RFID tag');
    } finally {
      setIsScanning(false);
    }
  };

  const handleManualConfirm = async () => {
    if (!medication) return;
    
    // If RFID is required but we're doing manual, warn user
    if (preferences?.useRFIDConfirmation && medication.rfidTagId) {
      Alert.alert(
        'Confirm Manually?',
        'This medication has RFID enabled. Are you sure you want to confirm without scanning the tag?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Confirm Anyway', onPress: () => confirmMedication('manual') },
        ]
      );
      return;
    }
    
    await confirmMedication('manual');
  };

  const confirmMedication = async (
    method: 'rfid' | 'manual',
    tagId?: string
  ) => {
    if (!medication) return;
    // Ensure medication_key is present in medication object
    const medPayload = {
      ...medication,
      medication_key: medication.medication_key
    };
    
    setIsConfirming(true);
    
    try {
      const now = new Date();
      const scheduled = new Date(scheduledTime);
      const confirmationWindow = preferences?.confirmationWindowMinutes || 30;

      // Calculate if on time (within window)
      const diffMinutes = Math.abs((now.getTime() - scheduled.getTime()) / (1000 * 60));
      const isOnTime = diffMinutes <= confirmationWindow;
      const lateness = now > scheduled ? diffMinutes : 0;

      // Create adherence record
      const record = {
        id: `adh_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        medicationId: medication.id,
        scheduledTime: scheduled,
        confirmedTime: now,
        takenTime: now,
        status: 'taken' as const,
        confirmationMethod: method,
        rfidTagId: tagId,
        isOnTime,
        lateness: lateness > 0 ? Math.round(lateness) : undefined,
      };

      await StorageService.saveAdherenceRecord(record);

      // Cancel conditional "after" notifications for this dose
      try {
        await onDoseMarkedTaken(medication.id, scheduled);
      } catch (notifError) {
        console.warn('Failed to cancel conditional notifications:', notifError);
      }

      // Log event to backend - no user_key needed, service uses session
      if (medPayload.medication_key) {
        const eventPayload = {
          // user_key is NOT needed - service derives from session
          medication_id: medPayload.medication_key, // Use medication_key as identifier
          event_time: now.toISOString(),
          event_type: 'taken',
          source: method,
          metadata: {
            scheduled_time: scheduled.toISOString(),
            is_on_time: isOnTime,
            lateness: lateness > 0 ? Math.round(lateness) : undefined,
            rfid_tag_id: tagId,
          },
        };
        console.log('Attempting to log med event with:', eventPayload);
        try {
          await logMedEvent(eventPayload);
        } catch (err: any) {
          // Don't block the confirmation flow for event logging failures
          console.warn('Failed to log med event:', err);
        }
      }

      // Show success message
      const methodText = method === 'rfid' ? 'RFID scan' : 'manual confirmation';
      const timeText = isOnTime ? 'on time' : `${Math.round(lateness)} minutes late`;

      Alert.alert(
        '✅ Medication Confirmed',
        `${medication.drugName} confirmed via ${methodText}.\nTaken ${timeText}.`,
        [
          {
            text: 'View History',
            onPress: () => navigation.navigate('AdherenceHistory', { medicationId: medication.id }),
          },
          {
            text: 'Done',
            onPress: () => navigation.goBack(),
          },
        ]
      );

    } catch (error) {
      console.error('Error confirming medication:', error);
      Alert.alert('Error', 'Failed to record medication confirmation');
    } finally {
      setIsConfirming(false);
    }
  };

  const handleSkip = () => {
    Alert.alert(
      'Skip Dose?',
      'Are you sure you want to skip this dose? This will be recorded in your adherence history.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Skip',
          style: 'destructive',
          onPress: async () => {
            if (!medication) return;
            
            try {
              const record = {
                id: `adh_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                medicationId: medication.id,
                scheduledTime: new Date(scheduledTime),
                status: 'skipped' as const,
                confirmationMethod: 'skipped' as const,
              };
              
              await StorageService.saveAdherenceRecord(record);
              Alert.alert('Dose Skipped', 'This dose has been marked as skipped.');
              navigation.goBack();
            } catch (error) {
              console.error('Error skipping dose:', error);
              Alert.alert('Error', 'Failed to record skipped dose');
            }
          },
        },
      ]
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading medication...</Text>
      </View>
    );
  }

  if (!medication) {
    return (
      <View style={[styles.errorContainer, { backgroundColor: colors.background }]}>
        <MaterialIcons name="error-outline" size={64} color={colors.error} />
        <Text style={[styles.errorText, { color: colors.error }]}>Medication not found</Text>
      </View>
    );
  }

  const useRFID = preferences?.useRFIDConfirmation && nfcSupported && medication.rfidTagId;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header Gradient */}
      <View style={[styles.headerGradient, { backgroundColor: colors.primary }]}>
        <TouchableOpacity 
          style={styles.backButton} 
          onPress={() => navigation.goBack()}
        >
          <MaterialIcons name="chevron-left" size={32} color="#FFFFFF" />
        </TouchableOpacity>
        
        <View style={styles.iconCircle}>
          <MaterialIcons name="alarm" size={48} color="#FFFFFF" />
        </View>
        
        <Text style={styles.headerTitle}>Time to Take Your Medication</Text>
        <Text style={styles.scheduledTimeHeader}>
          Scheduled for {new Date(scheduledTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </Text>
      </View>

      <ScrollView style={styles.scrollContent} contentContainerStyle={styles.scrollContentContainer}>
        {/* Medication Info Card */}
        <View style={[styles.medicationCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.medicationHeader}>
            <View style={[styles.medicationIconCircle, { backgroundColor: isDark ? colors.primary + '30' : colors.primary + '15' }]}>
              <MaterialIcons name="medication" size={28} color={colors.primary} />
            </View>
            <View style={styles.medicationInfo}>
              <Text style={[styles.medicationName, { color: colors.text }]}>{medication.drugName}</Text>
              {medication.strength && (
                <Text style={[styles.medicationStrength, { color: colors.textSecondary }]}>{medication.strength}</Text>
              )}
            </View>
          </View>
          
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          
          <View style={styles.detailsGrid}>
            <View style={styles.detailItem}>
              <MaterialIcons name="local-pharmacy" size={20} color={colors.textSecondary} />
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Dosage</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>{medication.dosage || 'As directed'}</Text>
            </View>
            {medication.instructions && (
              <View style={styles.detailItem}>
                <MaterialIcons name="info-outline" size={20} color={colors.textSecondary} />
                <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Instructions</Text>
                <Text style={[styles.detailValue, { color: colors.text }]}>{medication.instructions}</Text>
              </View>
            )}
          </View>
        </View>

        {/* RFID Tag Status */}
        {medication.rfidTagId && (
          <View style={[styles.rfidStatus, { backgroundColor: isDark ? '#34C75920' : '#E8F9F1' }]}>
            <MaterialIcons name="nfc" size={24} color="#34C759" />
            <Text style={styles.rfidStatusText}>RFID Tag Linked</Text>
          </View>
        )}

        {/* Confirmation Buttons */}
        <View style={styles.buttonContainer}>
          {useRFID ? (
            <>
              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: colors.primary }]}
                onPress={handleRFIDScan}
                disabled={isScanning || isConfirming}
              >
                {isScanning ? (
                  <ActivityIndicator color="white" size="large" />
                ) : (
                  <>
                    <View style={styles.buttonIconCircle}>
                      <MaterialIcons name="nfc" size={32} color={colors.primary} />
                    </View>
                    <Text style={styles.confirmButtonText}>Scan RFID Tag</Text>
                    <Text style={styles.confirmButtonSubtext}>Tap to scan medication bottle</Text>
                  </>
                )}
              </TouchableOpacity>

              <View style={styles.orContainer}>
                <View style={[styles.orLine, { backgroundColor: colors.border }]} />
                <Text style={[styles.orText, { color: colors.textSecondary }]}>or</Text>
                <View style={[styles.orLine, { backgroundColor: colors.border }]} />
              </View>

              <TouchableOpacity
                style={[styles.confirmButton, styles.secondaryButton, { backgroundColor: colors.surface, borderColor: colors.primary }]}
                onPress={handleManualConfirm}
                disabled={isScanning || isConfirming}
              >
                <View style={[styles.buttonIconCircle, { backgroundColor: colors.primary + '15' }]}>
                  <MaterialIcons name="touch-app" size={32} color={colors.primary} />
                </View>
                <Text style={[styles.confirmButtonText, { color: colors.primary }]}>Confirm Manually</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              style={[styles.confirmButton, { backgroundColor: colors.primary }]}
              onPress={handleManualConfirm}
              disabled={isConfirming}
            >
              {isConfirming ? (
                <ActivityIndicator color="white" size="large" />
              ) : (
                <>
                  <View style={styles.buttonIconCircle}>
                    <MaterialIcons name="check-circle" size={32} color={colors.primary} />
                  </View>
                  <Text style={styles.confirmButtonText}>Confirm Taken</Text>
                  <Text style={styles.confirmButtonSubtext}>Mark this dose as taken</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.skipButton, { borderColor: colors.error }]}
            onPress={handleSkip}
            disabled={isScanning || isConfirming}
          >
            <MaterialIcons name="close" size={20} color={colors.error} />
            <Text style={[styles.skipButtonText, { color: colors.error }]}>Skip This Dose</Text>
          </TouchableOpacity>
        </View>

        {/* Help Text */}
        {!nfcSupported && preferences?.useRFIDConfirmation && (
          <View style={[styles.warningCard, { backgroundColor: isDark ? '#FF950020' : '#FFF9E6', borderColor: '#FF9500' }]}>
            <MaterialIcons name="warning" size={24} color="#FF9500" />
            <Text style={styles.warningText}>
              NFC is not supported on this device. Please use manual confirmation.
            </Text>
          </View>
        )}

        {/* View History Link */}
        <TouchableOpacity
          style={styles.historyLink}
          onPress={() => navigation.navigate('AdherenceHistory', { medicationId: medication.id })}
        >
          <MaterialIcons name="history" size={20} color={colors.primary} />
          <Text style={[styles.historyLinkText, { color: colors.primary }]}>View Adherence History</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    marginTop: 20,
    fontSize: 18,
    fontWeight: '600',
  },
  headerGradient: {
    height: 220,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    paddingTop: Platform.OS === 'ios' ? 50 : 30,
  },
  backButton: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 40,
    left: 16,
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    marginBottom: 12,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textAlign: 'center',
    marginHorizontal: 20,
  },
  scheduledTimeHeader: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 6,
  },
  scrollContent: {
    flex: 1,
  },
  scrollContentContainer: {
    padding: 20,
    paddingBottom: 40,
  },
  medicationCard: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    borderWidth: 1,
  },
  medicationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  medicationIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  medicationInfo: {
    flex: 1,
    marginLeft: 16,
  },
  medicationName: {
    fontSize: 22,
    fontWeight: 'bold',
  },
  medicationStrength: {
    fontSize: 16,
    marginTop: 2,
  },
  divider: {
    height: 1,
    marginVertical: 16,
  },
  detailsGrid: {
    gap: 12,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  detailLabel: {
    fontSize: 14,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  rfidStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: 12,
    marginBottom: 20,
    gap: 8,
  },
  rfidStatusText: {
    fontSize: 16,
    color: '#34C759',
    fontWeight: '600',
  },
  buttonContainer: {
    marginTop: 8,
    gap: 12,
  },
  confirmButton: {
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 5,
  },
  secondaryButton: {
    borderWidth: 2,
    shadowOpacity: 0.05,
  },
  buttonIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  confirmButtonText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: 'white',
  },
  confirmButtonSubtext: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 4,
  },
  orContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 8,
  },
  orLine: {
    flex: 1,
    height: 1,
  },
  orText: {
    marginHorizontal: 16,
    fontSize: 14,
    fontWeight: '500',
  },
  skipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 8,
    gap: 8,
  },
  skipButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  warningCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginTop: 20,
    borderWidth: 1,
    gap: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 14,
    color: '#FF9500',
  },
  historyLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
    padding: 12,
    gap: 8,
  },
  historyLinkText: {
    fontSize: 16,
    fontWeight: '600',
  },
});

export default MedicationConfirmationScreen;
