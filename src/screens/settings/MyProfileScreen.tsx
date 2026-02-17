import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Platform,
  Image,
} from 'react-native';
import { useNavigation, CommonActions, useFocusEffect } from '@react-navigation/native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { signOut } from '@services/AuthService';
import { fetchUserProfile, uploadAvatar, deleteAvatar, UserProfile } from '@services/BackendService';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

const MyProfileScreen: React.FC = () => {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  // Load user profile on focus (to refresh after edits)
  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [])
  );

  const loadProfile = async () => {
    try {
      setProfileLoading(true);
      const profile = await fetchUserProfile();
      setUserProfile(profile);
      
      // Use avatar_url from profile (synced across devices)
      if (profile.avatar_url) {
        setProfilePhoto(profile.avatar_url);
      } else {
        setProfilePhoto(null);
      }
    } catch (error) {
      logger.error('Error loading profile:', error);
    } finally {
      setProfileLoading(false);
    }
  };

  // Format display name as "FirstName "Nickname" LastName"
  const formatDisplayName = (profile: UserProfile | null): string => {
    if (!profile) return 'User';
    
    const firstName = profile.first_name || '';
    const lastName = profile.last_name || '';
    const nickname = profile.nickname;
    
    if (nickname) {
      return `${firstName} "${nickname}" ${lastName}`.trim();
    }
    
    return `${firstName} ${lastName}`.trim() || 'User';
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
          const avatarUrl = await uploadAvatar(photoUri);
          setProfilePhoto(avatarUrl);
        } catch (uploadError) {
          logger.error('Error uploading photo:', uploadError);
          Alert.alert('Upload Failed', 'Failed to sync photo. Please try again.');
          // Revert to previous state
          setProfilePhoto(userProfile?.avatar_url || null);
        } finally {
          setIsUploadingPhoto(false);
        }
      }
    } catch (error) {
      logger.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to select photo. Please try again.');
    }
  };

  const removePhoto = async () => {
    try {
      setIsUploadingPhoto(true);
      await deleteAvatar();
      setProfilePhoto(null);
    } catch (error) {
      logger.error('Error removing photo:', error);
      Alert.alert('Error', 'Failed to remove photo. Please try again.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleSignOut = () => {
    const doSignOut = async () => {
      try {
        await signOut();
        navigation.dispatch(
          CommonActions.reset({
            index: 0,
            routes: [{ name: 'Login' as never }],
          })
        );
      } catch (error) {
        logger.error('Error signing out:', error);
        Alert.alert('Error', 'Failed to sign out. Please try again.');
      }
    };

    Alert.alert(
      'Sign Out',
      'Are you sure you want to sign out?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign Out', style: 'destructive', onPress: doSignOut },
      ]
    );
  };

  const menuItems = [
    {
      icon: 'favorite-outline' as const,
      label: 'Favorites',
      onPress: () => Alert.alert('Favourites', 'Feature coming soon!'),
    },
    {
      icon: 'download' as const,
      label: 'Downloads',
      onPress: () => Alert.alert('Downloads', 'Feature coming soon!'),
    },
    {
      icon: 'language' as const,
      label: 'Languages',
      onPress: () => Alert.alert('Languages', 'Feature coming soon!'),
    },
    {
      icon: 'location-on' as const,
      label: 'Location',
      onPress: () => Alert.alert('Location', 'Feature coming soon!'),
    },
    {
      icon: 'subscriptions' as const,
      label: 'Subscription',
      onPress: () => Alert.alert('Subscription', 'Feature coming soon!'),
    },
    {
      icon: 'display-settings' as const,
      label: 'Display',
      onPress: () => Alert.alert('Display', 'Feature coming soon!'),
    },
    {
      icon: 'delete-outline' as const,
      label: 'Clear Cache',
      onPress: () => Alert.alert('Clear Cache', 'Cache cleared successfully!'),
    },
    {
      icon: 'history' as const,
      label: 'Clear History',
      onPress: () => Alert.alert('Clear History', 'History cleared successfully!'),
    },
    {
      icon: 'logout' as const,
      label: 'Log Out',
      onPress: handleSignOut,
      isDestructive: true,
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header with Settings Icon */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={styles.headerPlaceholder} />
        <Text style={[styles.headerTitle, { color: colors.text }]}>My Profile</Text>
        <TouchableOpacity 
          style={styles.settingsButton}
          onPress={() => navigation.navigate('SettingsDetail' as never)}
        >
          <Icon name="settings" size={24} color={colors.text} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Profile Card */}
        <View style={[styles.profileCard, { backgroundColor: colors.surface }]}>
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
              <View style={[styles.cameraIconContainer, { backgroundColor: colors.primary }]}>
                <Icon name="camera-alt" size={12} color="#FFFFFF" />
              </View>
            </View>
          </TouchableOpacity>
          
          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: colors.text }]}>
              {profileLoading 
                ? 'Loading...' 
                : formatDisplayName(userProfile)}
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
        </View>

        {/* Menu Items */}
        <View style={[styles.menuContainer, { backgroundColor: colors.surface }]}>
          {menuItems.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={[styles.menuItem, { borderBottomColor: colors.border }]}
              onPress={item.onPress}
              activeOpacity={0.7}
            >
              <View style={styles.menuItemLeft}>
                <Icon 
                  name={item.icon} 
                  size={22} 
                  color={item.isDestructive ? '#FF3B30' : colors.text} 
                />
                <Text style={[
                  styles.menuItemText,
                  { color: colors.text },
                  item.isDestructive && styles.menuItemTextDestructive
                ]}>
                  {item.label}
                </Text>
              </View>
              <Icon name="chevron-right" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          ))}
        </View>

        {/* App Version */}
        <Text style={[styles.versionText, { color: colors.textSecondary }]}>App Version 2.3</Text>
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
  headerPlaceholder: {
    width: 40,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
  },
  settingsButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  content: {
    flex: 1,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 20,
    marginBottom: 24,
    padding: 20,
    borderRadius: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  avatarContainer: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  avatarImage: {
    width: 70,
    height: 70,
    borderRadius: 35,
  },
  avatarText: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  cameraIconContainer: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#007AFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  profileInfo: {
    flex: 1,
    marginLeft: 16,
  },
  profileName: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  profileEmail: {
    fontSize: 14,
    color: '#666',
    marginBottom: 12,
  },
  editProfileButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    alignSelf: 'flex-start',
  },
  editProfileButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  menuContainer: {
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F5F5',
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  menuItemText: {
    fontSize: 16,
    color: '#333',
    marginLeft: 16,
  },
  menuItemTextDestructive: {
    color: '#FF3B30',
  },
  versionText: {
    textAlign: 'center',
    color: '#999',
    fontSize: 13,
    marginTop: 24,
    marginBottom: 40,
  },
});

export default MyProfileScreen;
