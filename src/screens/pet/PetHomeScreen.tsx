import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTheme } from '../../context/ThemeContext';
import { requireUserKey } from '../../services/AuthService';
import { PetHealthService } from '../../services/PetHealthService';
import type { Pet } from '../../types/pet';
import { SPECIES_EMOJI, SPECIES_LABELS } from '../../types/pet';
import type { PetSpecies } from '../../types/pet';
import {
  BACKDROPS,
  BACKDROP_GROUPS,
  PetBackdrop,
  type PetBackdropId,
} from '../../components/pet/PetBackdrop';
import { RoomScene } from '../../components/pet/RoomScene';

const PET_SPECIES_OPTIONS: PetSpecies[] = [
  'knight', 'soldier', 'adam', 'alex', 'amelia', 'bob',
];
const BACKDROP_STORAGE_KEY = 'pet_backdrop_v1';

export default function PetHomeScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [pet, setPet] = useState<Pet | null>(null);
  const [backdropId, setBackdropId] = useState<PetBackdropId>('home');
  const [backdropModalVisible, setBackdropModalVisible] = useState(false);
  const [backdropGroup, setBackdropGroup] = useState<(typeof BACKDROP_GROUPS)[number]>(BACKDROP_GROUPS[0] ?? 'Default');
  const [speciesModalVisible, setSpeciesModalVisible] = useState(false);
  const [savingSpecies, setSavingSpecies] = useState(false);
  const [isEditingRoom, setIsEditingRoom] = useState(false);
  const [saveVersion, setSaveVersion] = useState(0);
  const [showSavedBadge, setShowSavedBadge] = useState(false);
  const savedBadgeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const userKey = await requireUserKey();
      const petData = await PetHealthService.getPetByUserId(userKey);
      setPet(petData);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSpeciesChange = async (nextSpecies: PetSpecies) => {
    if (!pet || nextSpecies === pet.species || savingSpecies) return;

    setSavingSpecies(true);
    try {
      const ok = await PetHealthService.updatePetSpecies(pet.id, nextSpecies);
      if (!ok) return;
      setPet({ ...pet, species: nextSpecies });
      setSpeciesModalVisible(false);
    } finally {
      setSavingSpecies(false);
    }
  };

  const onMenuPress = () => {
    Alert.alert('Menu', 'Menu action is not wired yet.');
  };

  const onCharacterPress = () => {
    setSpeciesModalVisible(true);
  };

  const onBackdropPress = () => {
    if (!isEditingRoom) return;
    setBackdropModalVisible(true);
  };

  const onRoomPress = () => {
    setIsEditingRoom((prev) => !prev);
  };

  const onSaveRoomPress = () => {
    setSaveVersion((prev) => prev + 1);
  };

  const onRoomSaveComplete = () => {
    if (savedBadgeTimerRef.current) {
      clearTimeout(savedBadgeTimerRef.current);
    }
    setShowSavedBadge(true);
    savedBadgeTimerRef.current = setTimeout(() => {
      setShowSavedBadge(false);
      savedBadgeTimerRef.current = null;
    }, 1400);
  };

  useFocusEffect(
    useCallback(() => {
      return () => {
        setBackdropModalVisible(false);
        if (savedBadgeTimerRef.current) {
          clearTimeout(savedBadgeTimerRef.current);
          savedBadgeTimerRef.current = null;
        }
        setShowSavedBadge(false);
      };
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData]),
  );

  React.useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(BACKDROP_STORAGE_KEY)
      .then((value) => {
        if (!mounted || !value) return;
        const option = BACKDROPS.find((b) => b.id === value);
        if (option) setBackdropId(option.id);
      })
      .catch(() => {
        // Keep default backdrop when storage is unavailable.
      });

    return () => {
      mounted = false;
    };
  }, []);

  const onBackdropSelect = (next: PetBackdropId) => {
    setBackdropId(next);
    AsyncStorage.setItem(BACKDROP_STORAGE_KEY, next).catch(() => {
      // Ignore storage errors and keep in-memory selection.
    });
  };

  const groupedBackdrops = React.useMemo(
    () => BACKDROPS.filter((b) => b.group === backdropGroup),
    [backdropGroup],
  );

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.subtle, { color: colors.textSecondary, marginTop: 12 }]}>Waking up your pet...</Text>
      </View>
    );
  }

  if (!pet) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 24 }]}>
        <Text style={{ fontSize: 64, marginBottom: 16 }}>🥚</Text>
        <Text style={[styles.title, { color: colors.text }]}>No Pet Yet</Text>
        <Text style={[styles.subtle, { color: colors.textSecondary, textAlign: 'center', marginTop: 8 }]}>Your pet will appear here once set up.</Text>
      </View>
    );
  }

  return (
    <View
      style={styles.container}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <PetBackdrop id={backdropId} />
      </View>

      <View style={styles.roomHost}>
        <RoomScene
          pet={pet}
          isEditing={isEditingRoom}
          saveVersion={saveVersion}
          onSaveComplete={onRoomSaveComplete}
        />
      </View>

      <View style={[styles.hudRoot, { top: insets.top + 12, right: 12 }]} pointerEvents="box-none">
        <View style={styles.hudStack} pointerEvents="auto">
          <Pressable style={styles.hudButton} onPress={onMenuPress}>
            <Text style={styles.hudButtonText}>Menu</Text>
          </Pressable>
          <Pressable style={styles.hudButton} onPress={onCharacterPress}>
            <Text style={styles.hudButtonText}>Character</Text>
          </Pressable>
          <Pressable style={styles.hudButton} onPress={onRoomPress}>
            <Text style={styles.hudButtonText}>{isEditingRoom ? 'Done' : 'Edit'}</Text>
          </Pressable>
          {isEditingRoom ? (
            <Pressable style={styles.hudButton} onPress={onBackdropPress}>
              <Text style={styles.hudButtonText}>Background</Text>
            </Pressable>
          ) : null}
          {isEditingRoom ? (
            <Pressable style={styles.hudButton} onPress={onSaveRoomPress}>
              <Text style={styles.hudButtonText}>Save</Text>
            </Pressable>
          ) : null}
          {showSavedBadge ? (
            <View style={styles.savedBadge}>
              <Text style={styles.savedBadgeText}>Saved</Text>
            </View>
          ) : null}
        </View>
      </View>

      <Modal
        visible={speciesModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSpeciesModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setSpeciesModalVisible(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Choose Your Pet</Text>
            <View style={styles.speciesGrid}>
              {PET_SPECIES_OPTIONS.map((option) => {
                const selected = option === pet.species;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[
                      styles.speciesOption,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? `${colors.primary}18` : 'transparent',
                      },
                    ]}
                    disabled={savingSpecies}
                    onPress={() => handleSpeciesChange(option)}
                  >
                    <Text style={styles.speciesEmoji}>{SPECIES_EMOJI[option]}</Text>
                    <Text style={[styles.speciesText, { color: colors.text }]}>
                      {SPECIES_LABELS[option]}
                    </Text>
                    {selected ? (
                      <Text style={[styles.speciesSelected, { color: colors.primary }]}>✓</Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
            {savingSpecies ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 14 }} />
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={backdropModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setBackdropModalVisible(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setBackdropModalVisible(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: colors.surface }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Choose Background</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.backdropGroupRow}>
              {BACKDROP_GROUPS.map((group) => {
                const selected = group === backdropGroup;
                return (
                  <Pressable
                    key={group}
                    style={[
                      styles.backdropGroupChip,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? `${colors.primary}1a` : 'transparent',
                      },
                    ]}
                    onPress={() => setBackdropGroup(group)}
                  >
                    <Text style={[styles.backdropGroupChipText, { color: colors.text }]}>{group}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView style={styles.backdropList} contentContainerStyle={styles.backdropListContent}>
              {groupedBackdrops.map((item) => {
                const selected = item.id === backdropId;
                return (
                  <Pressable
                    key={item.id}
                    style={[
                      styles.backdropOption,
                      {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? `${colors.primary}10` : 'transparent',
                      },
                    ]}
                    onPress={() => onBackdropSelect(item.id)}
                  >
                    <View style={styles.backdropThumbWrap}>
                      {item.source ? (
                        <Image source={item.source} style={styles.backdropThumb} resizeMode={item.resizeMode ?? 'cover'} />
                      ) : (
                        <View style={[styles.backdropThumb, styles.backdropThumbPlaceholder]} />
                      )}
                    </View>
                    <Text style={[styles.backdropLabel, { color: colors.text }]}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090c12',
  },
  roomHost: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hudRoot: {
    position: 'absolute',
  },
  hudStack: {
    gap: 8,
  },
  hudButton: {
    minWidth: 108,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: 'rgba(10,12,18,0.74)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  hudButtonText: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  savedBadge: {
    alignSelf: 'center',
    marginTop: 2,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(16,185,129,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  savedBadgeText: {
    color: '#ecfeff',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
  },
  subtle: {
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 40,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 16,
  },
  speciesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  speciesOption: {
    width: '30%',
    borderWidth: 2,
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  speciesEmoji: {
    fontSize: 30,
    marginBottom: 6,
  },
  speciesText: {
    fontSize: 12,
    fontWeight: '700',
  },
  speciesSelected: {
    fontSize: 11,
    fontWeight: '800',
    marginTop: 2,
  },
  backdropGroupRow: {
    gap: 8,
    paddingBottom: 10,
  },
  backdropGroupChip: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  backdropGroupChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  backdropList: {
    maxHeight: 310,
  },
  backdropListContent: {
    gap: 10,
    paddingBottom: 8,
  },
  backdropOption: {
    borderWidth: 1.5,
    borderRadius: 12,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backdropThumbWrap: {
    width: 84,
    height: 52,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
  },
  backdropThumb: {
    width: '100%',
    height: '100%',
  },
  backdropThumbPlaceholder: {
    backgroundColor: '#111827',
  },
  backdropLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
});
