/**
 * Privacy Lock Screen - Biometric/passcode gate for app access
 * 
 * Shown when:
 * - App starts with privacy lock enabled
 * - App returns from background
 * - Idle timeout exceeded
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
  AppState,
  AppStateStatus,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import {
  unlockApp,
  isAppLocked,
  getSupportedAuthTypes,
  getAuthTypeName,
} from '@services/PrivacyLockService';
import { useTheme } from '../../context/ThemeContext';

interface PrivacyLockScreenProps {
  onUnlock: () => void;
}

export const PrivacyLockScreen: React.FC<PrivacyLockScreenProps> = ({ onUnlock }) => {
  const { colors, isDark } = useTheme();
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authTypeName, setAuthTypeName] = useState('Biometrics');
  const [error, setError] = useState<string | null>(null);
  const [authAttempts, setAuthAttempts] = useState(0);
  const authTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    // Get auth type name for display
    getSupportedAuthTypes().then(types => {
      setAuthTypeName(getAuthTypeName(types));
    });
    
    // Auto-prompt on mount with a small delay to ensure UI is ready
    const mountTimer = setTimeout(() => {
      handleUnlock();
    }, 300);

    return () => {
      clearTimeout(mountTimer);
      if (authTimeoutRef.current) {
        clearTimeout(authTimeoutRef.current);
      }
    };
  }, []);

  // Listen for app state changes to re-prompt authentication when app becomes active
  useEffect(() => {
    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, []);

  const handleAppStateChange = useCallback((nextAppState: AppStateStatus) => {
    // When app becomes active from background/inactive, re-prompt authentication
    if (
      appStateRef.current.match(/inactive|background/) &&
      nextAppState === 'active'
    ) {
      // Reset error and re-prompt with a delay
      setError(null);
      setIsAuthenticating(false);
      
      // Small delay before re-prompting
      setTimeout(() => {
        handleUnlock();
      }, 500);
    }
    appStateRef.current = nextAppState;
  }, []);

  const handleUnlock = async () => {
    // Prevent concurrent authentication attempts
    if (isAuthenticating) return;
    
    setIsAuthenticating(true);
    setError(null);
    
    // Set a timeout to reset isAuthenticating if it gets stuck
    authTimeoutRef.current = setTimeout(() => {
      setIsAuthenticating(false);
      setError('Authentication timed out. Tap to try again.');
    }, 30000); // 30 second timeout
    
    try {
      const success = await unlockApp();
      
      // Clear the timeout since we got a response
      if (authTimeoutRef.current) {
        clearTimeout(authTimeoutRef.current);
        authTimeoutRef.current = null;
      }
      
      if (success) {
        onUnlock();
      } else {
        setAuthAttempts(prev => prev + 1);
        setError('Authentication failed. Tap to try again.');
      }
    } catch (err) {
      // Clear the timeout since we got a response
      if (authTimeoutRef.current) {
        clearTimeout(authTimeoutRef.current);
        authTimeoutRef.current = null;
      }
      
      setAuthAttempts(prev => prev + 1);
      setError('Authentication error. Tap to try again.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* App Logo/Icon */}
      <View style={styles.logoContainer}>
        <Image 
          source={require('../../../assets/MedBuddyLogo.png')} 
          style={[styles.logoImage, { tintColor: colors.primary }]}
          resizeMode="contain"
        />
        <Text style={[styles.appName, { color: colors.text }]}>MedBuddy</Text>
      </View>

      {/* Lock icon */}
      <View style={[styles.lockIconContainer, { backgroundColor: isDark ? colors.surface : '#f5f5f5' }]}>
        <MaterialIcons name="lock" size={48} color={colors.textSecondary} />
      </View>

      {/* Message */}
      <Text style={[styles.message, { color: colors.text }]}>
        App Locked
      </Text>
      <Text style={[styles.subMessage, { color: colors.textSecondary }]}>
        Use Face ID or fingerprint to access your medications
      </Text>

      {/* Error message */}
      {error && (
        <View style={[styles.errorContainer, { backgroundColor: isDark ? '#3D2222' : '#FFEBEE' }]}>
          <MaterialIcons name="error-outline" size={20} color="#F44336" />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {/* Unlock button */}
      <TouchableOpacity
        style={[styles.unlockButton, { backgroundColor: colors.primary }]}
        onPress={handleUnlock}
        disabled={isAuthenticating}
      >
        {isAuthenticating ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <>
            <MaterialIcons 
              name={authTypeName.includes('Face') ? 'face' : 'fingerprint'} 
              size={24} 
              color="#fff" 
            />
            <Text style={styles.unlockButtonText}>
              Unlock with {authTypeName}
            </Text>
          </>
        )}
      </TouchableOpacity>

      {/* Security note */}
      <Text style={[styles.securityNote, { color: colors.textSecondary }]}>
        Your medication data is protected
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 48,
  },
  logoImage: {
    width: 100,
    height: 100,
  },
  appName: {
    fontSize: 28,
    fontWeight: '700',
    color: '#333',
    marginTop: 12,
  },
  lockIconContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: '#f5f5f5',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  message: {
    fontSize: 22,
    fontWeight: '600',
    color: '#333',
    marginBottom: 8,
  },
  subMessage: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 32,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFEBEE',
    padding: 12,
    borderRadius: 8,
    marginBottom: 24,
    gap: 8,
  },
  errorText: {
    color: '#F44336',
    fontSize: 14,
  },
  unlockButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2196F3',
    paddingVertical: 16,
    paddingHorizontal: 32,
    borderRadius: 12,
    gap: 12,
    minWidth: 250,
    justifyContent: 'center',
  },
  unlockButtonText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  securityNote: {
    position: 'absolute',
    bottom: 48,
    fontSize: 14,
    color: '#999',
  },
});

export default PrivacyLockScreen;
