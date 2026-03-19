import React, { useState, useEffect, useRef } from 'react';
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
import { logger } from '@utils/logger';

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
    requiresRFIDConfirmation: med.requires_rfid_confirmation ?? med.requiresRFIDConfirmation ?? false,
  };
}
import { logMedEvent } from '@services/BackendService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NFCService } from '@services/NFCService';
import { PetHealthService } from '@services/PetHealthService';
import { getCurrentUserKey } from '@services/AuthService';

/**
 * Compare two NFC tag IDs with normalization
 * Handles case insensitivity and different separator formats
 */
function tagsMatch(scannedId: string, storedId: string): boolean {
  const normalize = (id: string) => id.toUpperCase().replace(/[-:]/g, '');
  return normalize(scannedId) === normalize(storedId);
}

type Props = NativeStackScreenProps<RootStackParamList, 'MedicationConfirmation'>;

const MedicationConfirmationScreen: React.FC<Props> = ({ route, navigation }) => {
  const { colors, isDark } = useTheme();
  const { medicationId, scheduledTime, requiresRFIDConfirmation: routeRequiresRFID, rfidTagId: routeRfidTagId } = route.params;
  
  const [medication, setMedication] = useState<Medication | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [nfcSupported, setNfcSupported] = useState(true);
  const [rfidScanAttempts, setRfidScanAttempts] = useState(0);
  const [showConfirmationSuccess, setShowConfirmationSuccess] = useState(false);
  /** Overlay for non-RFID medications — auto-shown when medication loads */
  const [showTapConfirmOverlay, setShowTapConfirmOverlay] = useState(false);
  /** Success state shown inside the tap-confirm overlay after manual confirm */
  const [showManualSuccess, setShowManualSuccess] = useState(false);
  
  // Store all medications for lookup when wrong tag is scanned
  const [allMedications, setAllMedications] = useState<Medication[]>([]);

  // Refs to avoid stale closures in async NFC scan callbacks
  const medicationRef = useRef<Medication | null>(null);
  const allMedicationsRef = useRef<Medication[]>([]);
  const scanSessionRef = useRef(0);
  const mountedRef = useRef(true);

  // RFID requirement - use route params immediately, then medication data once loaded
  const isRFIDRequired = (routeRequiresRFID && routeRfidTagId && nfcSupported) || 
                         (medication?.requiresRFIDConfirmation && medication?.rfidTagId && nfcSupported);

  // Keep refs in sync with state
  useEffect(() => { medicationRef.current = medication; }, [medication]);
  useEffect(() => { allMedicationsRef.current = allMedications; }, [allMedications]);

  useEffect(() => {
    loadData();
    checkNFCSupport();
    
    return () => {
      // Cleanup NFC on unmount and mark unmounted
      mountedRef.current = false;
      scanSessionRef.current++;
      NFCService.cancel();
    };
  }, []);

  // Auto-start RFID scan IMMEDIATELY when screen opens if RFID is required (from route params)
  const [hasAutoStarted, setHasAutoStarted] = useState(false);
  
  // Determine if RFID scan should auto-start.
  // Check BOTH route params (available immediately) AND loaded medication data
  // (available after loadData resolves). This ensures the overlay appears even when
  // the caller didn't forward RFID params in the route — e.g. when navigating from
  // MedicationDetails or HomeScreen which only pass medicationId + scheduledTime.
  const shouldAutoStartRFID = Boolean(
    (routeRequiresRFID && routeRfidTagId && nfcSupported) ||
    (medication?.requiresRFIDConfirmation && medication?.rfidTagId && nfcSupported)
  );

  useEffect(() => {
    if (__DEV__) {
      logger.debug('[MedConfirm] RFID auto-start check:', {
        routeRequiresRFID,
        routeRfidTagId: routeRfidTagId?.substring(0, 8),
        medRequiresRFID: medication?.requiresRFIDConfirmation,
        medRfidTagId: medication?.rfidTagId?.substring(0, 8),
        nfcSupported,
        shouldAutoStartRFID,
        hasAutoStarted,
      });
    }

    // Start once RFID is required — either from route params (immediate) or after
    // medication data loads. hasAutoStarted prevents re-triggering on every render.
    if (shouldAutoStartRFID && !hasAutoStarted) {
      setHasAutoStarted(true);
      if (__DEV__) logger.info('[MedConfirm] Auto-starting RFID scan...');
      startRFIDScan();
    }
  }, [shouldAutoStartRFID, hasAutoStarted]);

  const startRFIDScan = async () => {
    // Use route params if medication hasn't loaded yet (ref avoids stale closure)
    const rfidTagIdToMatch = medicationRef.current?.rfidTagId || routeRfidTagId;
    if (!rfidTagIdToMatch) return;
    
    // Increment session to invalidate any pending stale scan results
    const currentSession = ++scanSessionRef.current;
    
    // Set scanning state first to show overlay immediately
    setIsScanning(true);
    setShowConfirmationSuccess(false);
    setRfidScanAttempts(prev => prev + 1);

    if (__DEV__) logger.debug(`[MedConfirm] Starting RFID scan, session: ${currentSession} rfidTagId: ${rfidTagIdToMatch}`);
    
    // Cancel any pending NFC operation first
    await NFCService.cancel();
    
    // Small delay to ensure NFC is ready
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // Bail if session was superseded during the delay
    if (scanSessionRef.current !== currentSession) {
      if (__DEV__) logger.debug('[MedConfirm] Session invalidated during setup, aborting');
      return;
    }
    
    try {
      // Wait indefinitely until user taps tag or cancels
      const result = await NFCService.readTagUntilCancelled();

      // Ignore result if session is stale or component unmounted
      if (scanSessionRef.current !== currentSession || !mountedRef.current) {
        if (__DEV__) logger.debug('[MedConfirm] Stale scan session or unmounted, ignoring result');
        return;
      }

      if (__DEV__) logger.debug('[MedConfirm] Scan result:', result);
      
      if (!result.success) {
        // User cancelled or error occurred
        if (result.error === 'Cancelled') {
          // User pressed cancel - just close overlay, stay on confirmation page
          setIsScanning(false);
          setShowConfirmationSuccess(false);
          if (__DEV__) logger.debug('[MedConfirm] Scan cancelled, overlay dismissed');
          return;
        }
        // Other error - show alert and let user retry
        setIsScanning(false);
        Alert.alert('Scan Failed', result.error || 'Could not read tag', [
          { text: 'Try Again', onPress: startRFIDScan },
          { text: 'Cancel', style: 'cancel' },
        ]);
        return;
      }
      
      // Verify tag matches medication using refs (avoids stale closure)
      const tagIdMatches = tagsMatch(result.tagId!, rfidTagIdToMatch);
      const currentMed = medicationRef.current;
      const expectedMedKey = currentMed?.medication_key || currentMed?.id || medicationId;
      const tagMedKeyMatches = result.medicationKey && String(result.medicationKey) === String(expectedMedKey);

      if (__DEV__) logger.debug('[MedConfirm] Tag match check:', { tagIdMatches, tagMedKeyMatches, expectedMedKey });
      
      // Accept if either physical tag ID or medication key matches
      if (tagIdMatches || tagMedKeyMatches) {
        // Wait for medication to load if it hasn't yet (uses ref to see live state)
        if (!medicationRef.current) {
          if (__DEV__) logger.debug('[MedConfirm] Waiting for medication data to load...');
          let attempts = 0;
          while (!medicationRef.current && attempts < 20) {
            await new Promise(resolve => setTimeout(resolve, 250));
            attempts++;
          }
          if (!medicationRef.current) {
            if (__DEV__) logger.warn('[MedConfirm] Medication data never loaded, cannot confirm');
            if (mountedRef.current) setIsScanning(false);
            Alert.alert('Error', 'Medication data not available. Please try again.');
            return;
          }
        }

        if (__DEV__) logger.info('[MedConfirm] Tag matched! Showing success and confirming dose...');
        
        // Transition overlay to success state BEFORE clearing isScanning
        // This prevents a render gap where the overlay disappears
        if (mountedRef.current) {
          setShowConfirmationSuccess(true);
          setIsScanning(false);
        }
        await confirmMedication('rfid', result.tagId);
      } else {
        if (mountedRef.current) setIsScanning(false);
        
        // Try to identify which medication this tag belongs to using NDEF data
        let wrongMedName: string | null = null;
        if (result.medicationKey) {
          const wrongMed = allMedicationsRef.current.find(m => 
            String(m.medication_key) === String(result.medicationKey) ||
            String(m.id) === String(result.medicationKey)
          );
          if (wrongMed) {
            wrongMedName = wrongMed.drugName;
          }
        }
        
        // Show helpful error message
        const medName = medicationRef.current?.drugName || 'this medication';
        let errorMessage: string;
        if (wrongMedName) {
          errorMessage = `Wrong medication! This tag belongs to ${wrongMedName}, not ${medName}.`;
        } else {
          errorMessage = `This tag doesn't match ${medName}. Make sure you're scanning the correct medication.`;
        }

        if (__DEV__) logger.warn('[MedConfirm] Wrong tag scanned:', errorMessage);
        
        Alert.alert(
          'Wrong Medication',
          errorMessage,
          [
            { text: 'Try Again', onPress: startRFIDScan },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
      }
    } catch (error: any) {
      // If session is stale or unmounted, silently exit
      if (scanSessionRef.current !== currentSession || !mountedRef.current) return;
      if (__DEV__) logger.error('[MedConfirm] Error scanning RFID:', error);
      setIsScanning(false);
      Alert.alert('Error', 'Failed to scan RFID tag', [
        { text: 'Try Again', onPress: startRFIDScan },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const cancelRFIDScan = async () => {
    if (__DEV__) logger.debug('[MedConfirm] Cancel pressed, stopping NFC scan');
    // Invalidate the current scan session so stale results are ignored
    scanSessionRef.current++;
    await NFCService.cancel();
    if (mountedRef.current) {
      setIsScanning(false);
      setShowConfirmationSuccess(false);
    }
    // NOTE: Do NOT reset hasAutoStarted — that would re-trigger the auto-start useEffect
    if (__DEV__) logger.debug('[MedConfirm] Cancel complete, overlay dismissed');
  };

  const loadData = async () => {
    try {
      setIsLoading(true);
      // Load medications from backend - no user_key needed, service uses session
      const backendMeds = await BackendService.fetchMedications();
      
      // Also load local medications (which have RFID settings)
      const localMeds = await StorageService.getMedications();

      if (__DEV__) {
        logger.debug('[MedConfirm] Looking for medication:', medicationId);
        logger.debug('[MedConfirm] Local medications with RFID:', localMeds.filter(m => m.rfidTagId).map(m => ({
          id: m.id,
          drugName: m.drugName,
          rfidTagId: m.rfidTagId,
          requiresRFIDConfirmation: m.requiresRFIDConfirmation,
        })));
      }
      
      // Map backend meds and preserve medication_key
      const medications = backendMeds.map(med => ({
        ...mapBackendMedication(med),
        medication_key: med.medication_key // ensure medication_key is present
      }));
      
      // Search by id (which is medication_key after mapping) or by medication_key directly
      let foundMed: Medication | undefined = medications.find(m => 
        String(m.id) === String(medicationId) || 
        String(m.medication_key) === String(medicationId)
      );
      
      // Also find corresponding local medication for RFID settings
      const localMed = localMeds.find(m => 
        String(m.id) === String(medicationId) ||
        String((m as any).medication_key) === String(medicationId)
      );

      if (!foundMed) {
        logger.warn('MedicationConfirmationScreen: Medication not found for id:', medicationId);
        // Also try to find in raw backend meds by medication_key
        const backendMed = backendMeds.find(m => 
          String(m.medication_key) === String(medicationId) ||
          String(m.id) === String(medicationId)
        );
        
        if (backendMed) {
          foundMed = {
            ...mapBackendMedication(backendMed),
            medication_key: backendMed.medication_key
          } as Medication;
        } else if (localMed) {
          // Use local medication if no backend match
          foundMed = localMed;
        } else {
          Alert.alert('Error', 'Medication not found.');
          navigation.goBack();
          return;
        }
      }
      
      // Merge RFID settings from local storage (local takes precedence)
      if (localMed && foundMed) {
        foundMed = {
          ...foundMed,
          rfidTagId: localMed.rfidTagId || foundMed.rfidTagId,
          requiresRFIDConfirmation: localMed.requiresRFIDConfirmation ?? foundMed.requiresRFIDConfirmation,
        };
      }

      if (__DEV__ && foundMed) {
        logger.debug(`[MedConfirm] Final medication. requiresRFIDConfirmation: ${foundMed.requiresRFIDConfirmation} rfidTagId: ${foundMed.rfidTagId}`);
      }
      
      if (foundMed) {
        setMedication(foundMed);

        // Auto-show a tap-to-confirm overlay for medications that don't use NFC.
        // RFID medications get the NFC overlay via the shouldAutoStartRFID effect instead.
        const isRFIDMed = (foundMed.requiresRFIDConfirmation && foundMed.rfidTagId) ||
                          (routeRequiresRFID && routeRfidTagId);
        if (!isRFIDMed) {
          setShowTapConfirmOverlay(true);
        }
      }

      // Store all medications (merged with local RFID settings) for tag lookup
      const mergedAllMeds = medications.map(m => {
        const local = localMeds.find(l => 
          String(l.id) === String(m.id) || 
          String((l as any).medication_key) === String(m.medication_key)
        );
        return local ? {
          ...m,
          rfidTagId: local.rfidTagId || m.rfidTagId,
          requiresRFIDConfirmation: local.requiresRFIDConfirmation ?? m.requiresRFIDConfirmation,
        } : m;
      });
      setAllMedications(mergedAllMeds);
      
      // Load preferences
      const prefs = await StorageService.getUserPreferences();
      setPreferences(prefs);
    } catch (error) {
      logger.error('Error loading data:', error);
      Alert.alert('Error', 'Failed to load medication information');
    } finally {
      setIsLoading(false);
    }
  };

  const checkNFCSupport = async () => {
    const supported = await NFCService.initialize();
    setNfcSupported(supported);

    if (!supported) {
      logger.warn('NFC not supported - will use manual confirmation only');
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
          { text: 'Link Tag', onPress: () => navigation.navigate('LinkRFID', {
            medication: medication,
          })},
        ]
      );
      return;
    }
    
    // Use the unified scan function
    startRFIDScan();
  };

  const handleManualConfirm = async () => {
    if (!medication) return;

    // If RFID is preferred (global setting) but not required, warn user
    // But allow direct confirmation if they've already been shown the RFID overlay (hasAutoStarted means they had the option)
    if (preferences?.useRFIDConfirmation && medication.rfidTagId && !hasAutoStarted) {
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

  /** Called when the user taps "Confirm Taken" inside the tap-to-confirm overlay. */
  const handleOverlayConfirm = async () => {
    const med = medicationRef.current;
    if (!med) return;

    setIsConfirming(true);
    try {
      const now = new Date();
      const scheduled = new Date(scheduledTime);
      const confirmationWindow = preferences?.confirmationWindowMinutes || 30;
      const diffMinutes = Math.abs((now.getTime() - scheduled.getTime()) / (1000 * 60));
      const isOnTime = diffMinutes <= confirmationWindow;
      const lateness = now > scheduled ? diffMinutes : 0;

      const record = {
        id: `adh_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        medicationId: med.id,
        scheduledTime: scheduled,
        confirmedTime: now,
        takenTime: now,
        status: 'taken' as const,
        confirmationMethod: 'manual' as const,
        isOnTime,
        lateness: lateness > 0 ? Math.round(lateness) : undefined,
      };

      await StorageService.saveAdherenceRecord(record);

      try {
        await onDoseMarkedTaken(med.id, scheduled);
      } catch (notifError) {
        logger.warn('Failed to cancel conditional notifications:', notifError);
      }

      if (med.medication_key) {
        try {
          await logMedEvent({
            medication_id: med.medication_key,
            event_time: now.toISOString(),
            event_type: 'taken',
            source: 'manual',
            metadata: {
              scheduled_time: scheduled.toISOString(),
              is_on_time: isOnTime,
              lateness: lateness > 0 ? Math.round(lateness) : undefined,
            },
          });
        } catch (err) {
          logger.warn('Failed to log med event:', err);
        }
      }

      try {
        const userKey = await getCurrentUserKey();
        if (userKey) await PetHealthService.updatePetHealth(userKey);
      } catch (petError) {
        logger.warn('Failed to update pet health:', petError);
      }

      if (!mountedRef.current) return;

      // Show the success checkmark inside the overlay, then navigate back
      setShowManualSuccess(true);
      setTimeout(() => {
        if (mountedRef.current) navigation.goBack();
      }, 1500);
    } catch (error) {
      logger.error('Error confirming medication via overlay:', error);
      Alert.alert('Error', 'Failed to record medication confirmation');
    } finally {
      setIsConfirming(false);
    }
  };

  const confirmMedication = async (
    method: 'rfid' | 'manual',
    tagId?: string
  ) => {
    // Use ref to read the latest medication state (avoids stale closure from auto-start)
    const med = medicationRef.current;
    if (!med) {
      if (__DEV__) logger.warn('[MedConfirm] confirmMedication called but medication is null, aborting');
      return;
    }
    // Ensure medication_key is present in medication object
    const medPayload = {
      ...med,
      medication_key: med.medication_key
    };

    if (__DEV__) logger.info(`[MedConfirm] Confirming medication: ${med.drugName} method: ${method}`);
    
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
        medicationId: med.id,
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
      if (__DEV__) logger.debug('[MedConfirm] Adherence record saved');

      // Cancel conditional "after" notifications for this dose
      try {
        await onDoseMarkedTaken(med.id, scheduled);
        if (__DEV__) logger.debug('[MedConfirm] Conditional notifications cancelled');
      } catch (notifError) {
        logger.warn('Failed to cancel conditional notifications:', notifError);
      }

      // Log event to backend - no user_key needed, service uses session
      if (medPayload.medication_key) {
        const eventPayload = {
          medication_id: medPayload.medication_key,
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
        if (__DEV__) logger.debug('[MedConfirm] Logging med event:', eventPayload);
        try {
          await logMedEvent(eventPayload);
          if (__DEV__) logger.debug('[MedConfirm] Med event logged successfully');
        } catch (err: any) {
          logger.warn('Failed to log med event:', err);
        }
      }

      // Keep the user's pet in sync with the newest adherence event.
      try {
        const userKey = await getCurrentUserKey();
        if (userKey) {
          await PetHealthService.updatePetHealth(userKey);
        }
      } catch (petError) {
        logger.warn('Failed to update pet health after confirmation:', petError);
      }

      if (!mountedRef.current) return;

      // For RFID confirmation, show success animation then auto-navigate
      if (method === 'rfid') {
        setShowConfirmationSuccess(true);
        if (__DEV__) logger.info('[MedConfirm] Success overlay shown, navigating back in 1.5s');
        setTimeout(() => {
          if (mountedRef.current) navigation.goBack();
        }, 1500);
      } else {
        // For manual confirmation, show Alert
        const methodText = 'manual';
        const timeText = isOnTime ? 'on time' : `${Math.round(lateness)} minutes late`;

        Alert.alert(
          '✅ Medication Confirmed',
          `${med.drugName} confirmed via ${methodText}.\nTaken ${timeText}.`,
          [
            {
              text: 'View History',
              onPress: () => navigation.navigate('AdherenceHistory', { medicationId: med.id }),
            },
            {
              text: 'Done',
              onPress: () => navigation.goBack(),
            },
          ]
        );
      }

    } catch (error) {
      logger.error('Error confirming medication:', error);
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
              logger.error('Error skipping dose:', error);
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
        <MaterialIcons name="error-outline" size={64} color="#FF3B30" />
        <Text style={[styles.errorText, { color: '#FF3B30' }]}>Medication not found</Text>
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
              {/* Show RFID scan button - allows restart after cancel */}
              <TouchableOpacity
                style={[styles.confirmButton, { backgroundColor: colors.primary }]}
                onPress={startRFIDScan}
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

              {/* Always show manual option when not scanning (even if RFID required) */}
              {!isScanning && (
                <>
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
              )}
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
            style={[styles.skipButton, { borderColor: '#FF3B30' }]}
            onPress={handleSkip}
            disabled={isScanning || isConfirming}
          >
            <MaterialIcons name="close" size={20} color="#FF3B30" />
            <Text style={[styles.skipButtonText, { color: '#FF3B30' }]}>Skip This Dose</Text>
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

      {/* Full-screen RFID Scanning Overlay - shown when RFID is required and scanning */}
      {(isScanning || showConfirmationSuccess) && (isRFIDRequired || (routeRequiresRFID && routeRfidTagId)) && (
        <View style={styles.rfidOverlay}>
          <View style={[styles.rfidOverlayContent, { backgroundColor: colors.surface }]}>
            {showConfirmationSuccess ? (
              // Success state - checkmark
              <>
                <View style={[styles.rfidSuccessCircle, { borderColor: '#34C759' }]}>
                  <MaterialIcons name="check" size={80} color="#34C759" />
                </View>
                <Text style={[styles.rfidOverlayTitle, { color: colors.text, marginTop: 24 }]}>
                  Medication Confirmed
                </Text>
              </>
            ) : (
              // Scanning state - spinner with NFC icon centered
              <>
                <View style={styles.rfidScanContainer}>
                  <ActivityIndicator size={140} color={colors.primary} style={styles.rfidSpinner} />
                  <MaterialIcons 
                    name="nfc" 
                    size={56} 
                    color={colors.primary} 
                    style={styles.rfidCenteredIcon}
                  />
                </View>
                <Text style={[styles.rfidOverlayTitle, { color: colors.text }]}>
                  Waiting for Tap Confirmation
                </Text>
                <Text style={[styles.rfidOverlaySubtitle, { color: colors.textSecondary }]}>
                  Hold your phone near the {medication?.drugName || 'medication'} NFC tag
                </Text>
                <TouchableOpacity
                  style={[styles.rfidCancelButton, { borderColor: colors.primary }]}
                  onPress={cancelRFIDScan}
                >
                  <Text style={[styles.rfidCancelText, { color: colors.primary }]}>Cancel</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      )}

      {/* Tap-to-confirm overlay for non-RFID medications */}
      {showTapConfirmOverlay && (
        <View style={styles.rfidOverlay}>
          <View style={[styles.rfidOverlayContent, { backgroundColor: colors.surface }]}>
            {showManualSuccess ? (
              <>
                <View style={[styles.rfidSuccessCircle, { borderColor: '#34C759' }]}>
                  <MaterialIcons name="check" size={80} color="#34C759" />
                </View>
                <Text style={[styles.rfidOverlayTitle, { color: colors.text, marginTop: 24 }]}>
                  Medication Confirmed
                </Text>
              </>
            ) : (
              <>
                <View style={[styles.tapConfirmIconCircle, { backgroundColor: colors.primary + '18' }]}>
                  <MaterialIcons name="medication" size={52} color={colors.primary} />
                </View>
                <Text style={[styles.rfidOverlayTitle, { color: colors.text }]}>
                  {medication?.drugName}
                </Text>
                <Text style={[styles.rfidOverlaySubtitle, { color: colors.textSecondary }]}>
                  Tap below to confirm you've taken this dose
                </Text>
                <TouchableOpacity
                  style={[styles.tapConfirmButton, { backgroundColor: colors.primary }]}
                  onPress={handleOverlayConfirm}
                  disabled={isConfirming}
                >
                  {isConfirming ? (
                    <ActivityIndicator color="white" />
                  ) : (
                    <Text style={styles.tapConfirmButtonText}>Confirm Taken</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.rfidCancelButton, { borderColor: colors.border, marginTop: 12 }]}
                  onPress={() => setShowTapConfirmOverlay(false)}
                >
                  <Text style={[styles.rfidCancelText, { color: colors.textSecondary }]}>Cancel</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      )}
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
  // RFID Scanning Overlay Styles
  rfidOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
  },
  rfidOverlayContent: {
    width: '85%',
    maxWidth: 360,
    borderRadius: 24,
    padding: 40,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 20,
  },
  rfidScanContainer: {
    width: 140,
    height: 140,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  rfidSpinner: {
    position: 'absolute',
  },
  rfidCenteredIcon: {
    position: 'absolute',
  },
  rfidSuccessCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rfidOverlayIcon: {
    marginTop: -80,
    marginBottom: 24,
  },
  rfidOverlayTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 12,
  },
  rfidOverlaySubtitle: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 32,
    lineHeight: 22,
  },
  rfidCancelButton: {
    paddingHorizontal: 40,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 2,
  },
  rfidCancelText: {
    fontSize: 18,
    fontWeight: '600',
  },
  // Tap-to-confirm overlay styles
  tapConfirmIconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  tapConfirmButton: {
    width: '100%',
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  tapConfirmButtonText: {
    color: 'white',
    fontSize: 20,
    fontWeight: '700',
  },
});

export default MedicationConfirmationScreen;
