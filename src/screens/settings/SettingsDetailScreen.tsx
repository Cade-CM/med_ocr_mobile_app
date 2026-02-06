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
} from 'react-native';
import { useNavigation, CommonActions } from '@react-navigation/native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { signOut } from '@services/AuthService';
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
import { StorageService } from '@services/StorageService';
import { useTheme } from '../../context/ThemeContext';

const SettingsDetailScreen: React.FC = () => {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const [privacyLockOn, setPrivacyLockOn] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [authTypeName, setAuthTypeName] = useState('Biometrics');
  const [llmOptIn, setLlmOptInState] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [use24HourTime, setUse24HourTime] = useState(false);

  useEffect(() => {
    const loadSettings = async () => {
      const [lockEnabled, bioAvailable, authTypes, llmEnabled, prefs] = await Promise.all([
        isPrivacyLockEnabled(),
        isBiometricAvailable(),
        getSupportedAuthTypes(),
        isLlmOptedIn(),
        StorageService.getUserPreferences(),
      ]);
      setPrivacyLockOn(lockEnabled);
      setBiometricAvailable(bioAvailable);
      setAuthTypeName(getAuthTypeName(authTypes));
      setLlmOptInState(llmEnabled);
      if (prefs) {
        setUse24HourTime(prefs.use24HourTime ?? false);
      }
    };
    loadSettings();
  }, []);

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
  };

  const handle24HourTimeToggle = async (value: boolean) => {
    setUse24HourTime(value);
    const prefs = await StorageService.getUserPreferences();
    await StorageService.saveUserPreferences({
      wakeTime: prefs?.wakeTime || '07:00',
      sleepTime: prefs?.sleepTime || '22:00',
      notificationEnabled: prefs?.notificationEnabled ?? true,
      notificationSound: prefs?.notificationSound ?? true,
      ...prefs,
      use24HourTime: value,
    });
  };

  const handleClearAllMedications = async () => {
    Alert.alert(
      'Clear All Medications',
      'Are you sure you want to delete all medications? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: async () => {
            const meds = await import('@services/StorageService').then(m => m.StorageService.getMedications());
            for (const med of meds) {
              await import('@services/StorageService').then(m => m.StorageService.deleteMedication(String(med.id)));
            }
            Alert.alert('Success', 'All medications have been cleared.');
          },
        },
      ]
    );
  };

  const handleDeleteAccount = async () => {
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
      'Are you absolutely sure? This cannot be undone.',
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
              Alert.alert('Error', `Some errors occurred:\n${result.errors.join('\n')}`);
            }
          },
        },
      ]
    );
  };

  if (isDeleting) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#FF3B30" />
        <Text style={{ marginTop: 16, color: colors.textSecondary }}>Deleting account...</Text>
      </View>
    );
  }

  const SettingRow = ({ 
    icon, 
    label, 
    subtitle,
    onPress, 
    rightElement,
    isDestructive = false 
  }: { 
    icon: string; 
    label: string; 
    subtitle?: string;
    onPress?: () => void; 
    rightElement?: React.ReactNode;
    isDestructive?: boolean;
  }) => (
    <TouchableOpacity 
      style={[styles.settingRow, { borderBottomColor: colors.border }]} 
      onPress={onPress}
      disabled={!onPress && !rightElement}
      activeOpacity={0.7}
    >
      <View style={[styles.iconContainer, { backgroundColor: isDark ? `${colors.primary}20` : '#F0F7FF' }, isDestructive && { backgroundColor: isDark ? 'rgba(255, 59, 48, 0.2)' : '#FFF0F0' }]}>
        <Icon name={icon as any} size={20} color={isDestructive ? '#FF3B30' : colors.primary} />
      </View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingLabel, { color: colors.text }, isDestructive && styles.settingLabelDestructive]}>
          {label}
        </Text>
        {subtitle && <Text style={[styles.settingSubtitle, { color: colors.textSecondary }]}>{subtitle}</Text>}
      </View>
      {rightElement || (onPress && <Icon name="chevron-right" size={22} color={colors.textSecondary} />)}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Settings</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Privacy & Security */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>PRIVACY & SECURITY</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="fingerprint"
              label={`App Lock (${authTypeName})`}
              subtitle="Lock app when backgrounded"
              rightElement={
                <Switch 
                  value={privacyLockOn} 
                  onValueChange={handlePrivacyLockToggle}
                  disabled={!biometricAvailable}
                  trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }}
                />
              }
            />
            <SettingRow
              icon="psychology"
              label="AI Accuracy Assistance"
              subtitle="Skip consent prompt for LLM"
              rightElement={
                <Switch 
                  value={llmOptIn} 
                  onValueChange={handleLlmOptInToggle}
                  trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }}
                />
              }
            />
          </View>
        </View>

        {/* Notifications */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>NOTIFICATIONS</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="notifications"
              label="Medication Reminders"
              onPress={() => navigation.navigate('MedicationReminders' as never)}
            />
            <SettingRow
              icon="schedule"
              label="Alert Times / Quiet Hours"
              onPress={() => navigation.navigate('AlertTimes' as never)}
            />
            <SettingRow
              icon="email"
              label="Email Notifications"
              rightElement={
                <Switch 
                  value={emailNotifications} 
                  onValueChange={setEmailNotifications}
                  trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }}
                />
              }
            />
          </View>
        </View>

        {/* App Preferences */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>APP PREFERENCES</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="schedule"
              label="24-Hour Time"
              subtitle="Use 24-hour format (14:00) instead of 12-hour (2:00 PM)"
              rightElement={
                <Switch 
                  value={use24HourTime} 
                  onValueChange={handle24HourTimeToggle}
                  trackColor={{ false: isDark ? '#555' : '#E0E0E0', true: colors.primary }}
                />
              }
            />
            <SettingRow
              icon="palette"
              label="Theme"
              onPress={() => navigation.navigate('ThemeSettings' as never)}
            />
            <SettingRow
              icon="accessibility"
              label="Accessibility"
              onPress={() => navigation.navigate('AccessibilitySettings' as never)}
            />
            <SettingRow
              icon="language"
              label="Language"
              onPress={() => navigation.navigate('LanguageSettings' as never)}
            />
          </View>
        </View>

        {/* Data Management */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>DATA MANAGEMENT</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="cloud"
              label="Cloud Sync Status"
              onPress={() => navigation.navigate('CloudSync' as never)}
            />
            <SettingRow
              icon="devices"
              label="Manage Devices"
              onPress={() => navigation.navigate('DeviceManagement' as never)}
            />
            <SettingRow
              icon="delete-outline"
              label="Clear All Medications"
              onPress={handleClearAllMedications}
              isDestructive
            />
          </View>
        </View>

        {/* Support */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>SUPPORT</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="help-outline"
              label="Help Center / FAQ"
              onPress={() => navigation.navigate('HelpCenter' as never)}
            />
            <SettingRow
              icon="support-agent"
              label="Contact Support"
              onPress={() => navigation.navigate('ContactSupport' as never)}
            />
            <SettingRow
              icon="bug-report"
              label="Report a Problem"
              onPress={() => navigation.navigate('ReportProblem' as never)}
            />
          </View>
        </View>

        {/* About */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>ABOUT</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="info-outline"
              label="App Version"
              rightElement={<Text style={[styles.versionText, { color: colors.textSecondary }]}>2.3.0</Text>}
            />
            <SettingRow
              icon="description"
              label="Terms of Use"
              onPress={() => navigation.navigate('TermsOfUse' as never)}
            />
            <SettingRow
              icon="policy"
              label="Privacy Policy"
              onPress={() => navigation.navigate('PrivacyPolicy' as never)}
            />
          </View>
        </View>

        {/* Danger Zone */}
        <View style={[styles.section, { marginBottom: 40 }]}>
          <Text style={[styles.sectionTitle, styles.dangerTitle]}>DANGER ZONE</Text>
          <View style={[styles.sectionContent, { backgroundColor: colors.surface }]}>
            <SettingRow
              icon="delete-forever"
              label="Delete Account & All Data"
              onPress={handleDeleteAccount}
              isDestructive
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 60 : 50,
    paddingBottom: 16,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  headerRight: {
    width: 40,
  },
  content: {
    flex: 1,
  },
  section: {
    marginTop: 24,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#8E8E93',
    marginBottom: 8,
    marginLeft: 4,
    letterSpacing: 0.5,
  },
  dangerTitle: {
    color: '#FF3B30',
  },
  sectionContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F5F5',
  },
  iconContainer: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F0F7FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  iconContainerDestructive: {
    backgroundColor: '#FFF0F0',
  },
  settingContent: {
    flex: 1,
  },
  settingLabel: {
    fontSize: 16,
    color: '#333',
  },
  settingLabelDestructive: {
    color: '#FF3B30',
  },
  settingSubtitle: {
    fontSize: 12,
    color: '#8E8E93',
    marginTop: 2,
  },
  versionText: {
    fontSize: 15,
    color: '#8E8E93',
  },
});

export default SettingsDetailScreen;
