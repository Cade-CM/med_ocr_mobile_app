import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Platform,
  Switch,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { MaterialIcons as Icon } from '@expo/vector-icons';
import { useTheme, AccentColor, ACCENT_PALETTES } from '../../context/ThemeContext';

interface ColorOption {
  id: AccentColor;
  name: string;
  color: string;
}

const COLOR_OPTIONS: ColorOption[] = [
  { id: 'blue', name: 'Classic Blue', color: '#007AFF' },
  { id: 'purple', name: 'Soft Purple', color: '#9B8BB8' },
  { id: 'teal', name: 'Fresh Teal', color: '#00BFA5' },
  { id: 'green', name: 'Nature Green', color: '#34C759' },
  { id: 'orange', name: 'Warm Orange', color: '#FF9500' },
  { id: 'pink', name: 'Vibrant Pink', color: '#FF2D55' },
];

const ThemeSettingsScreen: React.FC = () => {
  const navigation = useNavigation();
  const { accentColor, setAccentColor, colors, isDark, toggleTheme } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.primary }]}>
        <TouchableOpacity 
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Icon name="chevron-left" size={28} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.iconContainer}>
          <View style={styles.iconCircle}>
            <Icon name="palette" size={40} color="#FFFFFF" />
          </View>
        </View>
      </View>

      <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Dark Mode Toggle */}
        <View style={[styles.darkModeCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.darkModeLeft}>
            <Icon name={isDark ? 'dark-mode' : 'light-mode'} size={28} color={colors.primary} />
            <View style={styles.darkModeText}>
              <Text style={[styles.darkModeTitle, { color: colors.text }]}>Dark Mode</Text>
              <Text style={[styles.darkModeSubtitle, { color: colors.textSecondary }]}>
                {isDark ? 'Currently using dark theme' : 'Currently using light theme'}
              </Text>
            </View>
          </View>
          <Switch
            value={isDark}
            onValueChange={toggleTheme}
            trackColor={{ false: '#E0E0E0', true: colors.primary }}
            thumbColor="#FFFFFF"
          />
        </View>

        <Text style={[styles.sectionTitle, { color: colors.text }]}>Accent Color</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
          Choose an accent color for the app
        </Text>

        <View style={styles.colorGrid}>
          {COLOR_OPTIONS.map((option) => (
            <TouchableOpacity
              key={option.id}
              style={styles.colorOption}
              onPress={() => setAccentColor(option.id)}
              activeOpacity={0.7}
            >
              <View style={[
                styles.colorCircle, 
                { backgroundColor: option.color },
                accentColor === option.id && styles.colorCircleSelected,
              ]}>
                {accentColor === option.id && (
                  <Icon name="check" size={24} color="#FFFFFF" />
                )}
              </View>
              <Text style={[
                styles.colorName,
                { color: colors.textSecondary },
                accentColor === option.id && { color: option.color, fontWeight: '600' }
              ]}>
                {option.name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Preview Card */}
        <View style={styles.previewSection}>
          <Text style={[styles.previewTitle, { color: colors.text }]}>Preview</Text>
          <View style={[styles.previewCard, { backgroundColor: colors.surface, borderColor: colors.primary }]}>
            <View style={[styles.previewHeader, { backgroundColor: colors.primary }]}>
              <Text style={styles.previewHeaderText}>Sample Header</Text>
            </View>
            <View style={styles.previewContent}>
              <Text style={[styles.previewText, { color: colors.textSecondary }]}>
                This is how your app accent color will look
              </Text>
              <TouchableOpacity 
                style={[styles.previewButton, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.previewButtonText}>Sample Button</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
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
  content: {
    flex: 1,
    padding: 24,
  },
  darkModeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 24,
  },
  darkModeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  darkModeText: {
    marginLeft: 12,
    flex: 1,
  },
  darkModeTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  darkModeSubtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  sectionSubtitle: {
    fontSize: 15,
    marginBottom: 24,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  colorOption: {
    width: '30%',
    alignItems: 'center',
    marginBottom: 24,
  },
  colorCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 3,
  },
  colorCircleSelected: {
    borderWidth: 3,
    borderColor: '#FFFFFF',
    shadowOpacity: 0.3,
  },
  colorName: {
    fontSize: 13,
    color: '#666',
    textAlign: 'center',
  },
  previewSection: {
    marginTop: 16,
  },
  previewTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#333',
    marginBottom: 16,
  },
  previewCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  previewHeader: {
    padding: 16,
    alignItems: 'center',
  },
  previewHeaderText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  previewContent: {
    padding: 16,
    alignItems: 'center',
  },
  previewText: {
    fontSize: 14,
    color: '#666',
    textAlign: 'center',
    marginBottom: 16,
  },
  previewButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 20,
  },
  previewButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default ThemeSettingsScreen;
