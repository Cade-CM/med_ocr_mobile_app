// Try to import NFC manager, but handle gracefully if not available (Expo Go)
let NfcManager: any = null;
let NfcTech: any = null;
let Ndef: any = null;
let NfcEvents: any = null;

try {
  const nfcModule = require('react-native-nfc-manager');
  NfcManager = nfcModule.default || nfcModule;
  NfcTech = nfcModule.NfcTech;
  Ndef = nfcModule.Ndef;
  NfcEvents = nfcModule.NfcEvents;
} catch (error) {
  console.log('⚠️ NFC module not available (running in Expo Go)');
}

/**
 * NFC Service - Handles RFID/NFC tag operations
 * Gracefully handles when NFC is unavailable (e.g., in Expo Go)
 */
export class NFCService {
  private static isInitialized = false;
  private static isAvailable = true;

  /**
   * Initialize NFC Manager
   */
  static async initialize(): Promise<boolean> {
    try {
      if (this.isInitialized) return this.isAvailable;

      // Check if NFC module exists (won't in Expo Go)
      if (!NfcManager || typeof NfcManager.isSupported !== 'function') {
        if (__DEV__) console.log('⚠️ NFC not available (requires development build)');
        this.isAvailable = false;
        this.isInitialized = true;
        return false;
      }

      const supported = await NfcManager.isSupported();
      if (!supported) {
        if (__DEV__) console.log('⚠️ NFC not supported on this device');
        this.isAvailable = false;
        this.isInitialized = true;
        return false;
      }

      await NfcManager.start();
      this.isInitialized = true;
      this.isAvailable = true;
      if (__DEV__) console.log('✅ NFC Manager initialized');
      return true;
    } catch (error) {
      if (__DEV__) console.error('Error initializing NFC:', error);
      this.isAvailable = false;
      this.isInitialized = true;
      return false;
    }
  }

  /**
   * Check if NFC is enabled on device
   */
  static async isEnabled(): Promise<boolean> {
    try {
      const initialized = await this.initialize();
      if (!initialized || !this.isAvailable) {
        return false;
      }
      return await NfcManager.isEnabled();
    } catch (error) {
      if (__DEV__) console.error('Error checking NFC status:', error);
      return false;
    }
  }

  /**
   * Read RFID tag ID and NDEF data
   * Returns both the physical tag ID and any medication key stored in NDEF
   */
  static async readTag(): Promise<{ tagId: string; medicationKey?: string } | null> {
    try {
      // Ensure NFC is initialized
      const initialized = await this.initialize();
      if (!initialized || !this.isAvailable) {
        if (__DEV__) console.log('⚠️ NFC not available');
        return null;
      }

      // Cancel any existing technology request first to avoid "only one request at a time" error
      try {
        await NfcManager.cancelTechnologyRequest();
        // Brief delay after cancel to let NFC system reset
        await new Promise(resolve => setTimeout(resolve, 50));
      } catch (e) {
        // Ignore - may not have an active request
      }

      if (__DEV__) console.log('[NFC] Requesting NDEF technology...');
      
      // Request NFC technology - this blocks until a tag is detected on Android
      await NfcManager.requestTechnology(NfcTech.Ndef);

      if (__DEV__) console.log('[NFC] Technology acquired, getting tag...');

      // Get tag information
      const tag = await NfcManager.getTag();
      
      if (!tag || !tag.id) {
        if (__DEV__) console.log('⚠️ No tag ID found');
        return null;
      }

      // Convert tag ID to hex string (handle both string and number[] types)
      const tagId = typeof tag.id === 'string' 
        ? tag.id 
        : this.byteArrayToHexString(tag.id as number[]);
      
      // Try to parse NDEF data for medication key
      const medicationKey = this.parseTagData(tag);
      
      if (__DEV__) {
        console.log('✅ Tag read successfully:', tagId.substring(0, 8) + '...', 
          medicationKey ? `(med: ${medicationKey})` : '(no NDEF data)');
      }

      return { tagId, medicationKey: medicationKey || undefined };
    } catch (error) {
      // Only log if not a deliberate cancellation
      if (__DEV__ && !this.scanCancelled) console.error('Error reading NFC tag:', error);
      return null;
    } finally {
      // Cancel technology request
      try {
        await NfcManager.cancelTechnologyRequest();
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }

  // Track if a scan is in progress to prevent double cleanup
  private static scanInProgress = false;
  private static scanCancelled = false;

  /**
   * Reset scan state - call before starting a new scan to ensure clean state
   */
  static resetScanState(): void {
    this.scanInProgress = false;
    this.scanCancelled = false;
  }

  /**
   * Read tag and wait indefinitely until tag is detected or scan is cancelled
   * Use cancel() to stop the scan
   */
  static async readTagUntilCancelled(): Promise<{
    success: boolean;
    tagId?: string;
    medicationKey?: string;
    error?: string;
  }> {
    // Reset state to ensure we can start fresh
    this.scanInProgress = true;
    this.scanCancelled = false;

    if (__DEV__) console.log('[NFC] readTagUntilCancelled started');

    try {
      // Ensure NFC is initialized
      const initialized = await this.initialize();
      if (!initialized || !this.isAvailable) {
        return { success: false, error: 'NFC not available (requires development build)' };
      }

      const enabled = await this.isEnabled();
      if (!enabled) {
        return { success: false, error: 'NFC is disabled. Please enable it in settings.' };
      }

      if (__DEV__) console.log('[NFC] NFC initialized and enabled, starting scan loop');

      // Keep trying to read until we get a tag or are cancelled
      while (!this.scanCancelled) {
        try {
          if (__DEV__) console.log('[NFC] Calling readTag()...');
          
          // Read tag - this blocks until a tag is detected
          const tagResult = await this.readTag();

          if (__DEV__) console.log('[NFC] readTag() returned:', tagResult ? 'tag found' : 'null');

          // Check if cancelled while waiting
          if (this.scanCancelled) {
            if (__DEV__) console.log('[NFC] Scan was cancelled');
            return { success: false, error: 'Cancelled' };
          }

          if (tagResult) {
            if (__DEV__) console.log('[NFC] Tag successfully read!');
            return { 
              success: true, 
              tagId: tagResult.tagId,
              medicationKey: tagResult.medicationKey,
            };
          }
          
          // No tag detected, wait a bit and retry
          if (__DEV__) console.log('[NFC] No tag detected, waiting before retry...');
          await new Promise(resolve => setTimeout(resolve, 500));
          
        } catch (error: any) {
          if (this.scanCancelled) {
            return { success: false, error: 'Cancelled' };
          }
          // Log error but continue trying
          if (__DEV__) {
            console.log('[NFC] Read attempt failed, retrying...', error.message);
          }
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }

      return { success: false, error: 'Cancelled' };
    } catch (error: any) {
      if (this.scanCancelled) {
        return { success: false, error: 'Cancelled' };
      }
      if (__DEV__) {
        console.error('Error reading tag:', error);
      }
      return { success: false, error: error.message || 'Failed to read tag' };
    } finally {
      this.scanInProgress = false;
    }
  }

  /**
   * Read tag with timeout and improved error handling
   * Returns tagId (physical ID) and medicationKey (from NDEF data if present)
   */
  static async readTagWithTimeout(timeoutMs: number = 10000): Promise<{
    success: boolean;
    tagId?: string;
    medicationKey?: string;
    error?: string;
  }> {
    // Prevent concurrent scans
    if (this.scanInProgress) {
      return { success: false, error: 'Scan already in progress' };
    }

    try {
      this.scanInProgress = true;

      // Ensure NFC is initialized
      const initialized = await this.initialize();
      if (!initialized || !this.isAvailable) {
        return { success: false, error: 'NFC not available (requires development build)' };
      }

      const enabled = await this.isEnabled();
      if (!enabled) {
        return { success: false, error: 'NFC is disabled. Please enable it in settings.' };
      }

      // Set up timeout with abort capability
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error('Timeout')), timeoutMs);
      });

      try {
        // Read tag with timeout
        const tagResult = await Promise.race([
          this.readTag(),
          timeoutPromise,
        ]);

        // Clear timeout on success
        if (timeoutId) clearTimeout(timeoutId);

        if (!tagResult) {
          return { success: false, error: 'No tag detected' };
        }

        return { 
          success: true, 
          tagId: tagResult.tagId,
          medicationKey: tagResult.medicationKey,
        };
      } catch (raceError: any) {
        // Clear timeout to prevent memory leak
        if (timeoutId) clearTimeout(timeoutId);
        throw raceError;
      }
    } catch (error: any) {
      if (error.message === 'Timeout') {
        return { success: false, error: 'Timeout' };
      }
      if (__DEV__) {
        console.error('Error reading tag with timeout:', error);
      }
      return { success: false, error: error.message || 'Failed to read tag' };
    } finally {
      this.scanInProgress = false;
      // Note: readTag() handles its own cleanup in its finally block
    }
  }

  /**
   * Write medication data to NFC tag
   * Stores the medication_key in NDEF format so we can verify which medication a tag belongs to
   * @param medicationKey - The unique medication_key identifier
   * @param medicationName - Human-readable name for display in errors
   */
  static async writeTag(medicationKey: string, medicationName: string): Promise<boolean> {
    try {
      const initialized = await this.initialize();
      if (!initialized || !this.isAvailable) {
        if (__DEV__) console.log('⚠️ NFC not available for writing');
        return false;
      }

      await NfcManager.requestTechnology(NfcTech.Ndef);

      // Create NDEF message with medication info
      // Format: MED:<medication_key> for parsing, plus human-readable name
      const bytes = Ndef.encodeMessage([
        Ndef.textRecord(`MED:${medicationKey}`),
        Ndef.textRecord(medicationName),
      ]);

      if (bytes) {
        await NfcManager.ndefHandler.writeNdefMessage(bytes);
        if (__DEV__) console.log('✅ Tag written successfully with medication_key:', medicationKey);
        return true;
      }

      return false;
    } catch (error) {
      if (__DEV__) console.error('Error writing NFC tag:', error);
      return false;
    } finally {
      if (this.isAvailable) {
        await NfcManager.cancelTechnologyRequest();
      }
    }
  }

  /**
   * Cancel any ongoing NFC operation
   */
  static async cancel(): Promise<void> {
    try {
      this.scanCancelled = true; // Signal cancellation
      this.scanInProgress = false; // Mark scan as not in progress
      if (this.isAvailable) {
        await NfcManager.cancelTechnologyRequest();
      }
    } catch (error) {
      // Ignore errors during cancel - common when no technology was requested
      if (__DEV__) {
        console.log('[NFC] Cancel completed (may have no active request)');
      }
    }
  }

  /**
   * Clean up NFC manager
   */
  static async cleanup(): Promise<void> {
    try {
      if (this.isAvailable) {
        await NfcManager.cancelTechnologyRequest();
        await NfcManager.unregisterTagEvent();
      }
      this.isInitialized = false;
    } catch (error) {
      if (__DEV__) console.error('Error cleaning up NFC:', error);
    }
  }

  /**
   * Convert byte array to hex string
   */
  private static byteArrayToHexString(bytes: number[]): string {
    return bytes
      .map(byte => {
        const hex = (byte & 0xFF).toString(16);
        return hex.length === 1 ? '0' + hex : hex;
      })
      .join(':')
      .toUpperCase();
  }

  /**
   * Parse tag data to extract medication ID (if written)
   */
  static parseTagData(tag: any): string | null {
    try {
      if (!tag?.ndefMessage || tag.ndefMessage.length === 0) {
        return null;
      }

      const firstRecord = tag.ndefMessage[0];
      if (!firstRecord) return null;

      const text = Ndef.text.decodePayload(firstRecord.payload);
      
      // Check if it's our medication tag format
      if (text.startsWith('MED:')) {
        return text.substring(4); // Remove 'MED:' prefix
      }

      return null;
    } catch (error) {
      if (__DEV__) console.error('Error parsing tag data:', error);
      return null;
    }
  }

  /**
   * Register background tag detection (for notifications)
   */
  static async registerTagEvent(
    callback: (tag: any) => void
  ): Promise<void> {
    try {
      await this.initialize();
      await NfcManager.setEventListener(NfcEvents.DiscoverTag, (tag: any) => {
        if (__DEV__) console.log('📱 Tag detected');
        callback(tag);
      });
    } catch (error) {
      if (__DEV__) console.error('Error registering tag event:', error);
    }
  }

  /**
   * Unregister background tag detection
   */
  static async unregisterTagEvent(): Promise<void> {
    try {
      await NfcManager.setEventListener(NfcEvents.DiscoverTag, null);
    } catch (error) {
      if (__DEV__) console.error('Error unregistering tag event:', error);
    }
  }
}
