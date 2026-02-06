import React, { useState } from 'react';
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
} from 'react-native';
import { Platform } from 'react-native';
import { supabase } from '@config/supabase';
import { useNavigation } from '@react-navigation/native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

const MIN_PASSWORD_LENGTH = 8;

// Supabase error codes/messages for session issues
const REQUIRES_REAUTHENTICATION_PATTERNS = [
  'requires recent login',
  'session_expired',
  'reauthentication required',
  'refresh_token_not_found',
  'Invalid Refresh Token',
];

const ChangePasswordScreen: React.FC = () => {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingNewPassword, setPendingNewPassword] = useState<string | null>(null);

  const clearPasswordFields = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPendingNewPassword(null);
  };

  /**
   * Check if error requires reauthentication
   */
  const requiresReauthentication = (error: any): boolean => {
    const message = (error?.message || error?.code || '').toLowerCase();
    return REQUIRES_REAUTHENTICATION_PATTERNS.some(pattern => 
      message.includes(pattern.toLowerCase())
    );
  };

  /**
   * Reauthenticate user with current password, then retry password update
   */
  const handleReauthenticate = async () => {
    if (!pendingNewPassword || !currentPassword) {
      Alert.alert('Error', 'Please enter your current password to continue.');
      return;
    }

    setIsLoading(true);
    try {
      // Get current user email
      const { data: { session } } = await supabase.auth.getSession();
      const email = session?.user?.email;

      if (!email) {
        throw new Error('Unable to determine your email. Please sign out and sign in again.');
      }

      // Reauthenticate by signing in again
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });

      if (signInError) {
        throw new Error('Current password is incorrect.');
      }

      // Now retry the password update
      const { error: updateError } = await supabase.auth.updateUser({
        password: pendingNewPassword,
      });

      if (updateError) {
        throw updateError;
      }

      clearPasswordFields();
      Alert.alert('Success', 'Password changed successfully!', [
        { text: 'OK', onPress: () => navigation.goBack() }
      ]);
    } catch (e: any) {
      clearPasswordFields();
      Alert.alert('Error', e.message || 'Failed to change password.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleChangePassword = async () => {
    // Validate all fields are filled
    if (!currentPassword || !newPassword || !confirmPassword) {
      Alert.alert('Error', 'Please fill in all fields.');
      return;
    }

    // Validate passwords match
    if (newPassword !== confirmPassword) {
      Alert.alert('Error', 'New passwords do not match.');
      return;
    }

    // Validate password length
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      Alert.alert('Error', `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    setIsLoading(true);
    try {
      // Use Supabase Auth to update password securely on the server
      // Note: Supabase's updateUser doesn't require current password verification
      // If you need current password verification, re-authenticate first
      const { error } = await supabase.auth.updateUser({ 
        password: newPassword 
      });

      if (error) {
        throw error;
      }

      // Clear sensitive data from state immediately after success
      clearPasswordFields();
      
      Alert.alert('Success', 'Password changed successfully!', [
        { text: 'OK', onPress: () => navigation.goBack() }
      ]);
    } catch (e: any) {
      // Check if this is a "requires recent login" error
      if (requiresReauthentication(e)) {
        // Store the new password temporarily for retry after reauthentication
        setPendingNewPassword(newPassword);
        setNewPassword('');
        setConfirmPassword('');
        
        Alert.alert(
          'Session Expired',
          'For security, please verify your current password to continue.',
          [
            { text: 'Cancel', style: 'cancel', onPress: clearPasswordFields },
            { text: 'Continue', onPress: handleReauthenticate }
          ]
        );
      } else {
        // Clear password fields on error for security
        clearPasswordFields();
        
        const message = e.message || 'Failed to change password.';
        Alert.alert('Error', message);
      }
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
            {/* Back Button */}
            <TouchableOpacity 
              style={styles.backButton}
              onPress={() => navigation.goBack()}
              disabled={isLoading}
            >
              <Icon name="chevron-left" size={28} color="#FFFFFF" />
            </TouchableOpacity>

            {/* Lock Icon */}
            <View style={styles.iconContainer}>
              <View style={styles.iconCircle}>
                <Icon name="lock" size={40} color="#FFFFFF" />
              </View>
            </View>
          </View>

          {/* Form Content */}
          <View style={styles.formContainer}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Change Password</Text>

            <Text style={[styles.label, { color: colors.textSecondary }]}>Current Password</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter current password"
              placeholderTextColor={colors.textSecondary}
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry
              editable={!isLoading}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>New Password</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter new password"
              placeholderTextColor={colors.textSecondary}
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              editable={!isLoading}
            />

            <Text style={[styles.label, { color: colors.textSecondary }]}>Confirm New Password</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Confirm new password"
              placeholderTextColor={colors.textSecondary}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              editable={!isLoading}
            />

            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              Password must be at least {MIN_PASSWORD_LENGTH} characters long
            </Text>

            <TouchableOpacity
              style={[styles.submitButton, { backgroundColor: colors.primary }, isLoading && styles.disabledButton]}
              onPress={handleChangePassword}
              disabled={isLoading}
            >
              {isLoading ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={styles.submitButtonText}>Update Password</Text>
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
    backgroundColor: '#F8F9FA',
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
  hint: {
    fontSize: 13,
    color: '#999',
    marginTop: 8,
    textAlign: 'center',
  },
  submitButton: {
    borderRadius: 25,
    paddingVertical: 14,
    paddingHorizontal: 24,
    alignItems: 'center',
    marginTop: 24,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.6,
  },
});

export default ChangePasswordScreen;
