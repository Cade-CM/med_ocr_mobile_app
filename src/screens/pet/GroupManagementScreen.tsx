import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '@types';
import { useTheme } from '../../context/ThemeContext';
import { requireUserKey } from '../../services/AuthService';
import { GroupService } from '../../services/GroupService';
import type { UserGroup } from '../../types/pet';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export default function GroupManagementScreen() {
  const { colors, isDark } = useTheme();
  const navigation = useNavigation<Nav>();

  const [loading, setLoading] = useState(true);
  const [currentUserKey, setCurrentUserKey] = useState<string | null>(null);
  const [groups, setGroups] = useState<UserGroup[]>([]);

  const [newGroupName, setNewGroupName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const [userKey, userGroups] = await Promise.all([
        requireUserKey(),
        GroupService.getUserGroups(),
      ]);
      setCurrentUserKey(userKey);
      setGroups(userGroups);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadGroups();
    }, [loadGroups])
  );

  const createGroup = async () => {
    if (!newGroupName.trim()) return;
    setBusy(true);
    try {
      const created = await GroupService.createGroup(newGroupName.trim());
      if (!created) {
        Alert.alert('Could Not Create Group', 'Please try again.');
      } else {
        setNewGroupName('');
        await loadGroups();
      }
    } finally {
      setBusy(false);
    }
  };

  const joinGroup = async () => {
    if (!joinCode.trim()) return;
    setBusy(true);
    try {
      const joined = await GroupService.joinGroupByCode(joinCode.trim());
      if (!joined) {
        Alert.alert('Invalid Code', 'Could not find or join that group.');
      } else {
        setJoinCode('');
        await loadGroups();
      }
    } finally {
      setBusy(false);
    }
  };

  const leaveOrDelete = (group: UserGroup) => {
    const isOwner = group.created_by === currentUserKey;
    Alert.alert(
      isOwner ? 'Delete Group?' : 'Leave Group?',
      isOwner
        ? 'This permanently deletes the group for all members.'
        : 'You will be removed from this group.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isOwner ? 'Delete' : 'Leave',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              const ok = isOwner
                ? await GroupService.deleteGroup(group.id)
                : await GroupService.leaveGroup(group.id);
              if (!ok) {
                Alert.alert('Action Failed', 'Please try again.');
              }
              await loadGroups();
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Create Group</Text>
        <TextInput
          value={newGroupName}
          onChangeText={setNewGroupName}
          placeholder="Group name"
          placeholderTextColor={colors.textSecondary}
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: isDark ? '#111827' : '#ffffff',
            },
          ]}
        />
        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={createGroup}
          disabled={busy}
        >
          <Text style={styles.primaryBtnText}>Create</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Join by Code</Text>
        <TextInput
          value={joinCode}
          onChangeText={(v) => setJoinCode(v.toUpperCase())}
          placeholder="8-character invite code"
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="characters"
          maxLength={8}
          style={[
            styles.input,
            {
              borderColor: colors.border,
              color: colors.text,
              backgroundColor: isDark ? '#111827' : '#ffffff',
            },
          ]}
        />
        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={joinGroup}
          disabled={busy}
        >
          <Text style={styles.primaryBtnText}>Join</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, flex: 1 }]}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Your Groups</Text>
        {loading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <FlatList
            data={groups}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingBottom: 8 }}
            ListEmptyComponent={
              <Text style={{ color: colors.textSecondary }}>No groups yet.</Text>
            }
            renderItem={({ item }) => (
              <View style={[styles.groupRow, { borderBottomColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{item.name}</Text>
                  <Text style={{ color: colors.textSecondary, marginTop: 2 }}>
                    Code: {item.invite_code} • Members: {item.member_count ?? 0}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.smallBtn, { borderColor: colors.primary }]}
                  onPress={() => navigation.navigate('GroupPetField', { groupId: item.id })}
                >
                  <Text style={{ color: colors.primary, fontWeight: '700' }}>Open</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.smallBtn, { borderColor: '#ef4444' }]}
                  onPress={() => leaveOrDelete(item)}
                >
                  <Text style={{ color: '#ef4444', fontWeight: '700' }}>
                    {item.created_by === currentUserKey ? 'Delete' : 'Leave'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 14,
    gap: 10,
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  primaryBtn: {
    marginTop: 10,
    borderRadius: 10,
    alignItems: 'center',
    paddingVertical: 11,
  },
  primaryBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  smallBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
});

