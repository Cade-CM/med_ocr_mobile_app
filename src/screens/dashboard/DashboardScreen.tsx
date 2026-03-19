import React, {useState, useCallback, useMemo} from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Dimensions,
  TouchableOpacity,
} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {PatientStats, RootStackParamList} from '@types';
import {StorageService} from '@services/StorageService';
import {MaterialIcons as Icon} from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const {width} = Dimensions.get('window');
type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

const DashboardScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<PatientStats>({
    totalMedications: 0,
    adherencePercentage: 0,
    currentStreak: 0,
    longestStreak: 0,
    missedDoses: 0,
    onTimeDoses: 0,
  });
  const [refreshing, setRefreshing] = useState(false);

  // Memoize derived values to avoid recalculation on every render
  const safeMissedDoses = useMemo(() => {
    if (Array.isArray(stats?.missedDoses)) {
      return stats.missedDoses.length;
    }
    if (typeof stats?.missedDoses === 'number') {
      return stats.missedDoses;
    }
    return 0;
  }, [stats?.missedDoses]);

  const adherenceColor = useMemo(() => {
    const percentage = stats.adherencePercentage;
    if (percentage >= 80) return '#34C759';
    if (percentage >= 60) return '#FF9500';
    return '#FF3B30';
  }, [stats.adherencePercentage]);

  const loadStats = async () => {
    const patientStats = await StorageService.getPatientStats();
    setStats(patientStats);
  };

  useFocusEffect(
    useCallback(() => {
      loadStats();
    }, []),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadStats();
    setRefreshing(false);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top }]}>
        <View style={styles.headerPlaceholder} />
        <Text style={[styles.headerTitle, { color: colors.text }]}>Dashboard</Text>
        <View style={styles.headerPlaceholder} />
      </View>
      
      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }>
        <View style={styles.content}>
          {/* Title Section */}
          <Text style={[styles.title, { color: colors.text }]}>Your Progress</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Track your medication adherence journey
          </Text>
          <TouchableOpacity
            style={[styles.petBtn, { backgroundColor: colors.primary }]}
            onPress={() => navigation.navigate('PetHome')}
          >
            <Icon name="pets" size={20} color="#FFFFFF" />
            <Text style={styles.petBtnText}>Open Pet Companion</Text>
          </TouchableOpacity>

          {/* Adherence Circle */}
          <View style={styles.adherenceCircleContainer}>
            <View
              style={[styles.adherenceCircle, { borderColor: adherenceColor, backgroundColor: colors.surface }]}
            >
              <Text style={[styles.adherencePercentage, {color: adherenceColor}]}>
              {stats.adherencePercentage.toFixed(0)}%
            </Text>
            <Text style={[styles.adherenceLabel, { color: colors.textSecondary }]}>Adherence</Text>
          </View>
        </View>

        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Icon name="medication" size={30} color={colors.primary} />
            <Text style={[styles.statValue, { color: colors.text }]}>{stats.totalMedications}</Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Active Medications</Text>
          </View>

          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Icon name="local-fire-department" size={30} color="#FF9500" />
            <Text style={[styles.statValue, { color: colors.text }]}>{stats.currentStreak}</Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Current Streak</Text>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Icon name="emoji-events" size={30} color="#FFD700" />
            <Text style={[styles.statValue, { color: colors.text }]}>{stats.longestStreak}</Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>Longest Streak</Text>
          </View>

          <View style={[styles.statCard, { backgroundColor: colors.surface }]}>
            <Icon name="check-circle" size={30} color="#34C759" />
            <Text style={[styles.statValue, { color: colors.text }]}>{stats.onTimeDoses}</Text>
            <Text style={[styles.statLabel, { color: colors.textSecondary }]}>On-Time Doses</Text>
          </View>
        </View>

        {/* Missed Doses */}
        {safeMissedDoses > 0 && (
          <View style={[styles.warningCard, { backgroundColor: isDark ? '#3D2E00' : '#FFF3CD' }]}>
            <Icon name="warning" size={24} color="#FF9500" />
            <View style={styles.warningText}>
              <Text style={[styles.warningTitle, { color: colors.text }]}>Missed Doses</Text>
              <Text style={[styles.warningDescription, { color: colors.textSecondary }]}>
                You've missed {safeMissedDoses} doses. Try setting additional
                reminders to improve adherence.
              </Text>
            </View>
          </View>
        )}

        {/* Motivation Card */}
        {stats.currentStreak >= 7 && (
          <View style={[styles.motivationCard, { backgroundColor: colors.surface }]}>
            <Icon name="celebration" size={40} color={colors.primary} />
            <Text style={[styles.motivationTitle, { color: colors.text }]}>Amazing Job! 🎉</Text>
            <Text style={[styles.motivationText, { color: colors.textSecondary }]}>
              You've maintained a {stats.currentStreak}-day streak! Keep up the
              great work!
            </Text>
          </View>
        )}

        {stats.currentStreak === 0 && stats.totalMedications > 0 && (
          <View style={[styles.motivationCard, { backgroundColor: colors.surface }]}>
            <Icon name="track-changes" size={40} color={colors.primary} />
            <Text style={[styles.motivationTitle, { color: colors.text }]}>Start Your Journey</Text>
            <Text style={[styles.motivationText, { color: colors.textSecondary }]}>
              Take your medications on time today to start building your
              adherence streak!
            </Text>
          </View>
        )}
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerPlaceholder: {
    width: 40,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: 20,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#333',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 15,
    color: '#666',
    marginBottom: 12,
  },
  petBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 16,
  },
  petBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  adherenceCircleContainer: {
    alignItems: 'center',
    marginBottom: 28,
  },
  adherenceCircle: {
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 10,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  adherencePercentage: {
    fontSize: 44,
    fontWeight: '700',
    marginBottom: 4,
  },
  adherenceLabel: {
    fontSize: 15,
    color: '#666',
    fontWeight: '500',
  },
  statsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  statCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    marginHorizontal: 5,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  statValue: {
    fontSize: 28,
    fontWeight: '700',
    color: '#333',
    marginTop: 8,
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    color: '#666',
    textAlign: 'center',
    fontWeight: '500',
  },
  warningCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 16,
    marginTop: 16,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9500',
  },
  warningText: {
    flex: 1,
    marginLeft: 12,
  },
  warningTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#333',
    marginBottom: 4,
  },
  warningDescription: {
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
  },
  motivationCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    marginTop: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  motivationTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#333',
    marginTop: 14,
    marginBottom: 8,
  },
  motivationText: {
    fontSize: 15,
    color: '#666',
    textAlign: 'center',
    lineHeight: 22,
  },
});

export default DashboardScreen;
