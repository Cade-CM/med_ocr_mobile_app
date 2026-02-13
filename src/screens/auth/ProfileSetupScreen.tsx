import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@types';
import { StorageService } from '@services/StorageService';
import { requireUserKey, AuthRequiredError } from '@services/AuthService';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

type Props = NativeStackScreenProps<RootStackParamList, 'ProfileSetup'>;

const ProfileSetupScreen: React.FC<Props> = ({ navigation, route }) => {
  const { email, authMethod } = route.params;
  const { colors } = useTheme();
  
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [nickname, setNickname] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [birthDate, setBirthDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [gender, setGender] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const formatPhoneNumber = (text: string) => {
    const cleaned = text.replace(/\D/g, '');
    const limited = cleaned.slice(0, 10);
    
    if (limited.length <= 3) return limited;
    if (limited.length <= 6) return `(${limited.slice(0, 3)}) ${limited.slice(3)}`;
    return `(${limited.slice(0, 3)}) ${limited.slice(3, 6)}-${limited.slice(6)}`;
  };

  const handlePhoneChange = (text: string) => {
    setPhoneNumber(formatPhoneNumber(text));
  };

  const handleDateChange = (event: any, selectedDate?: Date) => {
    setShowDatePicker(Platform.OS === 'ios');
    if (selectedDate) {
      setBirthDate(selectedDate);
    }
  };

  const formatDisplayDate = (date: Date | null): string => {
    if (!date) return '';
    return date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const handleComplete = async () => {
    // Validate inputs
    if (!firstName.trim() || !lastName.trim() || !gender.trim()) {
      Alert.alert('Error', 'Please fill in all required fields');
      return;
    }
    
    setIsLoading(true);
    try {
      const trimmedFirst = firstName.trim();
      const trimmedLast = lastName.trim();
      const trimmedNickname = nickname.trim();
      const rawPhone = phoneNumber.replace(/\D/g, '');
      
      // Get user_key from session - will throw if not authenticated
      logger.debug('ProfileSetup: Getting user_key from session...');
      const user_key = await requireUserKey();
      logger.debug('ProfileSetup: Got user_key', { user_key });

      // Update profile
      logger.debug('ProfileSetup: Updating profile...');
      await StorageService.updateUserProfile({
        user_key,
        firstName: trimmedFirst,
        lastName: trimmedLast,
        nickname: trimmedNickname,
        gender,
        email,
        phone_number: rawPhone || undefined,
        birth_date: birthDate ? birthDate.toISOString().split('T')[0] : undefined,
      });
      
      // Add patient name to local database (for OCR validation)
      await StorageService.savePatientName(trimmedFirst.toUpperCase(), trimmedLast.toUpperCase());
      logger.info('Profile setup complete, navigating to Home');
      navigation.replace('Home');
    } catch (error: any) {
      logger.error('Error during profile setup:', error);
      if (error instanceof AuthRequiredError) {
        logger.info('ProfileSetup: AuthRequiredError - redirecting to Login');
        Alert.alert('Session Expired', 'Please sign in again.');
        navigation.replace('Login');
        return;
      }
      Alert.alert('Error', 'Failed to save profile. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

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
            {/* Icon */}
            <View style={styles.iconContainer}>
              <View style={styles.iconCircle}>
                <Icon name="person-add" size={40} color="#FFFFFF" />
              </View>
            </View>
          </View>

          {/* Form Content */}
          <View style={styles.formContainer}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Complete Your Profile</Text>
            <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
              Tell us a bit about yourself
            </Text>

            <Text style={[styles.label, { color: colors.textSecondary }]}>First Name *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your first name"
              placeholderTextColor={colors.textSecondary}
              value={firstName}
              onChangeText={setFirstName}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="next"
              editable={!isLoading}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Last Name *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your last name"
              placeholderTextColor={colors.textSecondary}
              value={lastName}
              onChangeText={setLastName}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="next"
              editable={!isLoading}
            />

            <Text style={[styles.disclosure, { color: colors.textSecondary }]}>As seen on Prescription Labels</Text>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Nickname (Optional)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your nickname"
              placeholderTextColor={colors.textSecondary}
              value={nickname}
              onChangeText={setNickname}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="next"
              editable={!isLoading}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Phone Number (Optional)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="(555) 123-4567"
              placeholderTextColor={colors.textSecondary}
              value={phoneNumber}
              onChangeText={handlePhoneChange}
              keyboardType="phone-pad"
              returnKeyType="done"
              editable={!isLoading}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Date of Birth (Optional)</Text>
            <TouchableOpacity
              style={[styles.input, styles.selectButton, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}
              onPress={() => setShowDatePicker(true)}
              disabled={isLoading}
            >
              <Text style={birthDate ? [styles.selectText, { color: colors.text }] : [styles.selectPlaceholder, { color: colors.textSecondary }]}>
                {birthDate ? formatDisplayDate(birthDate) : 'Select your date of birth'}
              </Text>
              <Icon name="calendar-today" size={20} color={colors.textSecondary} />
            </TouchableOpacity>

            {showDatePicker && (
              <DateTimePicker
                value={birthDate || new Date(2000, 0, 1)}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={handleDateChange}
                maximumDate={new Date()}
                minimumDate={new Date(1900, 0, 1)}
              />
            )}

            <Text style={[styles.label, { color: colors.textSecondary }]}>Gender *</Text>
            <View style={styles.genderContainer}>
              {['Male', 'Female', 'Other'].map((option) => (
                <TouchableOpacity
                  key={option}
                  style={[
                    styles.genderButton,
                    { backgroundColor: colors.inputBackground, borderColor: colors.border },
                    gender === option && { backgroundColor: colors.primary, borderColor: colors.primary }
                  ]}
                  onPress={() => setGender(option)}
                  disabled={isLoading}
                >
                  <Text style={[
                    styles.genderButtonText,
                    { color: colors.text },
                    gender === option && styles.genderButtonTextSelected
                  ]}>
                    {option}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.completeButton, { backgroundColor: colors.primary }, isLoading && styles.disabledButton]}
              onPress={handleComplete}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <>
                  <Icon name="check" size={20} color="#FFFFFF" />
                  <Text style={styles.completeButtonText}>Complete Profile</Text>
                </>
              )}
            </TouchableOpacity>

            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
              * Required fields
            </Text>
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
  formContainer: {
    flex: 1,
    padding: 24,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  sectionSubtitle: {
    fontSize: 15,
    marginBottom: 24,
  },
  label: {
    fontSize: 14,
    marginBottom: 8,
  },
  disclosure: {
    fontSize: 12,
    fontStyle: 'italic',
    marginBottom: 16,
    textAlign: 'center',
    marginTop: -8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    marginBottom: 16,
  },
  selectButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  selectText: {
    fontSize: 16,
  },
  selectPlaceholder: {
    fontSize: 16,
  },
  genderContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
    gap: 10,
  },
  genderButton: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  genderButtonText: {
    fontSize: 15,
    fontWeight: '500',
  },
  genderButtonTextSelected: {
    color: '#FFFFFF',
  },
  completeButton: {
    borderRadius: 25,
    paddingVertical: 14,
    paddingHorizontal: 24,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  disabledButton: {
    opacity: 0.6,
  },
  completeButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  footerText: {
    textAlign: 'center',
    fontSize: 12,
    marginTop: 24,
  },
});

export default ProfileSetupScreen;
