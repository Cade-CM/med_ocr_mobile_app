import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '@utils/logger';

// Available accent colors
export type AccentColor = 'blue' | 'purple' | 'teal' | 'green' | 'orange' | 'pink';

// Theme mode
export type ThemeMode = 'light' | 'dark';

export interface ThemeColors {
  primary: string;
  primaryLight: string;
  primaryDark: string;
  gradient: string;
  // Dark mode colors
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  border: string;
  inputBackground: string;
}

// Base accent palettes (just accent colors, no background/text)
const BASE_ACCENT_PALETTES: Record<AccentColor, { primary: string; primaryLight: string; primaryDark: string; gradient: string }> = {
  blue: {
    primary: '#007AFF',
    primaryLight: '#E3F2FD',
    primaryDark: '#0056B3',
    gradient: '#007AFF',
  },
  purple: {
    primary: '#9B8BB8',
    primaryLight: '#F3F0F7',
    primaryDark: '#7A6A97',
    gradient: '#9B8BB8',
  },
  teal: {
    primary: '#00BFA5',
    primaryLight: '#E0F7F4',
    primaryDark: '#008C7A',
    gradient: '#00BFA5',
  },
  green: {
    primary: '#34C759',
    primaryLight: '#E8F8EC',
    primaryDark: '#248A3D',
    gradient: '#34C759',
  },
  orange: {
    primary: '#FF9500',
    primaryLight: '#FFF3E0',
    primaryDark: '#CC7700',
    gradient: '#FF9500',
  },
  pink: {
    primary: '#FF2D55',
    primaryLight: '#FFE5EA',
    primaryDark: '#D70035',
    gradient: '#FF2D55',
  },
};

// Light mode base colors
const LIGHT_BASE = {
  background: '#F8F9FA',
  surface: '#FFFFFF',
  text: '#333333',
  textSecondary: '#666666',
  border: '#E0E0E0',
  inputBackground: '#FFFFFF',
};

// Dark mode base colors
const DARK_BASE = {
  background: '#121212',
  surface: '#1E1E1E',
  text: '#FFFFFF',
  textSecondary: '#AAAAAA',
  border: '#333333',
  inputBackground: '#2C2C2C',
};

// Build full theme colors from accent + mode
const buildThemeColors = (accent: AccentColor, mode: ThemeMode): ThemeColors => {
  const accentColors = BASE_ACCENT_PALETTES[accent];
  const modeColors = mode === 'dark' ? DARK_BASE : LIGHT_BASE;
  return {
    ...accentColors,
    ...modeColors,
  };
};

interface ThemeContextType {
  accentColor: AccentColor;
  themeMode: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  setAccentColor: (color: AccentColor) => void;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

const THEME_STORAGE_KEY = '@medbuddy_accent_color';
const THEME_MODE_STORAGE_KEY = '@medbuddy_theme_mode';

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [accentColor, setAccentColorState] = useState<AccentColor>('blue');
  const [themeMode, setThemeModeState] = useState<ThemeMode>('light');

  useEffect(() => {
    // Load saved preferences on mount
    const loadPreferences = async () => {
      try {
        const [savedAccent, savedMode] = await Promise.all([
          AsyncStorage.getItem(THEME_STORAGE_KEY),
          AsyncStorage.getItem(THEME_MODE_STORAGE_KEY),
        ]);
        if (savedAccent && BASE_ACCENT_PALETTES[savedAccent as AccentColor]) {
          setAccentColorState(savedAccent as AccentColor);
        }
        if (savedMode === 'dark' || savedMode === 'light') {
          setThemeModeState(savedMode);
        }
      } catch (error) {
        logger.error('Error loading theme preferences:', error);
      }
    };
    loadPreferences();
  }, []);

  const setAccentColor = async (color: AccentColor) => {
    try {
      await AsyncStorage.setItem(THEME_STORAGE_KEY, color);
      setAccentColorState(color);
    } catch (error) {
      logger.error('Error saving accent color:', error);
    }
  };

  const setThemeMode = async (mode: ThemeMode) => {
    try {
      await AsyncStorage.setItem(THEME_MODE_STORAGE_KEY, mode);
      setThemeModeState(mode);
    } catch (error) {
      logger.error('Error saving theme mode:', error);
    }
  };

  const toggleTheme = () => {
    setThemeMode(themeMode === 'light' ? 'dark' : 'light');
  };

  const colors = buildThemeColors(accentColor, themeMode);
  const isDark = themeMode === 'dark';

  return (
    <ThemeContext.Provider value={{ accentColor, themeMode, isDark, colors, setAccentColor, setThemeMode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

// Export palettes for use in static contexts
export { BASE_ACCENT_PALETTES as ACCENT_PALETTES, LIGHT_BASE, DARK_BASE };
