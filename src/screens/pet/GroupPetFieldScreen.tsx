import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '@types';
import { useTheme } from '../../context/ThemeContext';
import { requireUserKey } from '../../services/AuthService';
import { GroupService } from '../../services/GroupService';
import { PetHealthService } from '../../services/PetHealthService';
import { PetInteractionService } from '../../services/PetInteractionService';
import type { InteractionType, Pet, UserGroup } from '../../types/pet';
import { AnimatedPet } from '../../components/pet/AnimatedPet';
import { InteractionMenu } from '../../components/pet/InteractionMenu';

type GroupFieldRoute = RouteProp<RootStackParamList, 'GroupPetField'>;

export default function GroupPetFieldScreen() {
  const { colors, isDark } = useTheme();
  const route = useRoute<GroupFieldRoute>();

  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [userKey, setUserKey] = useState<string>('');
  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [pets, setPets] = useState<Pet[]>([]);
  const [fieldSize, setFieldSize] = useState({ width: 0, height: 0 });
  const [targetPet, setTargetPet] = useState<Pet | null>(null);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId]
  );

  const loadBase = useCallback(async () => {
    setLoading(true);
    try {
      const currentUserKey = await requireUserKey();
      const userGroups = await GroupService.getUserGroups();
      setUserKey(currentUserKey);
      setGroups(userGroups);

      const requestedGroupId = route.params?.groupId;
      const initial = requestedGroupId && userGroups.some((g) => g.id === requestedGroupId)
        ? requestedGroupId
        : userGroups[0]?.id ?? null;
      setSelectedGroupId(initial);
    } finally {
      setLoading(false);
    }
  }, [route.params?.groupId]);

  const loadPets = useCallback(async (groupId: string | null) => {
    if (!groupId) {
      setPets([]);
      return;
    }
    const groupPets = await PetHealthService.getGroupPets(groupId);
    setPets(groupPets);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadBase();
    }, [loadBase])
  );

  useEffect(() => {
    loadPets(selectedGroupId);
  }, [selectedGroupId, loadPets]);

  useEffect(() => {
    if (!selectedGroupId) return;
    const channel = GroupService.subscribeToGroupPets(selectedGroupId, () => {
      loadPets(selectedGroupId);
    });
    return () => {
      channel.unsubscribe();
    };
  }, [selectedGroupId, loadPets]);

  const onPetPress = (pet: Pet) => {
    if (pet.user_key === userKey) return;
    setTargetPet(pet);
  };

  const sendInteraction = async (type: InteractionType) => {
    if (!targetPet) return;
    setSending(true);
    try {
      const sent = await PetInteractionService.sendInteraction(targetPet.id, type);
      if (!sent) {
        Alert.alert('Interaction Failed', 'Please try again.');
        return;
      }
      setTargetPet(null);
      await loadPets(selectedGroupId);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!groups.length) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 20 }]}>
        <Text style={[styles.title, { color: colors.text }]}>No Groups Yet</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Join or create a group to see and interact with other pets.
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.title, { color: colors.text }]}>Group Pet Field</Text>
      <ScrollView
        horizontal
        style={styles.groupScroller}
        contentContainerStyle={{ gap: 8, paddingRight: 6 }}
        showsHorizontalScrollIndicator={false}
      >
        {groups.map((group) => {
          const selected = group.id === selectedGroupId;
          return (
            <TouchableOpacity
              key={group.id}
              style={[
                styles.groupChip,
                {
                  borderColor: selected ? colors.primary : colors.border,
                  backgroundColor: selected ? `${colors.primary}20` : colors.surface,
                },
              ]}
              onPress={() => setSelectedGroupId(group.id)}
            >
              <Text style={{ color: selected ? colors.primary : colors.text, fontWeight: '700' }}>
                {group.name}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {selectedGroup ? `Active Group: ${selectedGroup.name}` : 'Select a group'}
      </Text>

      <View
        style={[styles.field, { backgroundColor: isDark ? '#082f49' : '#ecfeff' }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          setFieldSize({ width, height });
        }}
      >
        {fieldSize.width > 0 && fieldSize.height > 0
          ? pets.map((pet) => (
              <AnimatedPet
                key={pet.id}
                pet={pet}
                containerWidth={fieldSize.width}
                containerHeight={fieldSize.height}
                ownerName={pet.user?.display_name || pet.user?.first_name || 'Friend'}
                showOwner
                onPress={() => onPetPress(pet)}
              />
            ))
          : null}
      </View>

      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        Tap another user's pet to send encouragement.
      </Text>

      <InteractionMenu
        visible={!!targetPet}
        petName={targetPet?.name}
        loading={sending}
        onClose={() => setTargetPet(null)}
        onSelect={sendInteraction}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 14,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
  },
  groupScroller: {
    marginTop: 10,
    maxHeight: 38,
  },
  groupChip: {
    borderWidth: 1.5,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  field: {
    flex: 1,
    minHeight: 280,
    borderRadius: 14,
    marginTop: 12,
    overflow: 'hidden',
  },
});

