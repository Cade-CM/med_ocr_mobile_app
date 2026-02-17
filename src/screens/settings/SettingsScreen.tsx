import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Switch,
  Alert,
  ActivityIndicator,
  Platform,
  Image,
} from 'react-native';
import { useNavigation, CommonActions } from '@react-navigation/native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { signOut, getCurrentUserKey } from '@services/AuthService';
import { fetchUserProfile, UserProfile } from '@services/BackendService';
import { 
  isPrivacyLockEnabled, 
  setPrivacyLockEnabled, 
  isBiometricAvailable,
  getSupportedAuthTypes,
  getAuthTypeName,
} from '@services/PrivacyLockService';
import { 
  deleteAccountAndAllData, 
  getDataDeletionSummary,
  exportUserData,
} from '@services/AccountDeletionService';
import { setLlmOptIn, isLlmOptedIn } from '@components/LlmConsentModal';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

const PROFILE_PHOTO_KEY = '@profile_photo_';

const SettingsScreen: React.FC = () => {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const [privacyLockOn, setPrivacyLockOn] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [authTypeName, setAuthTypeName] = useState('Biometrics');
  const [llmOptIn, setLlmOptInState] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);

  useEffect(() => {
    // Load settings on mount
    const loadSettings = async () => {
      const [lockEnabled, bioAvailable, authTypes, llmEnabled] = await Promise.all([
        isPrivacyLockEnabled(),
        isBiometricAvailable(),
        getSupportedAuthTypes(),
        isLlmOptedIn(),
      ]);
      setPrivacyLockOn(lockEnabled);
      setBiometricAvailable(bioAvailable);
      setAuthTypeName(getAuthTypeName(authTypes));
      setLlmOptInState(llmEnabled);
    };
    loadSettings();
  }, []);

  // Load user profile
  useEffect(() => {
    const loadProfile = async () => {
      try {
        setProfileLoading(true);
        const profile = await fetchUserProfile();
        setUserProfile(profile);
        
        // Load saved profile photo
        const userKey = await getCurrentUserKey();
        if (userKey) {
          const savedPhoto = await AsyncStorage.getItem(PROFILE_PHOTO_KEY + userKey);
          if (savedPhoto) {
            setProfilePhoto(savedPhoto);
          }
        }
      } catch (error) {
        logger.error('Error loading profile', error);
      } finally {
        setProfileLoading(false);
      }
    };
    loadProfile();
  }, []);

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
        });
      }

      if (!result.canceled && result.assets[0]) {
        const photoUri = result.assets[0].uri;
        setProfilePhoto(photoUri);
        
        // Save to AsyncStorage
        const userKey = await getCurrentUserKey();
        if (userKey) {
          await AsyncStorage.setItem(PROFILE_PHOTO_KEY + userKey, photoUri);
        }
      }
    } catch (error) {
      logger.error('Error picking image', error);
      Alert.alert('Error', 'Failed to select photo. Please try again.');
    }
  };

  const removePhoto = async () => {
    setProfilePhoto(null);
    const userKey = await getCurrentUserKey();
    if (userKey) {
      await AsyncStorage.removeItem(PROFILE_PHOTO_KEY + userKey);
    }
  };

  const handlePrivacyLockToggle = async (value: boolean) => {
    if (value && !biometricAvailable) {
      Alert.alert(
        'Biometrics Not Available',
        'Please set up Face ID, Touch ID, or a device passcode in your device settings first.'
      );
      return;
    }
    await setPrivacyLockEnabled(value);
    setPrivacyLockOn(value);
  };

  const handleLlmOptInToggle = async (value: boolean) => {
    await setLlmOptIn(value);
    setLlmOptInState(value);
    if (!value) {
      Alert.alert('AI Assistance Disabled', 'You will be asked for consent each time you use "Improve Accuracy".');
    }
  };

  const handleClearAllMedications = async () => {
    // Remove all medications using StorageService to ensure consistency
    const meds = await import('@services/StorageService').then(m => m.StorageService.getMedications());
    for (const med of meds) {
      await import('@services/StorageService').then(m => m.StorageService.deleteMedication(String(med.id)));
    }
    alert('All medications have been cleared.');
  };

  const handleDeleteAccount = async () => {
    // First, get summary of what will be deleted
    const summary = await getDataDeletionSummary();
    
    Alert.alert(
      'Delete Account & All Data',
      `This will permanently delete:\n\n` +
      `• ${summary?.medicationCount || 0} medications\n` +
      `• ${summary?.adherenceCount || 0} adherence records\n` +
      `• ${summary?.scheduleCount || 0} schedules\n` +
      `• Your profile and account\n\n` +
      `This action cannot be undone!`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Export Data First',
          onPress: async () => {
            const data = await exportUserData();
            if (data) {
              // In production, you'd save this to a file or send via email
              Alert.alert('Data Exported', 'Your data has been prepared for export.');
            }
          },
        },
        {
          text: 'Delete Everything',
          style: 'destructive',
          onPress: () => confirmDeleteAccount(),
        },
      ]
    );
  };

  const confirmDeleteAccount = () => {
    Alert.alert(
      'Final Confirmation',
      'Type DELETE to confirm you want to permanently delete your account and all data.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            const result = await deleteAccountAndAllData();
            setIsDeleting(false);
            
            if (result.success) {
              Alert.alert('Account Deleted', 'Your account and all data have been deleted.', [
                {
                  text: 'OK',
                  onPress: () => {
                    navigation.dispatch(
                      CommonActions.reset({
                        index: 0,
                        routes: [{ name: 'Login' as never }],
                      })
                    );
                  },
                },
              ]);
            } else {
              Alert.alert('Deletion Incomplete', `Some errors occurred:\n${result.errors.join('\n')}`);
            }
          },
        },
      ]
    );
  };

  const handleSignOut = () => {
    const doSignOut = async () => {
      try {
        // Use centralized signOut which:
        // - Triggers auth state listener to clear in-memory state
        // - Unsubscribes from Realtime channels
        // - Clears AsyncStorage cached data
        // - Clears SecureStore tokens
        await signOut();
        navigation.dispatch(
          CommonActions.reset({
            index: 0,
            routes: [{ name: 'Login' as never }],
          })
        );
      } catch (error) {
        logger.error('Error signing out', error);
        if (Platform.OS === 'web') {
          window.alert('Failed to sign out. Please try again.');
        } else {
          Alert.alert('Error', 'Failed to sign out. Please try again.');
        }
      }
    };

    // Use window.confirm on web, Alert on native
    if (Platform.OS === 'web') {
      if (window.confirm('Are you sure you want to sign out?')) {
        doSignOut();
      }
    } else {
      Alert.alert(
        'Sign Out',
        'Are you sure you want to sign out?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign Out',
            style: 'destructive',
            onPress: doSignOut,
          },
        ]
      );
    }
  };

  if (isDeleting) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#FF3B30" />
        <Text style={{ marginTop: 16, color: colors.textSecondary }}>Deleting account...</Text>
      </View>
    );
  }

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* User Profile Header */}
      <View style={[styles.profileHeader, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity onPress={handlePickPhoto} activeOpacity={0.8}>
          <View style={[styles.avatarContainer, { backgroundColor: colors.primary }]}>
            {profileLoading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : profilePhoto ? (
              <Image source={{ uri: profilePhoto }} style={styles.avatarImage} />
            ) : (
              <Text style={styles.avatarText}>
                {userProfile?.first_name?.[0]?.toUpperCase() || ''}
                {userProfile?.last_name?.[0]?.toUpperCase() || ''}
              </Text>
            )}
            {/* Camera icon overlay */}
            <View style={[styles.cameraIconContainer, { backgroundColor: colors.primary }]}>
              <Icon name="camera-alt" size={14} color="#FFFFFF" />
            </View>
          </View>
        </TouchableOpacity>
        <Text style={[styles.profileName, { color: colors.text }]}>
          {profileLoading 
            ? 'Loading...' 
            : `${userProfile?.first_name || ''} ${userProfile?.last_name || ''}`.trim() || 'User'}
        </Text>
        <Text style={[styles.profileEmail, { color: colors.textSecondary }]}>
          {userProfile?.email || ''}
        </Text>
        <TouchableOpacity 
          style={[styles.editProfileButton, { backgroundColor: colors.primary }]}
          onPress={() => navigation.navigate('EditProfileScreen' as never)}
        >
          <Text style={styles.editProfileButtonText}>Edit Profile</Text>
        </TouchableOpacity>
      </View>

      {/* 1. Account & Profile */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Account & Profile</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('EditProfileScreen' as never)}>
          <Icon name="person" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Edit Profile</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('ChangePasswordScreen' as never)}>
          <Icon name="lock" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Change Password</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={handleSignOut}>
          <Icon name="logout" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Sign Out</Text>
        </TouchableOpacity>
      </View>

      {/* 2. Personal & Health Data */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Personal & Health Data</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('Demographics' as never)}>
          <Icon name="badge" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Demographics</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('MedicationManagement' as never)}>
          <Icon name="medication" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Medications</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('CareTeam' as never)}>
          <Icon name="group" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Care Team Contacts</Text>
        </TouchableOpacity>
      </View>

      {/* 3. Privacy & Security */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Privacy & Security</Text>
        <View style={[styles.row, { borderBottomColor: colors.border }]}>
          <Icon name="fingerprint" size={24} color={colors.primary} />
          <View style={styles.rowContent}>
            <Text style={[styles.rowText, { color: colors.primary }]}>App Lock ({authTypeName})</Text>
            <Text style={[styles.rowSubtext, { color: colors.textSecondary }]}>Lock app when backgrounded</Text>
          </View>
          <Switch 
            value={privacyLockOn} 
            onValueChange={handlePrivacyLockToggle}
            disabled={!biometricAvailable}
            trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }}
          />
        </View>
        <View style={[styles.row, { borderBottomColor: colors.border }]}>
          <Icon name="psychology" size={24} color={colors.primary} />
          <View style={styles.rowContent}>
            <Text style={[styles.rowText, { color: colors.primary }]}>AI Accuracy Assistance</Text>
            <Text style={[styles.rowSubtext, { color: colors.textSecondary }]}>Skip consent prompt for LLM</Text>
          </View>
          <Switch 
            value={llmOptIn} 
            onValueChange={handleLlmOptInToggle}
            trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }}
          />
        </View>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('AppPermissions' as never)}>
          <Icon name="security" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>App Permissions</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('PrivacyPolicy' as never)}>
          <Icon name="policy" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Privacy Policy</Text>
        </TouchableOpacity>
      </View>

      {/* 4. Notifications */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Notifications</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('MedicationReminders' as never)}>
          <Icon name="notifications" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Medication Reminders</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('AlertTimes' as never)}>
          <Icon name="schedule" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Alert Times / Quiet Hours</Text>
        </TouchableOpacity>
        <View style={[styles.row, { borderBottomColor: colors.border }]}>
          <Icon name="email" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Email Notifications</Text>
          <Switch value={true} onValueChange={() => {}} trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }} />
        </View>
        {/* Clear All Medications Button (styled like Delete Account) */}
        <TouchableOpacity style={[styles.deleteButton, { borderBottomColor: colors.border }]} onPress={handleClearAllMedications}>
          <Icon name="delete" size={24} color="#FF3B30" />
          <Text style={[styles.rowText, { color: '#FF3B30' }]}>Clear All Medications</Text>
        </TouchableOpacity>
      </View>

      {/* 5. App Preferences */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>App Preferences</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('ThemeSettings' as never)}>
          <Icon name="palette" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Theme</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('AccessibilitySettings' as never)}>
          <Icon name="accessibility" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Accessibility</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('LanguageSettings' as never)}>
          <Icon name="language" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Language</Text>
        </TouchableOpacity>
      </View>

      {/* 6. Connected Devices & Integrations */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Connected Devices & Integrations</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('DeviceManagement' as never)}>
          <Icon name="devices" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Manage Devices</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('CloudSync' as never)}>
          <Icon name="cloud" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Cloud Sync Status</Text>
        </TouchableOpacity>
      </View>

      {/* 7. Support */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Support</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('HelpCenter' as never)}>
          <Icon name="help" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Help Center / FAQ</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('ContactSupport' as never)}>
          <Icon name="support-agent" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Contact Support</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('ReportProblem' as never)}>
          <Icon name="bug-report" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Report a Problem</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('AppTutorials' as never)}>
          <Icon name="school" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>App Tutorials</Text>
        </TouchableOpacity>
      </View>

      {/* 8. About */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>About</Text>
        <View style={[styles.row, { borderBottomColor: colors.border }]}>
          <Icon name="info" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>App Version: 1.0.0</Text>
        </View>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('TermsOfUse' as never)}>
          <Icon name="description" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Terms of Use</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('PrivacyPolicy' as never)}>
          <Icon name="policy" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Privacy Policy</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={() => navigation.navigate('OpenSourceLicenses' as never)}>
          <Icon name="code" size={24} color={colors.primary} />
          <Text style={[styles.rowText, { color: colors.primary }]}>Open Source Licenses</Text>
        </TouchableOpacity>
      </View>

      {/* 9. Danger Zone */}
      <View style={[styles.section, { marginBottom: 48 }]}>
        <Text style={[styles.sectionTitle, { color: '#FF3B30' }]}>Danger Zone</Text>
        <TouchableOpacity style={[styles.row, { borderBottomColor: colors.border }]} onPress={handleDeleteAccount}>
          <Icon name="delete-forever" size={24} color="#FF3B30" />
          <Text style={[styles.rowText, { color: '#FF3B30' }]}>Delete Account & All Data</Text>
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
  profileHeader: {
    alignItems: 'center',
    paddingVertical: 32,
    paddingHorizontal: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    marginBottom: 16,
  },
  avatarContainer: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
    position: 'relative',
  },
  avatarImage: {
    width: 90,
    height: 90,
    borderRadius: 45,
  },
  avatarText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  cameraIconContainer: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  profileName: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  profileEmail: {
    fontSize: 14,
    color: '#666',
    marginBottom: 16,
  },
  editProfileButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 20,
  },
  editProfileButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  section: {
    marginBottom: 32,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 16,
    color: '#333',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  rowContent: {
    flex: 1,
    marginLeft: 16,
  },
  rowText: {
    marginLeft: 16,
    fontSize: 16,
    color: '#007AFF',
    fontWeight: '500',
  },
  rowSubtext: {
    marginLeft: 16,
    fontSize: 12,
    color: '#666',
    marginTop: 2,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
});

export default SettingsScreen;