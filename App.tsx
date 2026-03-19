import React, { useState, useEffect, useRef } from 'react';
import { AppDataProvider } from './src/context/AppDataContext';
import { ThemeProvider, useTheme } from './src/context/ThemeContext';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { RootStackParamList } from './src/types';
import { TouchableOpacity, Text, AppState, AppStateStatus, View, Alert, Linking, Platform } from 'react-native';
import { supabase } from './src/config/supabase';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NotificationService } from './src/services/notifications';
import { navigationRef } from './src/services/NavigationService';
import * as Notifications from 'expo-notifications';

// Screens - Auth
import SplashScreen from './src/screens/auth/SplashScreen';
import LoginScreen from './src/screens/auth/LoginScreen';
import SignUpScreen from './src/screens/auth/SignUpScreen';
import ProfileSetupScreen from './src/screens/auth/ProfileSetupScreen';
import { PrivacyLockScreen } from './src/screens/auth/PrivacyLockScreen';
import NotificationSetupScreen, { isFirstLaunch } from './src/screens/auth/NotificationSetupScreen';
import { isBiometricAvailable } from './src/services/PrivacyLockService';

// Screens - Medications
import HomeScreen from './src/screens/medications/HomeScreen';
import MedicationReviewScreen from './src/screens/medications/MedicationReviewScreen';
import MedicationScheduleScreen from './src/screens/medications/MedicationScheduleScreen';
import MedicationDetailsScreen from './src/screens/medications/MedicationDetailsScreen';
import MedicationConfirmationScreen from './src/screens/medications/MedicationConfirmationScreen';
import LinkRFIDScreen from './src/screens/medications/LinkRFIDScreen';

// Screens - Capture
import LabelCaptureScreen from './src/screens/capture/LabelCaptureScreen';
import LiveScannerScreen from './src/screens/capture/LiveScannerScreen';

// Screens - Schedule
import ScheduleCalendarScreen from './src/screens/schedule/ScheduleCalendarScreen';
import ScheduleSettingsScreen from './src/screens/schedule/ScheduleSettingsScreen';

// Screens - Dashboard
import AdherenceHistoryScreen from './src/screens/dashboard/AdherenceHistoryScreen';
import PetHomeScreen from './src/screens/pet/PetHomeScreen';
import PetSetupScreen from './src/screens/pet/PetSetupScreen';
import GroupManagementScreen from './src/screens/pet/GroupManagementScreen';
import GroupPetFieldScreen from './src/screens/pet/GroupPetFieldScreen';

// Screens - Settings/Profile
import MyProfileScreen from './src/screens/settings/MyProfileScreen';
import SettingsDetailScreen from './src/screens/settings/SettingsDetailScreen';
import EditProfileScreen from './src/screens/settings/EditProfileScreen';
import ChangePasswordScreen from './src/screens/settings/ChangePasswordScreen';
import ThemeSettingsScreen from './src/screens/settings/ThemeSettingsScreen';

// Screens - Debug
import AsyncStorageDebugScreen from './src/screens/debug/AsyncStorageDebugScreen';
import TileDevScreen from './src/screens/debug/TileDevScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();

// Tab navigator param list - only tab-specific routes
type TabParamList = {
  HomeTab: undefined;
  ScheduleCalendar: undefined;
  PetTab: undefined;
  ProfileTab: undefined;
};
const Tab = createMaterialTopTabNavigator<TabParamList>();

function MainTabs() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Tab.Navigator
        tabBarPosition="bottom"
        screenOptions={{
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: isDark ? '#888888' : 'gray',
          tabBarStyle: {
            backgroundColor: isDark ? '#1E1E1E' : '#FFFFFF',
            borderTopColor: isDark ? '#333333' : '#E0E0E0',
            borderTopWidth: 1,
            paddingBottom: insets.bottom,
            height: 56 + insets.bottom,
          },
          tabBarIndicatorStyle: {
            backgroundColor: colors.primary,
            height: 3,
            borderRadius: 1.5,
            position: 'absolute',
            top: 0,
          },
          tabBarLabelStyle: {
            fontSize: 10,
            fontWeight: '500',
            textTransform: 'none',
            marginTop: 0,
          },
          tabBarIconStyle: {
            marginBottom: -4,
          },
          tabBarShowIcon: true,
          swipeEnabled: true,
          animationEnabled: true,
          lazy: true,
        }}
      >
        <Tab.Screen
          name="HomeTab"
          component={HomeScreen}
          options={{
            title: 'Medications',
            tabBarIcon: ({ color }) => (
              <MaterialIcons name="medication" size={24} color={color} />
            ),
          }}
        />
        <Tab.Screen
          name="ScheduleCalendar"
          component={ScheduleCalendarScreen}
          options={{
            title: 'Schedule',
            tabBarIcon: ({ color }) => (
              <MaterialIcons name="calendar-today" size={24} color={color} />
            ),
          }}
        />
        <Tab.Screen
          name="PetTab"
          component={PetHomeScreen}
          options={{
            title: 'Pet',
            tabBarIcon: ({ color }) => (
              <MaterialIcons name="pets" size={24} color={color} />
            ),
          }}
        />
        <Tab.Screen
          name="ProfileTab"
          component={MyProfileScreen}
          options={{
            title: 'Profile',
            tabBarIcon: ({ color }) => (
              <MaterialIcons name="person" size={24} color={color} />
            ),
          }}
        />
      </Tab.Navigator>
    </View>
  );
}

function ThemedStackNavigator({ initialRouteName }: { initialRouteName: string }) {
  const { colors, isDark } = useTheme();
  
  const themedHeaderOptions = {
    headerStyle: { backgroundColor: isDark ? '#1E1E1E' : '#FFFFFF' },
    headerTintColor: isDark ? '#FFFFFF' : '#333333',
  };

  return (
    <Stack.Navigator 
      initialRouteName={initialRouteName as any}
      screenOptions={{
        gestureEnabled: true,
        fullScreenGestureEnabled: false, // Only allow edge swipe for back gesture
        animation: 'slide_from_right',
        gestureDirection: 'horizontal', // Ensure proper left-to-right back gesture
      }}
    >
      <Stack.Screen
        name="Login"
        component={LoginScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="SignUp"
        component={SignUpScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="ProfileSetup"
        component={ProfileSetupScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Home"
        component={MainTabs}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="LabelCapture"
        component={LabelCaptureScreen}
        options={({ navigation }) => ({
          title: 'Scan Prescription Label',
          ...themedHeaderOptions,
          headerRight: () => (
            <TouchableOpacity
              onPress={() => {
                console.log('Manual Entry button pressed');
                navigation.navigate('MedicationReview', {
                  imageUri: '',
                  rawOcrText: '',
                  parsedData: undefined,
                  editMode: false,
                });
              }}
              style={{ flexDirection: 'row', alignItems: 'center', marginRight: 15, padding: 5 }}
            >
              <MaterialIcons name="edit" size={20} color={colors.primary} style={{ marginRight: 5 }} />
              <Text style={{ color: colors.primary, fontSize: 16, fontWeight: '600' }}>Manual</Text>
            </TouchableOpacity>
          ),
        })}
      />
      <Stack.Screen
        name="LiveScanner"
        component={LiveScannerScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="MedicationReview"
        component={MedicationReviewScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="MedicationSchedule"
        component={MedicationScheduleScreen}
        options={{
          title: 'Set Reminders',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="MedicationDetails"
        component={MedicationDetailsScreen}
        options={{
          title: 'Medication Details',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="LinkRFID"
        component={LinkRFIDScreen}
        options={{
          title: 'Link RFID Tag',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="ScheduleSettings"
        component={ScheduleSettingsScreen}
        options={{
          title: 'Schedule Settings',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="MedicationConfirmation"
        component={MedicationConfirmationScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="AdherenceHistory"
        component={AdherenceHistoryScreen}
        options={{
          title: 'Adherence History',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="PetHome"
        component={PetHomeScreen}
        options={{
          title: 'My Pet',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="PetSetup"
        component={PetSetupScreen}
        options={{
          title: 'Pet Setup',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="GroupManagement"
        component={GroupManagementScreen}
        options={{
          title: 'Groups',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="GroupPetField"
        component={GroupPetFieldScreen}
        options={{
          title: 'Group Pet Field',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="EditProfileScreen"
        component={EditProfileScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="SettingsDetail"
        component={SettingsDetailScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="ChangePasswordScreen"
        component={ChangePasswordScreen}
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="AsyncStorageDebugScreen"
        component={AsyncStorageDebugScreen}
        options={{
          title: 'AsyncStorage Debug',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="TileDevScreen"
        component={TileDevScreen}
        options={{
          title: 'Tile Atlas Dev',
          ...themedHeaderOptions,
        }}
      />
      <Stack.Screen
        name="ThemeSettings"
        component={ThemeSettingsScreen}
        options={{
          headerShown: false,
        }}
      />
    </Stack.Navigator>
  );
}

export default function App() {
  const [isSessionLoading, setIsSessionLoading] = useState(true);
  const [showSplash, setShowSplash] = useState(true);
  const [showNotificationSetup, setShowNotificationSetup] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [isLocked, setIsLocked] = useState(true); // Always start locked
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [pendingNotification, setPendingNotification] = useState<{
    medicationId: string;
    scheduledTime: Date;
  } | null>(null);
  const notificationAlertShownRef = useRef(false);

  useEffect(() => {
    checkLoginStatus();
    checkBiometrics();
    initializeNotifications();
    checkInitialNotification();
    checkFirstLaunch();
  }, []);

  // Check if this is the first app launch
  const checkFirstLaunch = async () => {
    const firstLaunch = await isFirstLaunch();
    if (firstLaunch) {
      setShowNotificationSetup(true);
    }
  };

  // When user logs in, check notification permissions and prompt if needed
  useEffect(() => {
    if (isLoggedIn && !isSessionLoading && !notificationAlertShownRef.current) {
      checkNotificationPermissionAfterLogin();
    }
  }, [isLoggedIn, isSessionLoading]);

  const checkNotificationPermissionAfterLogin = async () => {
    try {
      const permStatus = await NotificationService.hasPermissions();
      if (!permStatus) {
        notificationAlertShownRef.current = true; // Only show once per session
        // Small delay to avoid showing during login transition
        setTimeout(() => {
          Alert.alert(
            'Enable Notifications',
            'To receive medication reminders, please enable notifications for MedBuddy in your device settings.',
            [
              { text: 'Later', style: 'cancel' },
              {
                text: 'Open Settings',
                onPress: () => {
                  if (Platform.OS === 'ios') {
                    Linking.openURL('app-settings:');
                  } else {
                    Linking.openSettings();
                  }
                },
              },
            ]
          );
        }, 500);
      }
    } catch (error) {
      console.error('Error checking notification permissions:', error);
    }
  };

  // Check if app was opened from a notification (cold start)
  const checkInitialNotification = async () => {
    try {
      const response = await Notifications.getLastNotificationResponseAsync();
      if (response) {
        const data = response.notification.request.content.data;
        if (data?.medicationId && data?.doseTime) {
          // Store for later navigation after navigation is ready
          setPendingNotification({
            medicationId: String(data.medicationId),
            scheduledTime: new Date(data.doseTime),
          });
        }
      }
    } catch (error) {
      console.error('Error checking initial notification:', error);
    }
  };

  // Handle pending notification navigation when navigation is ready
  const handleNavigationReady = () => {
    if (pendingNotification && isLoggedIn) {
      // Small delay to ensure navigation stack is ready
      setTimeout(() => {
        navigationRef.navigate('MedicationConfirmation' as any, {
          medicationId: pendingNotification.medicationId,
          scheduledTime: pendingNotification.scheduledTime,
        });
        setPendingNotification(null);
      }, 100);
    }
  };

  const initializeNotifications = async () => {
    try {
      // Initialize handles permissions, listeners, and reconciliation
      // which already schedules all notifications - no need to call separately
      await NotificationService.initialize();
    } catch (error) {
      console.error('Error initializing notifications:', error);
    }
  };

  // Monitor app state for background/foreground transitions
  useEffect(() => {
    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [isLoggedIn]);

  const handleAppStateChange = (nextAppState: AppStateStatus) => {
    // Lock the app when it goes to background (only if logged in)
    if (nextAppState === 'background' || nextAppState === 'inactive') {
      if (isLoggedIn) {
        setIsLocked(true);
      }
    }
  };

  const checkBiometrics = async () => {
    const available = await isBiometricAvailable();
    setBiometricAvailable(available);
  };

  const checkLoginStatus = async () => {
    try {
      // Use Supabase session as single source of truth, not AsyncStorage flag
      const { data: { session } } = await supabase.auth.getSession();
      setIsLoggedIn(session !== null && session.user !== null);
    } catch (error) {
      console.error('Error checking login status:', error);
      setIsLoggedIn(false);
    } finally {
      setIsSessionLoading(false);
    }
  };

  // Handle splash screen finish
  const handleSplashFinish = () => {
    setShowSplash(false);
  };

  // Handle notification setup completion
  const handleNotificationSetupComplete = () => {
    setShowNotificationSetup(false);
  };

  // Handle biometric unlock
  const handleUnlock = () => {
    setIsLocked(false);
  };

  // Show splash screen while either:
  // 1. The animated splash is still showing, OR
  // 2. We're still checking the session
  // This prevents any flash of the wrong screen
  if (showSplash || isSessionLoading) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <ThemeProvider>
          <SplashScreen onFinish={handleSplashFinish} />
        </ThemeProvider>
      </GestureHandlerRootView>
    );
  }

  // Show notification setup screen on first launch (after splash, before login)
  if (showNotificationSetup && !isLoggedIn) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <ThemeProvider>
          <NotificationSetupScreen onComplete={handleNotificationSetupComplete} />
        </ThemeProvider>
      </GestureHandlerRootView>
    );
  }

  // Show privacy lock screen if logged in and locked (and biometrics available)
  // TEMPORARILY DISABLED - uncomment to re-enable biometric lock
  // if (isLoggedIn && isLocked && biometricAvailable) {
  //   return (
  //     <GestureHandlerRootView style={{ flex: 1 }}>
  //       <ThemeProvider>
  //         <PrivacyLockScreen onUnlock={handleUnlock} />
  //       </ThemeProvider>
  //     </GestureHandlerRootView>
  //   );
  // }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <AppDataProvider>
          <NavigationContainer ref={navigationRef} onReady={handleNavigationReady}>
            <ThemedStackNavigator initialRouteName={isLoggedIn ? 'Home' : 'Login'} />
          </NavigationContainer>
        </AppDataProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
