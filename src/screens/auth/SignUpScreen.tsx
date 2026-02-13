import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Image,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@types';
import { MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { signupUser, UserResponse } from '@services/BackendService';
import { signInWithGoogle } from '@services/OAuthService';
import { supabase } from '@config/supabase';
import { authStyles as styles } from '../../styles/authStyles';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

// Google OAuth is enabled - configured in Supabase Dashboard
const GOOGLE_OAUTH_ENABLED = true;


type Props = NativeStackScreenProps<RootStackParamList, 'SignUp'>;

const SignUpScreen: React.FC<Props> = ({ navigation }) => {
  const { colors, isDark } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [timeoutError, setTimeoutError] = useState(false);

  // Google OAuth sign-up (uses same flow as sign-in - Supabase creates new users automatically)
  const handleGoogleSignUp = async () => {
    setIsLoading(true);
    try {
      const result = await signInWithGoogle();
      
      if (result.success && result.user) {
        // OAuth successful - session is already set by Supabase
        await AsyncStorage.setItem('isLoggedIn', 'true');
        await AsyncStorage.setItem('authMethod', 'google');
        
        // Check if user has completed their profile
        // Profile data is in users table, not user_profiles
        const { data: profile } = await supabase
          .from('users')
          .select('first_name, last_name')
          .eq('user_key', result.user.id)
          .single();
        
        if (profile?.first_name && profile?.last_name) {
          // Profile already exists - go to Home
          navigation.replace('Home');
        } else {
          // New user or incomplete profile - go to ProfileSetup
          navigation.replace('ProfileSetup', { 
            email: result.user.email || '', 
            authMethod: 'google' 
          });
        }
      } else {
        if (result.error !== 'Sign-in cancelled') {
          Alert.alert('Sign-Up Failed', result.error || 'Failed to sign up with Google');
        }
      }
    } catch (error: any) {
      logger.error('Google Sign-Up error:', error);
      Alert.alert('Error', 'An unexpected error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignUp = async () => {
      if (!email.trim()) {
        Alert.alert('Missing Email', 'Please enter your email address.');
        return;
      }
      const trimmedEmail = email.trim().toLowerCase();
      const emailRegex = /\S+@\S+\.\S+/;
      if (!emailRegex.test(trimmedEmail)) {
        Alert.alert('Invalid Email', 'Please enter a valid email address.');
        return;
      }
      if (!password) {
        Alert.alert('Missing Password', 'Please enter a password.');
        return;
      }
      if (password.length < 8) {
        Alert.alert('Weak Password', 'Password should be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        Alert.alert('Password Mismatch', 'Passwords do not match.');
        return;
      }
      setIsLoading(true);
      setTimeoutError(false);
      try {
        // Note: user_key is set by Supabase Auth (uses auth.uid() UUID)
        const request = {
          email: trimmedEmail,
          display_name: '',
          password,
          first_name: '',
          last_name: ''
        };
        const timeoutPromise = new Promise<never>((_, reject) => setTimeout(() => {
          setTimeoutError(true);
          reject(new Error('Request timed out. Please check your internet connection and try again.'));
        }, 10000));
        const user: UserResponse = await Promise.race([signupUser(request), timeoutPromise]);
        logger.info('Sign up successful', { userId: user.user_key });
        
        // Check if we have an active session (email confirmation may be required)
        const { data: { session } } = await supabase.auth.getSession();
        
        if (session) {
          // Session active - proceed to profile setup
          await AsyncStorage.setItem('isLoggedIn', 'true');
          await AsyncStorage.setItem('authMethod', 'email');
          navigation.replace('ProfileSetup', { email: trimmedEmail, authMethod: 'email' });
        } else {
          // No session - email confirmation likely required
          const message = 'Account created! Please check your email to confirm your account, then sign in.';
          if (Platform.OS === 'web') {
            window.alert(message);
          } else {
            Alert.alert('Check Your Email', message);
          }
          navigation.replace('Login');
        }
      } catch (error: any) {
        logger.error('Error during sign up:', error);
        let message = 'Failed to create account. Please try again.';
        if (timeoutError) {
          message = 'Sign-up request timed out. Please check your internet connection and try again.';
        } else if (error?.message) {
          message = error.message;
        }
        if (Platform.OS === 'web') {
          window.alert(message);
        } else {
          Alert.alert('Error', message);
        }
      } finally {
        setIsLoading(false);
      }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView 
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.content}>
          {/* Logo/Icon */}
          <View style={styles.logoContainer}>
            <Image
              source={require('../../../assets/MedBuddyLogo.png')}
              style={[styles.logoImage, { tintColor: colors.primary }]}
            />
            <Text style={[styles.title, { color: colors.primary }]}>MedBuddy</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Create your account</Text>
          </View>

          {/* Show loading spinner if signing up */}
          {isLoading && (
            <View style={{ alignItems: 'center', marginVertical: 16 }}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={{ marginTop: 8, color: colors.text }}>Creating account...</Text>
            </View>
          )}

          {/* Sign Up Form */}
          <View style={[styles.formContainer, { backgroundColor: colors.surface }]}>
            <Text style={[styles.label, { color: colors.text }]}>Email</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, borderColor: colors.border, color: colors.text }]}
              placeholder="Enter your email"
              placeholderTextColor={colors.textSecondary}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
              editable={!isLoading}
            />

            <Text style={[styles.label, { color: colors.text }]}>Password</Text>
            <View style={[styles.passwordContainer, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
              <TextInput
                style={[styles.passwordInput, { color: colors.text }]}
                placeholder="Enter your password"
                placeholderTextColor={colors.textSecondary}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                editable={!isLoading}
              />
              <TouchableOpacity
                style={styles.eyeIcon}
                onPress={() => setShowPassword(!showPassword)}
              >
                <MaterialIcons
                  name={showPassword ? 'visibility' : 'visibility-off'}
                  size={24}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <Text style={[styles.label, { color: colors.text }]}>Confirm Password</Text>
            <View style={[styles.passwordContainer, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
              <TextInput
                style={[styles.passwordInput, { color: colors.text }]}
                placeholder="Confirm your password"
                placeholderTextColor={colors.textSecondary}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry={!showConfirmPassword}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={handleSignUp}
                editable={!isLoading}
              />
              <TouchableOpacity
                style={styles.eyeIcon}
                onPress={() => setShowConfirmPassword(!showConfirmPassword)}
              >
                <MaterialIcons
                  name={showConfirmPassword ? 'visibility' : 'visibility-off'}
                  size={24}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.primaryButton, { backgroundColor: colors.primary }, isLoading && styles.disabledButton]}
              onPress={handleSignUp}
              disabled={isLoading}
            >
              <Text style={styles.primaryButtonText}>
                {isLoading ? 'Creating Account...' : 'Sign Up'}
              </Text>
            </TouchableOpacity>

            {/* Divider and Social Sign-Up */}
            {GOOGLE_OAUTH_ENABLED && (
              <>
                <View style={styles.dividerContainer}>
                  <View style={[styles.divider, { backgroundColor: colors.border }]} />
                  <Text style={[styles.dividerText, { color: colors.textSecondary }]}>Or Sign Up With</Text>
                  <View style={[styles.divider, { backgroundColor: colors.border }]} />
                </View>

                <View style={styles.socialButtonsContainer}>
                  <TouchableOpacity
                    style={styles.socialButton}
                    onPress={handleGoogleSignUp}
                    disabled={isLoading}
                  >
                    <View style={[styles.socialCircle, styles.googleCircle]}>
                      <Text style={styles.socialIconText}>G</Text>
                    </View>
                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>Google</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* Toggle to Sign In */}
            <View style={styles.toggleContainer}>
              <Text style={[styles.toggleText, { color: colors.textSecondary }]}>Already have an account?</Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('Login')}
                disabled={isLoading}
              >
                <Text style={[styles.toggleLink, { color: colors.primary }]}>Sign In</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Footer */}
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>
            Your information is stored securely
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

export default SignUpScreen;
