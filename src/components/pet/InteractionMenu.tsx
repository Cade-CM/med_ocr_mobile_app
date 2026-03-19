import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { InteractionType } from '../../types/pet';
import { INTERACTION_LABELS } from '../../types/pet';

interface InteractionMenuProps {
  visible: boolean;
  petName?: string;
  loading?: boolean;
  onClose: () => void;
  onSelect: (type: InteractionType) => void;
}

const OPTIONS: { type: InteractionType; emoji: string; color: string; bg: string }[] = [
  { type: 'good_job',  emoji: '👍', color: '#2563eb', bg: '#eff6ff' },
  { type: 'encourage', emoji: '💪', color: '#7c3aed', bg: '#f5f3ff' },
  { type: 'high_five', emoji: '🙌', color: '#059669', bg: '#ecfdf5' },
  { type: 'send_love', emoji: '❤️', color: '#dc2626', bg: '#fef2f2' },
];

export function InteractionMenu({
  visible,
  petName,
  loading = false,
  onClose,
  onSelect,
}: InteractionMenuProps) {
  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
    >
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          {/* Handle bar */}
          <View style={styles.handle} />

          <Text style={styles.title}>
            Cheer on {petName ?? 'this pet'} 🎉
          </Text>
          <Text style={styles.subtitle}>Tap an interaction to send encouragement</Text>

          <View style={styles.grid}>
            {OPTIONS.map(({ type, emoji, color, bg }) => (
              <Pressable
                key={type}
                style={[styles.option, { backgroundColor: bg }, loading && styles.optionDisabled]}
                disabled={loading}
                onPress={() => onSelect(type)}
              >
                <Text style={styles.optionEmoji}>{emoji}</Text>
                <Text style={[styles.optionLabel, { color }]}>
                  {INTERACTION_LABELS[type].replace(/^[^ ]+ /, '')}
                </Text>
              </Pressable>
            ))}
          </View>

          {loading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color="#6366f1" />
              <Text style={styles.loadingText}>Sending…</Text>
            </View>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: 40,
    paddingTop: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#d1d5db',
    marginBottom: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    color: '#9ca3af',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 20,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  option: {
    width: '45%',
    borderRadius: 16,
    paddingVertical: 18,
    alignItems: 'center',
    gap: 6,
  },
  optionDisabled: { opacity: 0.45 },
  optionEmoji: { fontSize: 32 },
  optionLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    gap: 8,
  },
  loadingText: {
    color: '#6b7280',
    fontSize: 14,
  },
});
