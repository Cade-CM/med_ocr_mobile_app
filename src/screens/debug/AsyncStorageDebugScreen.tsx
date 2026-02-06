import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Button } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../context/ThemeContext';

/**
 * DEBUG SCREEN - Shows all AsyncStorage contents
 * 
 * ⚠️ SECURITY WARNING: This screen should be disabled in production builds!
 * It can expose sensitive cached data.
 * 
 * To disable in production:
 * - Remove from navigation stack in production builds
 * - Or wrap with __DEV__ check in App.tsx
 */
const AsyncStorageDebugScreen: React.FC = () => {
  const { colors, isDark } = useTheme();
  
  // Production guard - show warning in non-dev builds
  if (!__DEV__) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ fontSize: 18, color: '#FF3B30' }}>Debug screen disabled in production</Text>
      </View>
    );
  }

  const [storage, setStorage] = useState<{ [key: string]: string }>({});
  const [loading, setLoading] = useState(true);

  const loadStorage = async () => {
    setLoading(true);
    try {
      const keys = await AsyncStorage.getAllKeys();
      const entries = await AsyncStorage.multiGet(keys);
      const data: { [key: string]: string } = {};
      entries.forEach(([key, value]) => {
        data[key] = value || '';
      });
      setStorage(data);
    } catch (e) {
      setStorage({ error: 'Failed to load AsyncStorage' });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadStorage();
  }, []);

  return (
    <ScrollView style={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.title, { color: colors.text }]}>AsyncStorage Debug</Text>
      <Button title="Refresh" onPress={loadStorage} color={colors.primary} />
      {loading ? (
        <Text style={[styles.loading, { color: colors.textSecondary }]}>Loading...</Text>
      ) : (
        Object.keys(storage).map((key) => (
          <View key={key} style={[styles.item, { backgroundColor: colors.surface }]}>
            <Text style={[styles.key, { color: colors.primary }]}>{key}</Text>
            <Text style={[styles.value, { color: colors.text }]}>{storage[key]}</Text>
          </View>
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
    padding: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
    textAlign: 'center',
  },
  loading: {
    textAlign: 'center',
    marginTop: 20,
    fontSize: 16,
  },
  item: {
    marginBottom: 16,
    backgroundColor: 'white',
    borderRadius: 8,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  key: {
    fontWeight: 'bold',
    color: '#007AFF',
    marginBottom: 4,
  },
  value: {
    color: '#333',
    fontSize: 15,
  },
});

export default AsyncStorageDebugScreen;
