import React, { useState, useEffect } from 'react';
import { useAppData } from '../../context/AppDataContext';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList, ParsedMedicationData } from '@types';
import { OCRService } from '@services/OCRService';
import { createMedication, updateMedication, MedicationCreate } from '@services/BackendService';
import { AuthRequiredError } from '@services/AuthService';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

type Props = NativeStackScreenProps<RootStackParamList, 'MedicationReview'>;

const MedicationReviewScreen: React.FC<Props> = ({ route, navigation }) => {
  const { colors, isDark } = useTheme();
  // Removed autofill of patient name from local profile in edit mode. Patient name will always fill from OCR parsed data.
  const { medications, refreshMedications } = useAppData();

  const {
    imageUri = '',
    rawOcrText = '',
    parsedData: initialParsedData,
    editMode = false,
    existingMedication,
  } = route.params || {};

  const [parsedData, setParsedData] = useState<ParsedMedicationData>(() => {
    if (editMode && existingMedication) {
      return {
        patientName: existingMedication.patientName,
        drugName: existingMedication.drugName,
        strength: existingMedication.strength,
        dosage: existingMedication.dosage,
        frequency: existingMedication.frequency,
        duration: existingMedication.duration,
        instructions: existingMedication.instructions,
        rxNumber: existingMedication.rxNumber,
        quantity: existingMedication.quantity,
        refills: existingMedication.refills,
        refillsBeforeDate: existingMedication.refillsBeforeDate,
        pharmacy: existingMedication.pharmacy,
        pharmacyPhone: existingMedication.pharmacyPhone,
        confidence: 100,
      };
    } else if (initialParsedData) {
      console.log('MedicationReviewScreen: Using LLM-parsed data from server');
      return initialParsedData;
    } else {
      return {
        confidence: 0,
      };
    }
  });

  const [patientName, setPatientName] = useState(parsedData.patientName || '');
  const [drugName, setDrugName] = useState(parsedData.drugName || '');
  const [strength, setStrength] = useState(parsedData.strength || '');
  const [dosage, setDosage] = useState(parsedData.dosage || '');
  const [frequency, setFrequency] = useState(parsedData.frequency || '');
  const [duration, setDuration] = useState(parsedData.duration || '');
  const [instructions, setInstructions] = useState(parsedData.instructions || '');
  const [rxNumber, setRxNumber] = useState(parsedData.rxNumber || '');
  const [quantity, setQuantity] = useState(String(parsedData.quantity ?? ''));
  const [refills, setRefills] = useState(String(parsedData.refills ?? ''));
  const [refillsBeforeDate, setRefillsBeforeDate] = useState(
    parsedData.refillsBeforeDate || '',
  );
  const [pharmacy, setPharmacy] = useState(parsedData.pharmacy || '');
  const [isSaving, setIsSaving] = useState(false);
  const [pharmacyPhone, setPharmacyPhone] = useState(parsedData.pharmacyPhone || '');

  // Original values for restore-on-blur behavior
  const [originalPatientName, setOriginalPatientName] = useState(parsedData.patientName || '');
  const [originalDrugName, setOriginalDrugName] = useState(parsedData.drugName || '');
  const [originalStrength, setOriginalStrength] = useState(parsedData.strength || '');
  const [originalDosage, setOriginalDosage] = useState(parsedData.dosage || '');
  const [originalFrequency, setOriginalFrequency] = useState(parsedData.frequency || '');
  const [originalDuration, setOriginalDuration] = useState(parsedData.duration || '');
  const [originalInstructions, setOriginalInstructions] = useState(
    parsedData.instructions || '',
  );
  const [originalRxNumber, setOriginalRxNumber] = useState(parsedData.rxNumber || '');
  const [originalQuantity, setOriginalQuantity] = useState(String(parsedData.quantity ?? ''));
  const [originalRefills, setOriginalRefills] = useState(String(parsedData.refills ?? ''));
  const [originalRefillsBeforeDate, setOriginalRefillsBeforeDate] = useState(
    parsedData.refillsBeforeDate || '',
  );
  const [originalPharmacy, setOriginalPharmacy] = useState(parsedData.pharmacy || '');
  const [originalPharmacyPhone, setOriginalPharmacyPhone] = useState(
    parsedData.pharmacyPhone || '',
  );

  // Initial client-side parse (fallback) when no parsedData is provided
  useEffect(() => {
    const parseInitialData = async () => {
      if (!editMode && !initialParsedData && rawOcrText) {
        console.log('MedicationReviewScreen: Initial parse (client-side fallback)');
        const parsed = await OCRService.parseMedicationLabel(rawOcrText || '');
        console.log('MedicationReviewScreen: Parsed data:', parsed);

        setParsedData(parsed);
        setPatientName(parsed.patientName || '');
        setDrugName(parsed.drugName || '');
        setStrength(parsed.strength || '');
        setDosage(parsed.dosage || '');
        setFrequency(parsed.frequency || '');
        setDuration(parsed.duration || '');
        setInstructions(parsed.instructions || '');
        setRxNumber(parsed.rxNumber || '');
        setQuantity(String(parsed.quantity ?? ''));
        setRefills(String(parsed.refills ?? ''));
        setRefillsBeforeDate(parsed.refillsBeforeDate || '');
        setPharmacy(parsed.pharmacy || '');
        setPharmacyPhone(parsed.pharmacyPhone || '');

        setOriginalPatientName(parsed.patientName || '');
        setOriginalDrugName(parsed.drugName || '');
        setOriginalStrength(parsed.strength || '');
        setOriginalDosage(parsed.dosage || '');
        setOriginalFrequency(parsed.frequency || '');
        setOriginalDuration(parsed.duration || '');
        setOriginalInstructions(parsed.instructions || '');
        setOriginalRxNumber(parsed.rxNumber || '');
        setOriginalQuantity(String(parsed.quantity ?? ''));
        setOriginalRefills(String(parsed.refills ?? ''));
        setOriginalRefillsBeforeDate(parsed.refillsBeforeDate || '');
        setOriginalPharmacy(parsed.pharmacy || '');
        setOriginalPharmacyPhone(parsed.pharmacyPhone || '');
      }
    };

    parseInitialData();
  }, [editMode, rawOcrText, initialParsedData]);

  // Rx number formatter: numeric only, dash after 7 digits
  const handleRxNumberChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, 12); // max 12 digits
    let formatted = cleaned;

    if (cleaned.length > 7) {
      formatted = `${cleaned.slice(0, 7)}-${cleaned.slice(7)}`;
    }

    setRxNumber(formatted);
  };

  // Date formatter: MM/DD/YY from up to 6 digits
  const handleDateChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, 6); // MMDDYY
    let formatted = cleaned;

    if (cleaned.length >= 3 && cleaned.length <= 4) {
      formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
    } else if (cleaned.length > 4) {
      formatted = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4)}`;
    }

    setRefillsBeforeDate(formatted);
  };

  // Phone formatter: (XXX) XXX-XXXX from up to 10 digits
  const handlePhoneChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, 10);
    let formatted = cleaned;

    if (cleaned.length > 3 && cleaned.length <= 6) {
      formatted = `(${cleaned.slice(0, 3)}) ${cleaned.slice(3)}`;
    } else if (cleaned.length > 6) {
      formatted = `(${cleaned.slice(0, 3)}) ${cleaned.slice(3, 6)}-${cleaned.slice(6)}`;
    }

    setPharmacyPhone(formatted);
  };

  // Focus and blur handlers for revert behavior
  const handleFocus = (
    _field: string,
    value: string,
    setter: (val: string) => void,
    originalSetter: (val: string) => void,
  ) => {
    originalSetter(value);
    setter('');
  };

  const handleBlur = (
    currentValue: string,
    originalValue: string,
    setter: (val: string) => void,
    originalSetter: (val: string) => void,
    isRequired: boolean = false,
  ) => {
    if (currentValue.trim()) {
      originalSetter(currentValue);
    } else if (isRequired) {
      setter(originalValue);
    }
  };

  // Re-parse when rawOcrText changes (non edit mode, no initialParsedData)
  useEffect(() => {
    const reparseData = async () => {
      if (!editMode && !initialParsedData && rawOcrText) {
        console.log('MedicationReviewScreen: Reparsing due to new OCR text');
        const newParsed = await OCRService.parseMedicationLabel(rawOcrText || '');
        console.log('MedicationReviewScreen: New parsed data:', newParsed);

        setParsedData(newParsed);
        setPatientName(newParsed.patientName || '');
        setDrugName(newParsed.drugName || '');
        setStrength(newParsed.strength || '');
        setDosage(newParsed.dosage || '');
        setFrequency(newParsed.frequency || '');
        setDuration(newParsed.duration || '');
        setInstructions(newParsed.instructions || '');
        setRxNumber(newParsed.rxNumber || '');
        setQuantity(String(newParsed.quantity ?? ''));
        setRefills(String(newParsed.refills ?? ''));
        setRefillsBeforeDate(newParsed.refillsBeforeDate || '');
        setPharmacy(newParsed.pharmacy || '');
        setPharmacyPhone(newParsed.pharmacyPhone || '');

        setOriginalPatientName(newParsed.patientName || '');
        setOriginalDrugName(newParsed.drugName || '');
        setOriginalStrength(newParsed.strength || '');
        setOriginalDosage(newParsed.dosage || '');
        setOriginalFrequency(newParsed.frequency || '');
        setOriginalDuration(newParsed.duration || '');
        setOriginalInstructions(newParsed.instructions || '');
        setOriginalRxNumber(newParsed.rxNumber || '');
        setOriginalQuantity(String(newParsed.quantity ?? ''));
        setOriginalRefills(String(newParsed.refills ?? ''));
        setOriginalRefillsBeforeDate(newParsed.refillsBeforeDate || '');
        setOriginalPharmacy(newParsed.pharmacy || '');
        setOriginalPharmacyPhone(newParsed.pharmacyPhone || '');
      }
    };

    reparseData();
  }, [rawOcrText, editMode, initialParsedData]);

  const handleContinue = async () => {
    console.log('DEBUG: handleContinue called');
    console.log('DEBUG: patientName value:', patientName);
    
    // Debug: Show we're in the function
    console.log('DEBUG: Checking required fields...');
    
    if (!drugName.trim()) {
      Alert.alert('Required Field', 'Please enter the medication name.');
      return;
    }
    if (!dosage.trim()) {
      Alert.alert('Required Field', 'Please enter the dosage.');
      return;
    }
    if (!frequency.trim()) {
      Alert.alert('Required Field', 'Please enter the frequency.');
      return;
    }

    console.log('DEBUG: All required fields present, proceeding...');

    // Prevent double-taps
    if (isSaving) {
      console.log('DEBUG: Already saving, ignoring tap');
      return;
    }
    setIsSaving(true);

    // No need to fetch user_key - BackendService derives it from the session
    const medPayload: MedicationCreate & {
      medication_key?: string;
      id?: number | string;
    } = {
      // user_key is NOT needed - service derives from session
      drug_name: drugName.trim(),
      strength: strength.trim() || undefined,
      route: undefined,
      instruction: instructions.trim() || undefined,
      frequency_text: frequency.trim(),
      qty_text: quantity.trim() || undefined,
      refills_text: refills.trim() || undefined,
      ...(existingMedication?.medication_key
        ? { medication_key: existingMedication.medication_key }
        : {}),
      ...(existingMedication?.id ? { id: existingMedication.id } : {}),
    };
    console.log('DEBUG: medPayload for backend:', medPayload);

    try {
      let backendMed;
      if (editMode && existingMedication?.id) {
        const medUpdatePayload = {
          ...medPayload,
          is_active: true,
        };
        console.log('DEBUG: Attempting to update medication with:', medUpdatePayload);
        try {
          backendMed = await updateMedication(medUpdatePayload);
          console.log('DEBUG: updateMedication response:', backendMed);
        } catch (err: any) {
          // Check if it's an auth error
          if (err instanceof AuthRequiredError || err?.message?.includes('not authenticated')) {
            Alert.alert('Session Expired', 'Please sign in again.');
            setIsSaving(false);
            return;
          }
          // Do NOT fallback to create — this is an edit, not a create.
          // Creating would produce a duplicate record.
          console.error('DEBUG: Update failed:', err);
          setIsSaving(false);
          Alert.alert('Update Failed', `Could not update medication: ${err.message || err}`);
          return;
        }
      } else {
        console.log('DEBUG: Attempting to create medication with:', medPayload);
        backendMed = await createMedication(medPayload);
        console.log('DEBUG: createMedication response:', backendMed);
      }

      if (!backendMed || !backendMed.id) {
        console.error('DEBUG: No medication returned from backend:', backendMed);
        Alert.alert('Error', 'No medication returned from backend. Please check server logs.');
        return;
      }

      const mappedMedication: any = {
        id: String(backendMed.id),
        user_key: backendMed.user_key,
        drugName: backendMed.drug_name || '',
        dosage: dosage.trim(),
        frequency: frequency.trim(),
        startDate: new Date().toISOString(), // Serialize date for navigation
        patientName: patientName.trim() || undefined,
        strength: strength.trim() || undefined,
        duration: duration.trim() || undefined,
        instructions: instructions.trim() || undefined,
        rxNumber: rxNumber.trim() || undefined,
        quantity: quantity.trim() || undefined,
        refills: refills.trim() || undefined,
        refillsBeforeDate: refillsBeforeDate.trim() || undefined,
        pharmacy: pharmacy.trim() || undefined,
        pharmacyPhone: pharmacyPhone.trim() || undefined,
        capturedImageUri: imageUri,
        rawOcrText: rawOcrText,
        reminderTimes: [],
      };

      if (backendMed.medication_key || existingMedication?.medication_key) {
        mappedMedication.medication_key =
          backendMed.medication_key ?? existingMedication?.medication_key;
      }

      console.log('DEBUG: Navigating to MedicationSchedule with:', mappedMedication);
      navigation.navigate('MedicationSchedule', {
        medication: mappedMedication,
        editMode: !!editMode,
      });
      await refreshMedications();
    } catch (error) {
      console.error('DEBUG: Error saving medication in backend:', error);
      setIsSaving(false);
      Alert.alert(
        'Error Saving',
        `Failed to save medication.\n\nError: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const confidenceValue = parsedData.confidence ?? 0;
  const confidenceColor =
    confidenceValue >= 70 ? '#34C759' : confidenceValue >= 40 ? '#FF9500' : '#FF3B30';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView 
          style={{ flex: 1 }} 
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Header with Background */}
          <View style={[styles.headerGradient, { backgroundColor: colors.primary }]}>
            {/* Back Button */}
            <TouchableOpacity 
              style={styles.backButton}
              onPress={() => navigation.goBack()}
              disabled={isSaving}
            >
              <Icon name="chevron-left" size={28} color="#FFFFFF" />
            </TouchableOpacity>

            {/* Header Icon */}
            <View style={styles.iconContainer}>
              <View style={styles.iconCircle}>
                <Icon name={editMode ? "edit" : "document-scanner"} size={40} color="#FFFFFF" />
              </View>
            </View>

            {/* Confidence Badge */}
            {confidenceValue > 0 && (
              <View style={[styles.confidenceBadge, { backgroundColor: confidenceColor }]}>
                <Icon name="check-circle" size={14} color="#FFFFFF" />
                <Text style={styles.confidenceBadgeText}>{confidenceValue.toFixed(0)}%</Text>
              </View>
            )}
          </View>

          {/* Form Content */}
          <View style={styles.formContainer}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {editMode ? 'Edit Medication' : 'Review Medication'}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {editMode
                ? 'Update the medication information below'
                : 'Verify and edit the extracted information'}
            </Text>

            {/* Captured Image Preview (if exists) */}
            {imageUri ? (
              <View style={[styles.imagePreview, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Image source={{ uri: imageUri }} style={styles.previewImage} resizeMode="contain" />
              </View>
            ) : null}

            {/* Required Fields Section */}
            <Text style={[styles.fieldSectionTitle, { color: colors.text }]}>Required Information</Text>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Medication Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={drugName}
              onChangeText={text => setDrugName(text.toUpperCase())}
              onFocus={() =>
                handleFocus('drugName', drugName, setDrugName, setOriginalDrugName)
              }
              onBlur={() =>
                handleBlur(
                  drugName,
                  originalDrugName,
                  setDrugName,
                  setOriginalDrugName,
                  true,
                )
              }
              placeholder="e.g., Lisinopril"
              placeholderTextColor={colors.textSecondary}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Strength</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={strength}
              onChangeText={text => {
                const filtered = text.replace(/[^0-9a-zA-Z.]/g, '').toUpperCase();
                setStrength(filtered);
              }}
              onFocus={() =>
                handleFocus('strength', strength, setStrength, setOriginalStrength)
              }
              onBlur={() => {
                let finalValue = strength.trim();
                if (finalValue && !finalValue.endsWith('MG')) {
                  finalValue = finalValue + 'MG';
                  setStrength(finalValue);
                }
                handleBlur(
                  finalValue || strength,
                  originalStrength,
                  setStrength,
                  setOriginalStrength,
                  true,
                );
              }}
              placeholder="e.g., 10MG"
              placeholderTextColor={colors.textSecondary}
              keyboardType="default"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Dosage</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={dosage}
              onChangeText={text => setDosage(text.toUpperCase())}
              onFocus={() =>
                handleFocus('dosage', dosage, setDosage, setOriginalDosage)
              }
              onBlur={() =>
                handleBlur(
                  dosage,
                  originalDosage,
                  setDosage,
                  setOriginalDosage,
                  true,
                )
              }
              placeholder="e.g., 1 tablet"
              placeholderTextColor={colors.textSecondary}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Frequency</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={frequency}
              onChangeText={text => setFrequency(text.toUpperCase())}
              onFocus={() =>
                handleFocus('frequency', frequency, setFrequency, setOriginalFrequency)
              }
              onBlur={() =>
                handleBlur(
                  frequency,
                  originalFrequency,
                  setFrequency,
                  setOriginalFrequency,
                  true,
                )
              }
              placeholder="e.g., Once daily"
              placeholderTextColor={colors.textSecondary}
            />

            {/* Optional Fields Section */}
            <Text style={[styles.fieldSectionTitle, { color: colors.text, marginTop: 24 }]}>Optional Information</Text>

            <Text style={[styles.label, { color: colors.textSecondary }]}>RX Number</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={rxNumber}
              onChangeText={handleRxNumberChange}
              onFocus={() =>
                handleFocus('rxNumber', rxNumber, setRxNumber, setOriginalRxNumber)
              }
              onBlur={() =>
                handleBlur(
                  rxNumber,
                  originalRxNumber,
                  setRxNumber,
                  setOriginalRxNumber,
                  false,
                )
              }
              placeholder="e.g., 1234567-10613"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              maxLength={13}
            />

            <View style={styles.rowInputs}>
              <View style={styles.halfInput}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Quantity</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                  value={quantity}
                  onChangeText={setQuantity}
                  onFocus={() =>
                    handleFocus('quantity', quantity, setQuantity, setOriginalQuantity)
                  }
                  onBlur={() =>
                    handleBlur(
                      quantity,
                      originalQuantity,
                      setQuantity,
                      setOriginalQuantity,
                      false,
                    )
                  }
                  placeholder="e.g., 30"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="numeric"
                />
              </View>
              <View style={styles.halfInput}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Refills</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
                  value={refills}
                  onChangeText={setRefills}
                  onFocus={() =>
                    handleFocus('refills', refills, setRefills, setOriginalRefills)
                  }
                  onBlur={() =>
                    handleBlur(
                      refills,
                      originalRefills,
                      setRefills,
                      setOriginalRefills,
                      false,
                    )
                  }
                  placeholder="e.g., 3"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Refill Before Date</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={refillsBeforeDate}
              onChangeText={handleDateChange}
              onFocus={() =>
                handleFocus(
                  'refillsBeforeDate',
                  refillsBeforeDate,
                  setRefillsBeforeDate,
                  setOriginalRefillsBeforeDate,
                )
              }
              onBlur={() =>
                handleBlur(
                  refillsBeforeDate,
                  originalRefillsBeforeDate,
                  setRefillsBeforeDate,
                  setOriginalRefillsBeforeDate,
                  false,
                )
              }
              placeholder="MM/DD/YY"
              placeholderTextColor={colors.textSecondary}
              keyboardType="numeric"
              maxLength={8}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Duration</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={duration}
              onChangeText={text => setDuration(text.toUpperCase())}
              onFocus={() =>
                handleFocus('duration', duration, setDuration, setOriginalDuration)
              }
              onBlur={() =>
                handleBlur(
                  duration,
                  originalDuration,
                  setDuration,
                  setOriginalDuration,
                  false,
                )
              }
              placeholder="e.g., 30 days"
              placeholderTextColor={colors.textSecondary}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Pharmacy</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={pharmacy}
              onChangeText={text => setPharmacy(text.toUpperCase())}
              onFocus={() =>
                handleFocus('pharmacy', pharmacy, setPharmacy, setOriginalPharmacy)
              }
              onBlur={() =>
                handleBlur(
                  pharmacy,
                  originalPharmacy,
                  setPharmacy,
                  setOriginalPharmacy,
                  false,
                )
              }
              placeholder="e.g., CVS Pharmacy"
              placeholderTextColor={colors.textSecondary}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Pharmacy Phone</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={pharmacyPhone}
              onChangeText={handlePhoneChange}
              onFocus={() =>
                handleFocus(
                  'pharmacyPhone',
                  pharmacyPhone,
                  setPharmacyPhone,
                  setOriginalPharmacyPhone,
                )
              }
              onBlur={() =>
                handleBlur(
                  pharmacyPhone,
                  originalPharmacyPhone,
                  setPharmacyPhone,
                  setOriginalPharmacyPhone,
                  false,
                )
              }
              placeholder="(555) 123-4567"
              placeholderTextColor={colors.textSecondary}
              keyboardType="phone-pad"
              maxLength={14}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Instructions</Text>
            <TextInput
              style={[styles.input, styles.textArea, { backgroundColor: colors.surface, borderColor: colors.border, color: colors.text }]}
              value={instructions}
              onChangeText={text => setInstructions(text.toUpperCase())}
              onFocus={() =>
                handleFocus(
                  'instructions',
                  instructions,
                  setInstructions,
                  setOriginalInstructions,
                )
              }
              onBlur={() =>
                handleBlur(
                  instructions,
                  originalInstructions,
                  setInstructions,
                  setOriginalInstructions,
                  false,
                )
              }
              placeholder="Additional instructions..."
              placeholderTextColor={colors.textSecondary}
              multiline
              numberOfLines={3}
            />

            {/* Raw OCR Text (collapsible) */}
            {rawOcrText ? (
              <View style={[styles.rawTextContainer, { backgroundColor: isDark ? colors.surface : '#F9F9F9', borderColor: colors.border }]}>
                <Text style={[styles.rawTextLabel, { color: colors.textSecondary }]}>Raw OCR Text</Text>
                <Text style={[styles.rawText, { color: colors.textSecondary }]} numberOfLines={4}>{rawOcrText}</Text>
              </View>
            ) : null}

            {/* Continue Button */}
            <TouchableOpacity 
              style={[styles.continueButton, { backgroundColor: colors.primary }, isSaving && styles.continueButtonDisabled]} 
              onPress={handleContinue}
              disabled={isSaving}
            >
              {isSaving ? (
                <ActivityIndicator color="white" />
              ) : (
                <>
                  <Text style={styles.continueButtonText}>
                    {editMode ? 'Update Schedule' : 'Continue to Schedule'}
                  </Text>
                  <Icon name="arrow-forward" size={20} color="white" />
                </>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerGradient: {
    height: 200,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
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
  iconContainer: {
    position: 'relative',
  },
  iconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  confidenceBadge: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 40,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    gap: 4,
  },
  confidenceBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  formContainer: {
    flex: 1,
    padding: 24,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    marginBottom: 20,
  },
  fieldSectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 16,
    marginTop: 8,
  },
  imagePreview: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
    marginBottom: 20,
    alignItems: 'center',
  },
  previewImage: {
    width: '100%',
    height: 120,
    borderRadius: 8,
  },
  label: {
    fontSize: 14,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
    marginBottom: 16,
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  rowInputs: {
    flexDirection: 'row',
    gap: 12,
  },
  halfInput: {
    flex: 1,
  },
  rawTextContainer: {
    borderRadius: 8,
    padding: 12,
    marginBottom: 20,
    marginTop: 8,
    borderWidth: 1,
  },
  rawTextLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  rawText: {
    fontSize: 11,
    lineHeight: 16,
  },
  continueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 25,
    marginTop: 8,
    marginBottom: 40,
  },
  continueButtonDisabled: {
    opacity: 0.6,
  },
  continueButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    marginRight: 8,
  },
});

export default MedicationReviewScreen;
