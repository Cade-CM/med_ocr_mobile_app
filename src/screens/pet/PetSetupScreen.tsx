import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '@types';
import { useTheme } from '../../context/ThemeContext';
import { requireUserKey } from '../../services/AuthService';
import { PetHealthService } from '../../services/PetHealthService';
import type { PetSpecies } from '../../types/pet';
import { SPECIES_EMOJI, SPECIES_LABELS } from '../../types/pet';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const SPECIES: PetSpecies[] = [
  'knight', 'soldier', 'adam', 'alex', 'amelia', 'bob',
];

export default function PetSetupScreen() {
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<Nav>();

  const [name, setName] = useState('');
  const [species, setSpecies] = useState<PetSpecies>('knight');
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const trimmed = name.trim();
    if (trimmed.length < 3 || trimmed.length > 15) {
      Alert.alert('Invalid Name', 'Pet name must be 3 to 15 characters.');
      return;
    }

    setSaving(true);
    try {
      const userKey = await requireUserKey();
      const created = await PetHealthService.createPet(userKey, trimmed, species);
      if (!created) {
        Alert.alert('Could Not Create Pet', 'Please try again.');
        return;
      }
      navigation.replace('PetHome');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.title, { color: colors.text }]}>Choose Your Pet</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Pick a species and name. Your pet health follows your adherence.
        </Text>

        <Text style={[styles.label, { color: colors.text }]}>Pet Name</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g., Mochi"
          placeholderTextColor={colors.textSecondary}
          maxLength={15}
          style={[
            styles.input,
            {
              borderColor: colors.border,
              backgroundColor: isDark ? '#111827' : '#ffffff',
              color: colors.text,
            },
          ]}
        />

        <Text style={[styles.label, { color: colors.text }]}>Species</Text>
        <View style={styles.speciesGrid}>
          {SPECIES.map((s) => {
            const selected = s === species;
            return (
              <TouchableOpacity
                key={s}
                style={[
                  styles.speciesChip,
                  {
                    borderColor: selected ? colors.primary : colors.border,
                    backgroundColor: selected ? `${colors.primary}22` : 'transparent',
                  },
                ]}
                onPress={() => setSpecies(s)}
              >
                <Text style={styles.speciesEmoji}>{SPECIES_EMOJI[s]}</Text>
                <Text style={{ color: colors.text, fontWeight: selected ? '700' : '500', fontSize: 12 }}>
                  {SPECIES_LABELS[s]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <TouchableOpacity
          style={[styles.submitBtn, { backgroundColor: colors.primary }]}
          onPress={submit}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Text style={styles.submitText}>Create Pet</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    padding: 16,
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    marginBottom: 14,
  },
  label: {
    marginTop: 8,
    marginBottom: 6,
    fontSize: 14,
    fontWeight: '600',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  speciesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  speciesChip: {
    width: '48%',
    borderWidth: 1.5,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  speciesEmoji: {
    fontSize: 28,
    marginBottom: 4,
  },
  submitBtn: {
    marginTop: 16,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  submitText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
});
