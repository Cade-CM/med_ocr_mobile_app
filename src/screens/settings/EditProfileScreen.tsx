import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
  ScrollView,
  ActivityIndicator,
  Image,
  BackHandler,
  Modal,
} from 'react-native';
import { Platform } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as BackendService from '@services/BackendService';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

// Format phone number as +1 (XXX) XXX-XXXX
const formatPhoneNumber = (value: string): string => {
  // Remove all non-digit characters except +
  const digits = value.replace(/[^\d]/g, '');
  
  // Limit to 11 digits (1 + 10 digit phone number)
  const limitedDigits = digits.slice(0, 11);
  
  if (limitedDigits.length === 0) return '';
  
  // Handle the formatting
  let formatted = '+1 ';
  
  // Remove leading 1 if present (we'll add it)
  const phoneDigits = limitedDigits.startsWith('1') ? limitedDigits.slice(1) : limitedDigits;
  
  if (phoneDigits.length === 0) return '+1 ';
  if (phoneDigits.length <= 3) {
    formatted += `(${phoneDigits}`;
  } else if (phoneDigits.length <= 6) {
    formatted += `(${phoneDigits.slice(0, 3)}) ${phoneDigits.slice(3)}`;
  } else {
    formatted += `(${phoneDigits.slice(0, 3)}) ${phoneDigits.slice(3, 6)}-${phoneDigits.slice(6, 10)}`;
  }
  
  return formatted;
};

// Strip phone formatting for storage
const stripPhoneFormatting = (value: string): string => {
  return value.replace(/[^\d+]/g, '');
};

const EditProfileScreen: React.FC = () => {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [birthDate, setBirthDate] = useState<Date | null>(null);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [gender, setGender] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [originalData, setOriginalData] = useState<any>(null);

  useEffect(() => {
    loadProfile();
  }, []);

  // Handle hardware back button
  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        handleBack();
        return true;
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [hasChanges, firstName, lastName, email, username, gender])
  );

  const loadProfile = async () => {
    try {
      setIsLoadingProfile(true);
      const profile = await BackendService.fetchUserProfile();
      const data = {
        firstName: profile.first_name || '',
        lastName: profile.last_name || '',
        email: profile.email || '',
        username: profile.nickname || '',
        gender: profile.gender || '',
        phoneNumber: profile.phone_number || '',
        birthDate: profile.birth_date || null,
      };
      setFirstName(data.firstName);
      setLastName(data.lastName);
      setEmail(data.email);
      setUsername(data.username);
      setGender(data.gender);
      // Format phone number when loading
      setPhoneNumber(data.phoneNumber ? formatPhoneNumber(data.phoneNumber) : '');
      if (data.birthDate) {
        setBirthDate(new Date(data.birthDate));
      }
      setOriginalData(data);

      // Use avatar_url from profile (synced across devices)
      if (profile.avatar_url) {
        setProfilePhoto(profile.avatar_url);
      }
    } catch (error) {
      logger.error('Error loading profile:', error);
    } finally {
      setIsLoadingProfile(false);
    }
  };

  // Check for changes whenever form values change
  useEffect(() => {
    if (originalData) {
      const currentBirthDate = birthDate ? birthDate.toISOString().split('T')[0] : null;
      const changed = 
        firstName !== originalData.firstName ||
        lastName !== originalData.lastName ||
        email !== originalData.email ||
        username !== originalData.username ||
        gender !== originalData.gender ||
        phoneNumber !== originalData.phoneNumber ||
        currentBirthDate !== originalData.birthDate;
      setHasChanges(changed);
    }
  }, [firstName, lastName, email, username, gender, phoneNumber, birthDate, originalData]);

  const handleBack = async () => {
    if (hasChanges) {
      await saveProfile();
    }
    navigation.goBack();
  };

  const saveProfile = async () => {
    if (!firstName.trim() || !lastName.trim()) {
      Alert.alert('Required Fields', 'First name and last name are required.');
      return false;
    }

    try {
      setIsSaving(true);
      
      await BackendService.updateUserProfile({
        first_name: firstName,
        last_name: lastName,
        email: email,
        nickname: username.trim() || null,
        gender: gender || null,
        phone_number: stripPhoneFormatting(phoneNumber) || null,
        birth_date: birthDate ? birthDate.toISOString().split('T')[0] : null,
      });
      
      setOriginalData({
        firstName,
        lastName,
        email,
        username,
        gender,
        phoneNumber,
        birthDate: birthDate ? birthDate.toISOString().split('T')[0] : null,
      });
      setHasChanges(false);
      return true;
    } catch (e: any) {
      logger.error('Error saving profile:', e);
      Alert.alert('Error', e.message || 'Failed to save profile.');
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handlePickPhoto = async () => {
    Alert.alert(
      'Change Profile Photo',
      'Choose an option',
      [
        {
          text: 'Take Photo',
          onPress: () => pickImage('camera'),
        },
        {
          text: 'Choose from Library',
          onPress: () => pickImage('library'),
        },
        {
          text: 'Remove Photo',
          style: 'destructive',
          onPress: removePhoto,
        },
        {
          text: 'Cancel',
          style: 'cancel',
        },
      ]
    );
  };

  const pickImage = async (source: 'camera' | 'library') => {
    try {
      let result;
      
      if (source === 'camera') {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Camera permission is needed to take photos.');
          return;
        }
        result = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.5,
          exif: false,
          cameraType: ImagePicker.CameraType.front,
        });
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Permission Required', 'Photo library permission is needed to select photos.');
          return;
        }
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.5,
          exif: false,
        });
      }

      if (!result.canceled && result.assets[0]) {
        const photoUri = result.assets[0].uri;
        
        // Show local preview immediately
        setProfilePhoto(photoUri);
        setIsUploadingPhoto(true);
        
        try {
          // Upload to Supabase Storage
          const avatarUrl = await BackendService.uploadAvatar(photoUri);
          setProfilePhoto(avatarUrl);
        } catch (uploadError) {
          logger.error('Error uploading photo:', uploadError);
          Alert.alert('Upload Failed', 'Failed to sync photo. Please try again.');
        } finally {
          setIsUploadingPhoto(false);
        }
      }
    } catch (error) {
      console.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to select photo. Please try again.');
    }
  };

  const removePhoto = async () => {
    try {
      setIsUploadingPhoto(true);
      await BackendService.deleteAvatar();
      setProfilePhoto(null);
    } catch (error) {
      console.error('Error removing photo:', error);
      Alert.alert('Error', 'Failed to remove photo. Please try again.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  if (isLoadingProfile) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ marginTop: 16, color: colors.textSecondary }}>Loading profile...</Text>
      </View>
    );
  }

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
          {/* Header with Background and Profile Photo */}
          <View style={[styles.headerGradient, { backgroundColor: colors.primary }]}>
            {/* Back Button */}
            <TouchableOpacity 
              style={styles.backButton}
              onPress={handleBack}
              disabled={isSaving}
            >
              <Icon name="chevron-left" size={28} color="#FFFFFF" />
            </TouchableOpacity>

            {/* Profile Photo */}
            <TouchableOpacity 
              style={styles.photoContainer}
              onPress={handlePickPhoto}
              activeOpacity={0.8}
            >
              <View style={styles.avatarContainer}>
                {profilePhoto ? (
                  <Image source={{ uri: profilePhoto }} style={styles.avatarImage} />
                ) : (
                  <Text style={styles.avatarText}>
                    {firstName?.[0]?.toUpperCase() || ''}
                    {lastName?.[0]?.toUpperCase() || ''}
                  </Text>
                )}
              </View>
              {/* Camera Badge */}
              <View style={[styles.cameraBadge, { backgroundColor: colors.primary }]}>
                <Icon name="edit" size={14} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
          </View>

          {/* Form Content */}
          <View style={[styles.formContainer, { backgroundColor: colors.background }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Edit Profile</Text>

            <Text style={[styles.label, { color: colors.textSecondary }]}>First Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your first name"
              placeholderTextColor={colors.textSecondary}
              value={firstName}
              onChangeText={setFirstName}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="next"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Last Name</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your last name"
              placeholderTextColor={colors.textSecondary}
              value={lastName}
              onChangeText={setLastName}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="next"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Nickname (Optional)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter a nickname"
              placeholderTextColor={colors.textSecondary}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="next"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your email"
              placeholderTextColor={colors.textSecondary}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              returnKeyType="next"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Phone Number</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="+1 (XXX) XXX-XXXX"
              placeholderTextColor={colors.textSecondary}
              value={phoneNumber}
              onChangeText={(text) => setPhoneNumber(formatPhoneNumber(text))}
              keyboardType="phone-pad"
              returnKeyType="next"
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Birth Date</Text>
            <TouchableOpacity 
              style={[styles.selectInput, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}
              onPress={() => setShowDatePicker(true)}
            >
              <Text style={birthDate ? [styles.selectText, { color: colors.text }] : [styles.selectPlaceholder, { color: colors.textSecondary }]}>
                {birthDate ? birthDate.toLocaleDateString('en-US', { 
                  year: 'numeric', 
                  month: 'long', 
                  day: 'numeric' 
                }) : 'Select date'}
              </Text>
              <Icon name="calendar-today" size={20} color={colors.textSecondary} />
            </TouchableOpacity>

            {showDatePicker && (
              Platform.OS === 'ios' ? (
                <Modal
                  transparent={true}
                  animationType="slide"
                  visible={showDatePicker}
                  onRequestClose={() => setShowDatePicker(false)}
                >
                  <View style={styles.datePickerModal}>
                    <View style={[styles.datePickerContainer, { backgroundColor: colors.surface }]}>
                      <View style={[styles.datePickerHeader, { borderBottomColor: colors.border }]}>
                        <TouchableOpacity onPress={() => setShowDatePicker(false)}>
                          <Text style={[styles.datePickerCancel, { color: colors.textSecondary }]}>Cancel</Text>
                        </TouchableOpacity>
                        <Text style={[styles.datePickerTitle, { color: colors.text }]}>Select Birth Date</Text>
                        <TouchableOpacity onPress={() => setShowDatePicker(false)}>
                          <Text style={[styles.datePickerDone, { color: colors.primary }]}>Done</Text>
                        </TouchableOpacity>
                      </View>
                      <DateTimePicker
                        value={birthDate || new Date(2000, 0, 1)}
                        mode="date"
                        display="spinner"
                        onChange={(event: DateTimePickerEvent, selectedDate?: Date) => {
                          if (selectedDate) {
                            setBirthDate(selectedDate);
                          }
                        }}
                        maximumDate={new Date()}
                        minimumDate={new Date(1900, 0, 1)}
                        themeVariant={isDark ? 'dark' : 'light'}
                      />
                    </View>
                  </View>
                </Modal>
              ) : (
                <DateTimePicker
                  value={birthDate || new Date(2000, 0, 1)}
                  mode="date"
                  display="default"
                  onChange={(event: DateTimePickerEvent, selectedDate?: Date) => {
                    setShowDatePicker(false);
                    if (event.type === 'set' && selectedDate) {
                      setBirthDate(selectedDate);
                    }
                  }}
                  maximumDate={new Date()}
                  minimumDate={new Date(1900, 0, 1)}
                />
              )
            )}

            <Text style={[styles.label, { color: colors.textSecondary }]}>Gender</Text>
            <TouchableOpacity 
              style={[styles.selectInput, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}
              onPress={() => {
                Alert.alert(
                  'Select Gender',
                  '',
                  [
                    { text: 'Male', onPress: () => setGender('Male') },
                    { text: 'Female', onPress: () => setGender('Female') },
                    { text: 'Other', onPress: () => setGender('Other') },
                    { text: 'Prefer not to say', onPress: () => setGender('Prefer not to say') },
                    { text: 'Cancel', style: 'cancel' },
                  ]
                );
              }}
            >
              <Text style={gender ? [styles.selectText, { color: colors.text }] : [styles.selectPlaceholder, { color: colors.textSecondary }]}>
                {gender || 'Select gender'}
              </Text>
              <Icon name="arrow-drop-down" size={24} color={colors.textSecondary} />
            </TouchableOpacity>

            {/* Change Password Button */}
            <TouchableOpacity
              style={[styles.changePasswordButton, { backgroundColor: colors.primary }]}
              onPress={() => navigation.navigate('ChangePasswordScreen' as never)}
            >
              <Text style={styles.changePasswordText}>Change Password</Text>
              <Icon name="lock" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </ScrollView>

        {/* Saving Indicator */}
        {isSaving && (
          <View style={[styles.savingOverlay, { backgroundColor: isDark ? 'rgba(30, 30, 30, 0.95)' : 'rgba(255, 255, 255, 0.95)' }]}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.savingText, { color: colors.primary }]}>Saving...</Text>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  headerGradient: {
    height: 220,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingBottom: 30,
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
  photoContainer: {
    position: 'relative',
  },
  avatarContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    borderRadius: 50,
  },
  avatarText: {
    fontSize: 32,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  formContainer: {
    flex: 1,
    padding: 24,
  },
  sectionTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 24,
  },
  label: {
    fontSize: 14,
    color: '#666',
    marginBottom: 8,
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 14,
    fontSize: 16,
    marginBottom: 16,
    color: '#333',
  },
  selectInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 14,
    marginBottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  selectText: {
    fontSize: 16,
    color: '#333',
  },
  selectPlaceholder: {
    fontSize: 16,
    color: '#999',
  },
  changePasswordButton: {
    borderRadius: 25,
    paddingVertical: 14,
    paddingHorizontal: 24,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
    gap: 8,
  },
  changePasswordText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  savingOverlay: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 50 : 30,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  savingText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#007AFF',
  },
  datePickerModal: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  datePickerContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 30,
  },
  datePickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  datePickerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  datePickerCancel: {
    fontSize: 16,
    color: '#999',
  },
  datePickerDone: {
    fontSize: 16,
    color: '#007AFF',
    fontWeight: '600',
  },
});

export default EditProfileScreen;
