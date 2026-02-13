import React, {useState, useMemo, useCallback} from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  Dimensions,
  Platform,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {RootStackParamList, Medication} from '@types';
import {SchedulingService} from '@services/SchedulingService';
import {MaterialIcons as Icon} from '@expo/vector-icons';
import { useAppData } from '../../context/AppDataContext';
import { useTheme } from '../../context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

type ViewMode = 'list' | 'grid1' | 'grid2';

const SCREEN_WIDTH = Dimensions.get('window').width;
const GRID_PADDING = 16;
const GRID_GAP = 12;

// Item heights for getItemLayout optimization
const LIST_ITEM_HEIGHT = 88; // listCard height: 44 icon + 28 padding + 16 text ≈ 88
const LIST_ITEM_MARGIN = 10;
const GRID1_ITEM_HEIGHT = 140; // Large grid
const GRID2_ITEM_HEIGHT = 130; // Small grid

// Helper to normalize medication fields once (avoid repeated computation in render)
const normalizeMedication = (item: any) => {
  const raw = item;
  return {
    id: item.id ?? raw.medication_key ?? Math.random(),
    name: item.drugName ?? raw.drug_name ?? 'Unknown med',
    strength: item.strength ?? raw.strength ?? '',
    dosage: item.dosage ?? raw.dosage ?? raw.qty_text ?? '',
    frequency: item.frequency ?? raw.frequency ?? raw.frequency_text ?? '',
    instructions: item.instructions ?? raw.instructions ?? raw.instruction ?? '',
    rfidTagId: item.rfidTagId ?? raw.rfid_tag_id ?? '',
    quantity: item.quantity ?? raw.quantity ?? raw.qty ?? raw.qty_text ?? '',
    refills: item.refills ?? raw.refills ?? raw.refills_text ?? '',
    nextDose: SchedulingService.getNextDoseTime(item),
    raw: item, // Keep original for navigation
  };
};

// Medication icon mapping based on name patterns
const getMedicationIcon = (name: string): keyof typeof Icon.glyphMap => {
  const lowerName = name.toLowerCase();
  if (lowerName.includes('vitamin') || lowerName.includes('supplement')) return 'eco';
  if (lowerName.includes('pain') || lowerName.includes('ibuprofen') || lowerName.includes('aspirin')) return 'healing';
  if (lowerName.includes('heart') || lowerName.includes('cardio')) return 'favorite';
  if (lowerName.includes('sleep') || lowerName.includes('melatonin')) return 'nightlight';
  if (lowerName.includes('allergy') || lowerName.includes('antihistamine')) return 'air';
  return 'medication';
};

const HomeScreen: React.FC = () => {
  const navigation = useNavigation<NavigationProp>();
  const { medications, refreshMedications } = useAppData();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('list');

  // Load saved view mode on mount
  React.useEffect(() => {
    AsyncStorage.getItem('medicationsViewMode').then((saved) => {
      if (saved && ['list', 'grid1', 'grid2'].includes(saved)) {
        setViewMode(saved as ViewMode);
      }
    });
  }, []);

  // Save view mode when changed
  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    AsyncStorage.setItem('medicationsViewMode', mode);
  }, []);

  // Memoize normalized medication list - only recomputes when medications change
  const medList = useMemo(() => {
    const meds = Array.isArray(medications) ? medications : [];
    return meds.map(normalizeMedication);
  }, [medications]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshMedications();
    setRefreshing(false);
  }, [refreshMedications]);

  const handleAddMedication = useCallback(() => {
    navigation.navigate('LabelCapture');
  }, [navigation]);

  const handleMedicationPress = useCallback((medication: any) => {
    // Normalize the medication object for navigation:
    // Backend medications have numeric `id` but the frontend type expects string.
    // Ensure id is always a string to prevent type mismatch in downstream screens.
    const normalized = {
      ...medication,
      id: String(medication.id),
    };
    navigation.navigate('MedicationDetails', {
      medication: normalized,
    });
  }, [navigation]);

  // Calculate grid item width
  const getGridItemWidth = () => {
    if (viewMode === 'grid2') {
      return (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP) / 2;
    }
    return SCREEN_WIDTH - GRID_PADDING * 2;
  };

  // Render list view item
  const renderListItem = ({ item }: { item: ReturnType<typeof normalizeMedication> }) => {
    return (
      <TouchableOpacity
        style={[styles.listCard, { backgroundColor: colors.surface }]}
        onPress={() => handleMedicationPress(item.raw)}
        activeOpacity={0.7}
      >
        <View style={[styles.listIcon, { backgroundColor: isDark ? `${colors.primary}20` : '#F0F7FF' }]}>
          <Icon name={getMedicationIcon(item.name)} size={28} color={colors.primary} />
        </View>
        <View style={styles.listInfo}>
          <Text style={[styles.listName, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
          <Text style={[styles.listDetail, { color: colors.textSecondary }]} numberOfLines={1}>
            {item.strength || item.dosage || item.frequency || 'No details'}
          </Text>
          {item.nextDose && (
            <View style={[styles.listNextDose, { backgroundColor: isDark ? `${colors.primary}15` : '#F0F7FF' }]}>
              <Icon name="access-time" size={12} color={colors.primary} />
              <Text style={[styles.listNextDoseText, { color: colors.primary }]}>
                {SchedulingService.formatTime(item.nextDose)}
              </Text>
            </View>
          )}
        </View>
        <Icon name="chevron-right" size={20} color={colors.textSecondary} />
      </TouchableOpacity>
    );
  };

  // Render grid view item
  const renderGridItem = ({ item }: { item: ReturnType<typeof normalizeMedication> }) => {
    const width = getGridItemWidth();
    const isLargeGrid = viewMode === 'grid1';
    
    return (
      <TouchableOpacity
        style={[
          styles.gridCard,
          { 
            backgroundColor: colors.surface,
            width: width,
            height: isLargeGrid ? 140 : 130,
            marginBottom: isLargeGrid ? GRID_GAP : 0,
          }
        ]}
        onPress={() => handleMedicationPress(item.raw)}
        activeOpacity={0.7}
      >
        <View style={[
          styles.gridIcon,
          { 
            backgroundColor: isDark ? `${colors.primary}20` : '#F0F7FF',
            width: isLargeGrid ? 56 : 44,
            height: isLargeGrid ? 56 : 44,
            borderRadius: isLargeGrid ? 16 : 12,
          }
        ]}>
          <Icon name={getMedicationIcon(item.name)} size={isLargeGrid ? 28 : 22} color={colors.primary} />
        </View>
        <Text 
          style={[
            styles.gridName, 
            { color: colors.text, fontSize: isLargeGrid ? 16 : 14 }
          ]} 
          numberOfLines={2}
        >
          {item.name}
        </Text>
        {item.strength && (
          <Text style={[styles.gridStrength, { color: colors.textSecondary }]} numberOfLines={1}>
            {item.strength}
          </Text>
        )}
        {item.nextDose && (
          <View style={[styles.gridNextDose, { backgroundColor: isDark ? `${colors.primary}15` : '#F0F7FF' }]}>
            <Icon name="access-time" size={10} color={colors.primary} />
            <Text style={[styles.gridNextDoseText, { color: colors.primary }]}>
              {SchedulingService.formatTime(item.nextDose)}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const renderItem = viewMode === 'list' ? renderListItem : renderGridItem;

  // Cycle through view modes
  const cycleViewMode = useCallback(() => {
    const modes: ViewMode[] = ['list', 'grid1', 'grid2'];
    const currentIndex = modes.indexOf(viewMode);
    const nextIndex = (currentIndex + 1) % modes.length;
    handleViewModeChange(modes[nextIndex]);
  }, [viewMode, handleViewModeChange]);

  // Get icon for current view mode
  const getViewModeIcon = (): keyof typeof Icon.glyphMap => {
    switch (viewMode) {
      case 'list': return 'view-list';
      case 'grid1': return 'view-agenda';
      case 'grid2': return 'grid-view';
      default: return 'view-list';
    }
  };

  const renderEmptyState = () => (
    <View style={styles.emptyState}>
      <View style={[styles.emptyIcon, { backgroundColor: isDark ? colors.surface : '#F5F5F5' }]}>
        <Icon name="medication" size={48} color={colors.textSecondary} />
      </View>
      <Text style={[styles.emptyStateTitle, { color: colors.text }]}>No Medications</Text>
      <Text style={[styles.emptyStateText, { color: colors.textSecondary }]}>
        Tap the + button to add your first medication
      </Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header with View Mode Selector */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top }]}>
        <View style={styles.headerPlaceholder} />
        <Text style={[styles.headerTitle, { color: colors.text }]}>Medications</Text>
        <TouchableOpacity
          style={[
            styles.viewModeButton,
            { backgroundColor: isDark ? `${colors.primary}30` : `${colors.primary}15` }
          ]}
          onPress={cycleViewMode}
        >
          <Icon name={getViewModeIcon()} size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>
      <FlatList
        data={medList}
        renderItem={renderItem}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={[
          styles.listContent,
          viewMode !== 'list' && styles.gridContent,
        ]}
        numColumns={viewMode === 'grid2' ? 2 : 1}
        key={viewMode} // Force re-render when view mode changes
        columnWrapperStyle={viewMode === 'grid2' ? styles.gridRow : undefined}
        ListEmptyComponent={renderEmptyState}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        // Performance optimizations
        getItemLayout={(data, index) => {
          if (viewMode === 'list') {
            return {
              length: LIST_ITEM_HEIGHT + LIST_ITEM_MARGIN,
              offset: (LIST_ITEM_HEIGHT + LIST_ITEM_MARGIN) * index,
              index,
            };
          } else if (viewMode === 'grid1') {
            return {
              length: GRID1_ITEM_HEIGHT + GRID_GAP,
              offset: (GRID1_ITEM_HEIGHT + GRID_GAP) * index,
              index,
            };
          } else {
            // grid2 mode - 2 columns, so each row represents 2 items
            const rowIndex = Math.floor(index / 2);
            return {
              length: GRID2_ITEM_HEIGHT,
              offset: (GRID2_ITEM_HEIGHT + GRID_GAP) * rowIndex,
              index,
            };
          }
        }}
        removeClippedSubviews={true}
        maxToRenderPerBatch={viewMode === 'list' ? 10 : 8}
        updateCellsBatchingPeriod={50}
        windowSize={11}
        initialNumToRender={viewMode === 'list' ? 15 : 12}
      />

      <TouchableOpacity style={[styles.fab, { backgroundColor: colors.primary }]} onPress={handleAddMedication}>
        <Icon name="add" size={28} color="white" />
      </TouchableOpacity>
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
  viewModeButton: {
    padding: 8,
    borderRadius: 8,
  },
  listContent: {
    padding: 16,
    paddingBottom: 100,
  },
  gridContent: {
    paddingBottom: 100,
  },
  gridRow: {
    justifyContent: 'space-between',
    marginBottom: GRID_GAP,
  },
  // List view styles
  listCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  listIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  listInfo: {
    flex: 1,
  },
  listName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 2,
  },
  listDetail: {
    fontSize: 13,
    marginBottom: 4,
  },
  listNextDose: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    alignSelf: 'flex-start',
    gap: 4,
  },
  listNextDoseText: {
    fontSize: 11,
    fontWeight: '500',
  },
  // Grid view styles
  gridCard: {
    borderRadius: 16,
    padding: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  gridIcon: {
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  gridName: {
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 2,
  },
  gridStrength: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 6,
  },
  gridNextDose: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    gap: 3,
    marginTop: 4,
  },
  gridNextDoseText: {
    fontSize: 10,
    fontWeight: '500',
  },
  // Empty state
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 120,
    paddingHorizontal: 40,
  },
  emptyIcon: {
    width: 100,
    height: 100,
    borderRadius: 50,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  emptyStateTitle: {
    fontSize: 20,
    fontWeight: '600',
    marginBottom: 8,
  },
  emptyStateText: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
});

export default HomeScreen;
