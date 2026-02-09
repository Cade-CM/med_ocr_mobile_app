/**
 * NFC Dose Confirmation Service
 * 
 * ============================================================================
 * OVERVIEW
 * ============================================================================
 * 
 * This service centralizes NFC-based dose confirmation logic. It provides:
 * 
 * 1. Tag validation against linked medications
 * 2. Dose confirmation with proper adherence record creation
 * 3. Notification cancellation after confirmation
 * 4. Error handling for various NFC failure modes
 * 
 * SECURITY CONSIDERATIONS:
 * - Tag UIDs are stored directly in the database. While NFC tags can be cloned,
 *   the threat model here is low: an attacker would need physical access to
 *   the user's medication bottle AND their app to falsely confirm doses.
 * - For higher security needs, NDEF payloads with app-specific tokens can be used.
 * - No raw tag IDs are logged in production.
 * 
 * USAGE:
 *   import { NFCDoseConfirmationService } from '@services/NFCDoseConfirmationService';
 *   
 *   // Scan and confirm a specific dose
 *   const result = await NFCDoseConfirmationService.scanAndConfirmDose(medication, scheduledTime);
 *   
 *   // Quick scan to find matching medication
 *   const result = await NFCDoseConfirmationService.scanAndFindMedication(medications);
 * ============================================================================
 */

import { NFCService } from './NFCService';
import { StorageService } from './StorageService';
import { onDoseMarkedTaken } from './notifications';
import { Medication, AdherenceRecord } from '@types';
import * as BackendService from './BackendService';

// ============================================================================
// Types
// ============================================================================

export interface NFCScanResult {
  success: boolean;
  tagId?: string;
  error?: NFCError;
}

export type NFCError = 
  | 'NFC_NOT_SUPPORTED'
  | 'NFC_DISABLED' 
  | 'SCAN_TIMEOUT'
  | 'SCAN_CANCELLED'
  | 'TAG_READ_ERROR'
  | 'NO_TAG_LINKED'
  | 'WRONG_MEDICATION'
  | 'CONFIRMATION_FAILED';

export interface NFCConfirmationResult {
  success: boolean;
  medication?: Medication;
  adherenceRecord?: AdherenceRecord;
  error?: NFCError;
  errorMessage?: string;
  /** When wrong tag: the medication that was actually scanned */
  scannedMedication?: Medication;
}

export interface NFCFindMedicationResult {
  success: boolean;
  medication?: Medication;
  tagId?: string;
  error?: NFCError;
  errorMessage?: string;
}

// ============================================================================
// Service
// ============================================================================

export class NFCDoseConfirmationService {
  
  /**
   * Check if NFC is available and enabled on this device
   */
  static async isNFCAvailable(): Promise<{ available: boolean; enabled: boolean; error?: NFCError }> {
    try {
      const initialized = await NFCService.initialize();
      if (!initialized) {
        return { available: false, enabled: false, error: 'NFC_NOT_SUPPORTED' };
      }
      
      const enabled = await NFCService.isEnabled();
      if (!enabled) {
        return { available: true, enabled: false, error: 'NFC_DISABLED' };
      }
      
      return { available: true, enabled: true };
    } catch (error) {
      console.error('[NFCDoseConfirmation] Error checking NFC availability:', error);
      return { available: false, enabled: false, error: 'NFC_NOT_SUPPORTED' };
    }
  }
  
  /**
   * Scan an NFC tag and confirm a specific scheduled dose
   * 
   * @param medication - The medication to confirm
   * @param scheduledTime - The scheduled time for the dose
   * @param confirmationWindowMinutes - How late a dose can be confirmed (default: 30)
   */
  static async scanAndConfirmDose(
    medication: Medication,
    scheduledTime: Date,
    confirmationWindowMinutes: number = 30
  ): Promise<NFCConfirmationResult> {
    // Check if medication has an NFC tag linked
    if (!medication.rfidTagId) {
      return {
        success: false,
        error: 'NO_TAG_LINKED',
        errorMessage: `No NFC tag is linked to ${medication.drugName}. Link a tag first.`,
      };
    }
    
    // Check NFC availability
    const nfcStatus = await this.isNFCAvailable();
    if (!nfcStatus.available) {
      return {
        success: false,
        error: nfcStatus.error,
        errorMessage: 'NFC is not supported on this device.',
      };
    }
    if (!nfcStatus.enabled) {
      return {
        success: false,
        error: 'NFC_DISABLED',
        errorMessage: 'NFC is disabled. Please enable it in your device settings.',
      };
    }
    
    // Scan the tag
    const scanResult = await NFCService.readTagWithTimeout(15000);
    
    if (!scanResult.success || !scanResult.tagId) {
      return {
        success: false,
        error: scanResult.error === 'Timeout' ? 'SCAN_TIMEOUT' : 'TAG_READ_ERROR',
        errorMessage: scanResult.error || 'Failed to read NFC tag.',
      };
    }
    
    // Validate tag matches medication
    if (!this.tagsMatch(scanResult.tagId, medication.rfidTagId)) {
      return {
        success: false,
        error: 'WRONG_MEDICATION',
        errorMessage: `This tag doesn't match ${medication.drugName}.`,
        // Note: We don't expose scanned tag ID for security
      };
    }
    
    // Tag matches! Create adherence record
    try {
      const now = new Date();
      const diffMinutes = Math.abs((now.getTime() - scheduledTime.getTime()) / (1000 * 60));
      const isOnTime = diffMinutes <= confirmationWindowMinutes;
      const lateness = now > scheduledTime ? diffMinutes : 0;
      
      const record: AdherenceRecord = {
        id: `adh_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        medicationId: medication.id,
        scheduledTime: scheduledTime,
        confirmedTime: now,
        takenTime: now,
        status: 'taken',
        confirmationMethod: 'rfid',
        rfidTagId: scanResult.tagId,
        isOnTime,
        lateness: lateness > 0 ? Math.round(lateness) : undefined,
      };
      
      await StorageService.saveAdherenceRecord(record);
      
      // Cancel conditional notifications
      try {
        await onDoseMarkedTaken(medication.id, scheduledTime);
      } catch (notifError) {
        // Don't fail confirmation for notification errors
        console.warn('[NFCDoseConfirmation] Failed to cancel notifications:', notifError);
      }
      
      // Log to backend
      try {
        if (medication.medication_key) {
          await BackendService.logMedEvent({
            medication_id: medication.medication_key,
            event_time: now.toISOString(),
            event_type: 'taken',
            source: 'rfid',
            metadata: {
              scheduled_time: scheduledTime.toISOString(),
              is_on_time: isOnTime,
              lateness: lateness > 0 ? Math.round(lateness) : undefined,
            },
          });
        }
      } catch (backendError) {
        // Don't fail confirmation for backend logging errors
        console.warn('[NFCDoseConfirmation] Failed to log to backend:', backendError);
      }
      
      if (__DEV__) {
        console.log(`[NFCDoseConfirmation] Dose confirmed via NFC for ${medication.drugName}`);
      }
      
      return {
        success: true,
        medication,
        adherenceRecord: record,
      };
      
    } catch (error) {
      console.error('[NFCDoseConfirmation] Error confirming dose:', error);
      return {
        success: false,
        error: 'CONFIRMATION_FAILED',
        errorMessage: 'Failed to save confirmation. Please try again.',
      };
    }
  }
  
  /**
   * Scan an NFC tag and find the matching medication from a list
   * 
   * Useful for quick confirmation when multiple medications are due.
   * 
   * @param medications - List of medications to search through
   */
  static async scanAndFindMedication(
    medications: Medication[]
  ): Promise<NFCFindMedicationResult> {
    // Check NFC availability
    const nfcStatus = await this.isNFCAvailable();
    if (!nfcStatus.available) {
      return {
        success: false,
        error: nfcStatus.error,
        errorMessage: 'NFC is not supported on this device.',
      };
    }
    if (!nfcStatus.enabled) {
      return {
        success: false,
        error: 'NFC_DISABLED',
        errorMessage: 'NFC is disabled. Please enable it in your device settings.',
      };
    }
    
    // Scan the tag
    const scanResult = await NFCService.readTagWithTimeout(15000);
    
    if (!scanResult.success || !scanResult.tagId) {
      return {
        success: false,
        error: scanResult.error === 'Timeout' ? 'SCAN_TIMEOUT' : 'TAG_READ_ERROR',
        errorMessage: scanResult.error || 'Failed to read NFC tag.',
      };
    }
    
    // Find matching medication
    const matchedMed = medications.find(med => 
      med.rfidTagId && this.tagsMatch(scanResult.tagId!, med.rfidTagId)
    );
    
    if (!matchedMed) {
      return {
        success: false,
        error: 'WRONG_MEDICATION',
        tagId: scanResult.tagId,
        errorMessage: 'No medication is linked to this tag.',
      };
    }
    
    return {
      success: true,
      medication: matchedMed,
      tagId: scanResult.tagId,
    };
  }
  
  /**
   * Quick scan and confirm: scan a tag, find the medication, and confirm the dose
   * 
   * @param medications - All medications to search through
   * @param getCurrentDoses - Function to get currently due doses
   */
  static async quickScanAndConfirm(
    medications: Medication[],
    confirmationWindowMinutes: number = 30
  ): Promise<NFCConfirmationResult> {
    // First, find which medication this tag belongs to
    const findResult = await this.scanAndFindMedication(medications);
    
    if (!findResult.success || !findResult.medication) {
      return {
        success: false,
        error: findResult.error,
        errorMessage: findResult.errorMessage,
      };
    }
    
    const medication = findResult.medication;
    
    // Find the most recent scheduled time for this medication
    // (Within the confirmation window)
    const now = new Date();
    const scheduledTime = this.findClosestScheduledTime(medication, now, confirmationWindowMinutes);
    
    if (!scheduledTime) {
      return {
        success: false,
        error: 'NO_TAG_LINKED', // Reusing error type - no dose is due
        errorMessage: `${medication.drugName} doesn't have a dose due right now.`,
        medication,
      };
    }
    
    // Confirm the dose (we already scanned, so create record directly)
    try {
      const diffMinutes = Math.abs((now.getTime() - scheduledTime.getTime()) / (1000 * 60));
      const isOnTime = diffMinutes <= confirmationWindowMinutes;
      const lateness = now > scheduledTime ? diffMinutes : 0;
      
      const record: AdherenceRecord = {
        id: `adh_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        medicationId: medication.id,
        scheduledTime: scheduledTime,
        confirmedTime: now,
        takenTime: now,
        status: 'taken',
        confirmationMethod: 'rfid',
        rfidTagId: findResult.tagId,
        isOnTime,
        lateness: lateness > 0 ? Math.round(lateness) : undefined,
      };
      
      await StorageService.saveAdherenceRecord(record);
      
      // Cancel conditional notifications
      try {
        await onDoseMarkedTaken(medication.id, scheduledTime);
      } catch (notifError) {
        console.warn('[NFCDoseConfirmation] Failed to cancel notifications:', notifError);
      }
      
      // Log to backend
      try {
        if (medication.medication_key) {
          await BackendService.logMedEvent({
            medication_id: medication.medication_key,
            event_time: now.toISOString(),
            event_type: 'taken',
            source: 'rfid',
            metadata: {
              scheduled_time: scheduledTime.toISOString(),
              is_on_time: isOnTime,
              lateness: lateness > 0 ? Math.round(lateness) : undefined,
            },
          });
        }
      } catch (backendError) {
        console.warn('[NFCDoseConfirmation] Failed to log to backend:', backendError);
      }
      
      return {
        success: true,
        medication,
        adherenceRecord: record,
      };
      
    } catch (error) {
      console.error('[NFCDoseConfirmation] Error in quick confirm:', error);
      return {
        success: false,
        error: 'CONFIRMATION_FAILED',
        errorMessage: 'Failed to save confirmation. Please try again.',
        medication,
      };
    }
  }
  
  /**
   * Cancel any ongoing NFC scan
   */
  static async cancelScan(): Promise<void> {
    await NFCService.cancel();
  }
  
  // ============================================================================
  // Private Helpers
  // ============================================================================
  
  /**
   * Compare two tag IDs for equality
   * Handles case-insensitivity and different formats
   */
  private static tagsMatch(scannedId: string, storedId: string): boolean {
    // Normalize: uppercase, remove common separators
    const normalize = (id: string) => 
      id.toUpperCase().replace(/[-:]/g, '');
    
    return normalize(scannedId) === normalize(storedId);
  }
  
  /**
   * Find the closest scheduled time for a medication within the confirmation window
   */
  private static findClosestScheduledTime(
    medication: Medication,
    now: Date,
    windowMinutes: number
  ): Date | null {
    const reminderTimes = medication.reminderTimes || [];
    if (reminderTimes.length === 0) return null;
    
    const windowMs = windowMinutes * 60 * 1000;
    const today = new Date(now);
    
    let closestTime: Date | null = null;
    let closestDiff = Infinity;
    
    // Check today's doses
    for (const time of reminderTimes) {
      let hours: number;
      let minutes: number;
      
      if (typeof time === 'string' && time.includes(':')) {
        const parts = time.split(':');
        hours = parseInt(parts[0], 10);
        minutes = parseInt(parts[1], 10);
      } else if (time instanceof Date) {
        hours = time.getHours();
        minutes = time.getMinutes();
      } else {
        continue;
      }
      
      // Create dose time for today
      const doseTime = new Date(today);
      doseTime.setHours(hours, minutes, 0, 0);
      
      const diff = Math.abs(now.getTime() - doseTime.getTime());
      
      // Is this dose within the confirmation window?
      if (diff <= windowMs && diff < closestDiff) {
        closestDiff = diff;
        closestTime = doseTime;
      }
    }
    
    // Also check yesterday's late-night doses (in case it's early morning)
    if (!closestTime) {
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      
      for (const time of reminderTimes) {
        let hours: number;
        let minutes: number;
        
        if (typeof time === 'string' && time.includes(':')) {
          const parts = time.split(':');
          hours = parseInt(parts[0], 10);
          minutes = parseInt(parts[1], 10);
        } else if (time instanceof Date) {
          hours = time.getHours();
          minutes = time.getMinutes();
        } else {
          continue;
        }
        
        // Only check late night doses (after 9pm)
        if (hours < 21) continue;
        
        const doseTime = new Date(yesterday);
        doseTime.setHours(hours, minutes, 0, 0);
        
        const diff = Math.abs(now.getTime() - doseTime.getTime());
        
        if (diff <= windowMs && diff < closestDiff) {
          closestDiff = diff;
          closestTime = doseTime;
        }
      }
    }
    
    return closestTime;
  }
}

export default NFCDoseConfirmationService;
