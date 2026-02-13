/**
 * Adherence Storage - Adherence record and statistics operations
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AdherenceRecord, PatientStats } from '@types';
import { STORAGE_KEYS } from './keys';
import { getCurrentUserId } from './user';
import { getMedications } from './medications';
import { logger } from '@utils/logger';

// Cache for patient stats to avoid expensive recalculations
let patientStatsCache: PatientStats | null = null;
let patientStatsCacheTimestamp: number = 0;
const STATS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Get user-specific storage key
 */
async function getUserKey(baseKey: string): Promise<string> {
  const userId = await getCurrentUserId();
  return userId ? `${baseKey}_${userId}` : baseKey;
}

/**
 * Save adherence record
 */
export async function saveAdherenceRecord(record: AdherenceRecord): Promise<void> {
  try {
    const records = await getAdherenceRecords();
    const index = records.findIndex(r => r.id === record.id);

    if (index >= 0) {
      records[index] = record;
    } else {
      records.push(record);
    }

    const key = await getUserKey(STORAGE_KEYS.ADHERENCE_RECORDS);
    await AsyncStorage.setItem(key, JSON.stringify(records));

    // Invalidate stats cache since data changed
    invalidatePatientStatsCache();
  } catch (error) {
    logger.error('Error saving adherence record:', error);
    throw error;
  }
}

/**
 * Get all adherence records
 */
export async function getAdherenceRecords(): Promise<AdherenceRecord[]> {
  try {
    const key = await getUserKey(STORAGE_KEYS.ADHERENCE_RECORDS);
    const data = await AsyncStorage.getItem(key);
    if (!data) return [];
    
    const records = JSON.parse(data);
    return records.map((rec: any) => ({
      ...rec,
      scheduledTime: new Date(rec.scheduledTime),
      takenTime: rec.takenTime ? new Date(rec.takenTime) : undefined,
    }));
  } catch (error) {
    logger.error('Error getting adherence records:', error);
    return [];
  }
}

/**
 * Get adherence records for a specific medication
 */
export async function getAdherenceRecordsForMedication(
  medicationId: string,
): Promise<AdherenceRecord[]> {
  const allRecords = await getAdherenceRecords();
  const safeRecords = Array.isArray(allRecords) ? allRecords : [];
  return safeRecords.filter(r => r.medicationId === medicationId);
}

/**
 * Calculate patient statistics with caching
 * Optimized: Single-pass calculation for streaks and counts
 * Cache TTL: 5 minutes to avoid expensive recalculations on dashboard
 *
 * @param forceRefresh - Skip cache and recalculate (default: false)
 */
export async function getPatientStats(forceRefresh: boolean = false): Promise<PatientStats> {
  // Check cache first (unless force refresh requested)
  if (!forceRefresh && patientStatsCache) {
    const cacheAge = Date.now() - patientStatsCacheTimestamp;
    if (cacheAge < STATS_CACHE_TTL) {
      logger.debug(`📊 Using cached patient stats (${Math.round(cacheAge / 1000)}s old)`);
      return patientStatsCache;
    }
  }

  logger.debug('📊 Calculating patient stats...');
  const medications = await getMedications();
  const records = await getAdherenceRecords();

  const totalRecords = records.length;
  if (totalRecords === 0) {
    const stats: PatientStats = {
      totalMedications: medications.length,
      adherencePercentage: 0,
      currentStreak: 0,
      longestStreak: 0,
      missedDoses: 0,
      onTimeDoses: 0,
    };

    // Cache the result
    patientStatsCache = stats;
    patientStatsCacheTimestamp = Date.now();
    return stats;
  }

  // Sort once, then single-pass for all stats
  const sortedRecords = records
    .sort((a, b) => b.scheduledTime.getTime() - a.scheduledTime.getTime());

  let takenOnTime = 0;
  let missed = 0;
  let currentStreak = 0;
  let longestStreak = 0;
  let tempStreak = 0;
  let foundFirstMissed = false;

  for (const record of sortedRecords) {
    // Count stats
    if (record.status === 'taken' && (record.lateness || 0) <= 15) {
      takenOnTime++;
    }
    if (record.status === 'missed') {
      missed++;
    }

    // Calculate streaks
    if (record.status === 'taken') {
      tempStreak++;
      longestStreak = Math.max(longestStreak, tempStreak);
      if (!foundFirstMissed) {
        currentStreak++;
      }
    } else if (record.status === 'missed') {
      tempStreak = 0;
      foundFirstMissed = true;
    }
  }

  const stats: PatientStats = {
    totalMedications: medications.length,
    adherencePercentage: (takenOnTime / totalRecords) * 100,
    currentStreak,
    longestStreak,
    missedDoses: missed,
    onTimeDoses: takenOnTime,
  };

  // Cache the result
  patientStatsCache = stats;
  patientStatsCacheTimestamp = Date.now();

  logger.debug('📊 ✅ Patient stats calculated and cached');
  return stats;
}

/**
 * Invalidate patient stats cache
 * Call this when adherence records are added/modified
 */
export function invalidatePatientStatsCache(): void {
  patientStatsCache = null;
  patientStatsCacheTimestamp = 0;
  logger.debug('📊 Patient stats cache invalidated');
}
