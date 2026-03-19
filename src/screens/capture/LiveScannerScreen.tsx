import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Animated,
  Platform,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '@types';
import { MaterialIcons } from '@expo/vector-icons';
import { MLKitOCRService, ScanProgress } from '@services/MLKitOCRService';
import { OCRService } from '@services/OCRService';
import * as FileSystem from 'expo-file-system/legacy';
import { useTheme } from '../../context/ThemeContext';
import { logger } from '@utils/logger';

// Dynamically import camera modules — they crash in Expo Go
let Camera: any = null;
let useCameraDevice: any = () => null;
let useCameraPermission: any = () => ({ hasPermission: false, requestPermission: async () => false });
let TextRecognition: any = null;
let CAMERA_AVAILABLE = false;

try {
  const visionCamera = require('react-native-vision-camera');
  Camera = visionCamera.Camera;
  useCameraDevice = visionCamera.useCameraDevice;
  useCameraPermission = visionCamera.useCameraPermission;
  TextRecognition = require('@react-native-ml-kit/text-recognition').default;
  CAMERA_AVAILABLE = true;
} catch {
  CAMERA_AVAILABLE = false;
}

type Props = NativeStackScreenProps<RootStackParamList, 'LiveScanner'>;

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

/** How often to capture a snapshot (ms). takeSnapshot is ~10ms vs ~300ms for takePhoto. */
const CAPTURE_INTERVAL_MS = 300;

const LiveScannerScreen: React.FC<Props> = ({ navigation }) => {
  const { colors } = useTheme();

  if (!CAMERA_AVAILABLE) {
    return (
      <View style={[styles.expoGoFallback, { backgroundColor: colors.background }]}>
        <MaterialIcons name="camera-alt" size={80} color={colors.textSecondary} />
        <Text style={[styles.expoGoTitle, { color: colors.text }]}>Camera Not Available</Text>
        <Text style={[styles.expoGoMessage, { color: colors.textSecondary }]}>
          The live scanner requires a development build.{'\n\n'}
          Expo Go doesn't support react-native-vision-camera.
        </Text>
        <TouchableOpacity
          style={[styles.expoGoButton, { backgroundColor: colors.primary }]}
          onPress={() =>
            navigation.navigate('MedicationReview', {
              imageUri: '',
              rawOcrText: '',
              parsedData: undefined,
              editMode: false,
            })
          }
        >
          <MaterialIcons name="edit" size={20} color="white" />
          <Text style={styles.expoGoButtonText}>Enter Manually Instead</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.expoGoBackButton} onPress={() => navigation.goBack()}>
          <Text style={[styles.expoGoBackText, { color: colors.primary }]}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // ─── Camera setup ───────────────────────────────────────────────────────────
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const cameraRef = useRef<any>(null);

  // ─── Scanning state ─────────────────────────────────────────────────────────
  const [isScanning, setIsScanning]       = useState(false);
  const [isProcessing, setIsProcessing]   = useState(false);
  const [scanProgress, setScanProgress]   = useState<ScanProgress | null>(null);
  const [enableTorch, setEnableTorch]     = useState(false);
  const [capturedFrames, setCapturedFrames] = useState(0);
  const [detectedText, setDetectedText]   = useState('');

  /**
   * Refs keep stale-closure-safe flags accessible inside the setInterval callback.
   * State values (isScanning, isProcessing) can't be read reliably inside a
   * closure created at interval-setup time, so we mirror them into refs.
   */
  const isScanningRef    = useRef(false);
  const isProcessingRef  = useRef(false);
  const isMountedRef     = useRef(true);
  const scanIntervalRef  = useRef<NodeJS.Timeout | null>(null);
  const enableTorchRef   = useRef(false);

  // Keep refs in sync with state
  useEffect(() => { isScanningRef.current   = isScanning;   }, [isScanning]);
  useEffect(() => { isProcessingRef.current = isProcessing; }, [isProcessing]);
  useEffect(() => { enableTorchRef.current  = enableTorch;  }, [enableTorch]);

  // ─── Animations ─────────────────────────────────────────────────────────────
  const pulseAnim    = useRef(new Animated.Value(1)).current;
  const scanLineAnim = useRef(new Animated.Value(0)).current;
  const rotateHintAnim = useRef(new Animated.Value(0)).current;

  // ─── Cleanup ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
    };
  }, []);

  // ─── Scanning animations ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isScanning) return;

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.2, duration: 800, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1,   duration: 800, useNativeDriver: true }),
      ])
    );
    pulse.start();

    const scanLine = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLineAnim, { toValue: 1, duration: 1800, useNativeDriver: true }),
        Animated.timing(scanLineAnim, { toValue: 0, duration: 1800, useNativeDriver: true }),
      ])
    );
    scanLine.start();

    return () => {
      pulse.stop();
      scanLine.stop();
    };
  }, [isScanning, pulseAnim, scanLineAnim]);

  // ─── Rotation hint animation ──────────────────────────────────────────────────
  useEffect(() => {
    if (scanProgress?.rotationHint === 'rotate') {
      const bounce = Animated.loop(
        Animated.sequence([
          Animated.timing(rotateHintAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
          Animated.timing(rotateHintAnim, { toValue: 0, duration: 500, useNativeDriver: true }),
        ])
      );
      bounce.start();
      return () => bounce.stop();
    }
    rotateHintAnim.setValue(0);
  }, [scanProgress?.rotationHint, rotateHintAnim]);

  // ─── Camera permission ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!hasPermission) requestPermission();
  }, [hasPermission, requestPermission]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Frame capture
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Capture a snapshot and process it with ML Kit.
   *
   * Uses `takeSnapshot()` (available in react-native-vision-camera ≥ 4.5):
   * - Captures directly from the preview buffer (~5-15ms)
   * - Does NOT trigger autofocus or shutter sound
   * - Gives a much more "live" feel vs takePhoto() (~300-600ms)
   *
   * All reads of mutable state go through refs to avoid stale-closure bugs.
   */
  const captureAndProcessFrame = useCallback(async () => {
    if (!cameraRef.current || !isScanningRef.current || isProcessingRef.current) return;

    isProcessingRef.current = true;
    try {
      // takeSnapshot: fast preview-buffer capture (no autofocus, no disk flush)
      const photo = await cameraRef.current.takeSnapshot({
        quality: 85,
        flash: enableTorchRef.current ? 'on' : 'off',
      });

      if (!isMountedRef.current) return;

      const imagePath = Platform.OS === 'ios' ? photo.path : `file://${photo.path}`;
      const result = await TextRecognition.recognize(imagePath);

      if (!isMountedRef.current) return;

      setCapturedFrames(prev => prev + 1);

      const progress = MLKitOCRService.processFrameText(result);
      setScanProgress(progress);

      const lines = MLKitOCRService.getUniqueLines();
      setDetectedText(lines.slice(-5).join('\n'));

      if (progress.isComplete) {
        await handleScanComplete();
      }

      // Clean up temp file (best-effort)
      try {
        await FileSystem.deleteAsync(imagePath, { idempotent: true });
      } catch {
        // non-critical
      }
    } catch (error) {
      logger.debug('Frame capture error (non-critical):', error);
    } finally {
      isProcessingRef.current = false;
    }
  }, []); // no deps — reads all mutable state through refs

  // ─────────────────────────────────────────────────────────────────────────────
  // Scan lifecycle
  // ─────────────────────────────────────────────────────────────────────────────

  const startScanning = useCallback(() => {
    MLKitOCRService.resetAccumulation();
    setCapturedFrames(0);
    setScanProgress(null);
    setDetectedText('');
    setIsScanning(true);

    scanIntervalRef.current = setInterval(captureAndProcessFrame, CAPTURE_INTERVAL_MS);
  }, [captureAndProcessFrame]);

  const stopScanning = useCallback(() => {
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
    setIsScanning(false);
  }, []);

  /**
   * Called when the scan is complete (auto or manual).
   * Parses accumulated text on-device and navigates to review screen.
   */
  const handleScanComplete = async () => {
    stopScanning();
    setIsProcessing(true);

    try {
      const accumulatedText = MLKitOCRService.getAccumulatedText();
      const stats = MLKitOCRService.getStats();

      logger.info('=== LIVE SCAN COMPLETE ===');
      logger.info('Unique lines: ' + stats.uniqueLines);
      logger.info('Total chars: ' + stats.totalChars);
      logger.info('Scan duration: ' + (stats.scanDuration / 1000).toFixed(1) + 's');
      logger.info('Avg confidence: ' + (stats.avgConfidence * 100).toFixed(1) + '%');

      const parsedData = await OCRService.parseMedicationLabel(accumulatedText);

      logger.info('Drug Name: ' + (parsedData.drugName ?? '(not found)'));
      logger.info('Confidence: ' + parsedData.confidence.toFixed(1) + '%');

      navigation.replace('MedicationReview', {
        imageUri: '',
        rawOcrText: accumulatedText,
        parsedData,
      });
    } catch (error: any) {
      logger.error('Processing error:', error);
      Alert.alert(
        'Processing Error',
        'Failed to process scanned text. Please try again.',
        [{ text: 'OK', onPress: () => setIsProcessing(false) }]
      );
    }
  };

  const handleManualComplete = async () => {
    const lines = scanProgress?.uniqueLines ?? 0;
    if (lines >= 3) {
      await handleScanComplete();
    } else {
      Alert.alert(
        'Not Enough Text',
        'Please continue scanning to capture more of the label.',
        [{ text: 'OK' }]
      );
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // Permission / device guards
  // ─────────────────────────────────────────────────────────────────────────────

  if (!hasPermission) {
    return (
      <View style={[styles.permissionContainer, { backgroundColor: colors.background }]}>
        <MaterialIcons name="camera-alt" size={80} color={colors.textSecondary} />
        <Text style={[styles.permissionTitle, { color: colors.text }]}>Camera Access Required</Text>
        <Text style={[styles.permissionText, { color: colors.textSecondary }]}>
          This app needs camera access to scan prescription labels
        </Text>
        <TouchableOpacity
          style={[styles.permissionButton, { backgroundColor: colors.primary }]}
          onPress={requestPermission}
        >
          <Text style={styles.permissionButtonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!device) {
    return (
      <View style={styles.container}>
        <Text style={styles.errorText}>No camera device found</Text>
      </View>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Progress calculation
  // ─────────────────────────────────────────────────────────────────────────────

  const progressPercentage = scanProgress
    ? Math.min(
        100,
        Math.round(
          (scanProgress.uniqueLines / 10) * 50 +           // lines  → 50 %
          (scanProgress.detectedFields.length / 6) * 50    // fields → 50 %
        )
      )
    : 0;

  const isRotateHintVisible =
    isScanning &&
    (scanProgress?.rotationHint === 'rotate') &&
    (scanProgress?.uniqueLines ?? 0) >= 5;

  const guidanceMessage = isScanning
    ? isRotateHintVisible
      ? 'Rotate bottle to reveal more text'
      : 'Slowly rotate the bottle to capture all text'
    : 'Position the label in the frame and tap Start';

  // ─────────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────────

  return (
    <View style={styles.container}>
      <Camera
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={true}
        photo={true}
        torch={enableTorch ? 'on' : 'off'}
      />

      {/* ── Overlay ──────────────────────────────────────────────────────────── */}
      <View style={styles.overlay}>

        {/* Top bar */}
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.iconButton} onPress={() => navigation.goBack()}>
            <MaterialIcons name="arrow-back" size={28} color="white" />
          </TouchableOpacity>
          <Text style={styles.title}>Live Label Scanner</Text>
          <TouchableOpacity style={styles.iconButton} onPress={() => setEnableTorch(p => !p)}>
            <MaterialIcons
              name={enableTorch ? 'flash-on' : 'flash-off'}
              size={28}
              color={enableTorch ? '#FFD700' : 'white'}
            />
          </TouchableOpacity>
        </View>

        {/* Scan frame */}
        <View style={styles.scanFrameContainer}>
          <View style={styles.scanFrame}>
            {/* Corner markers */}
            <View style={[styles.corner, styles.topLeft,     { borderColor: colors.primary }]} />
            <View style={[styles.corner, styles.topRight,    { borderColor: colors.primary }]} />
            <View style={[styles.corner, styles.bottomLeft,  { borderColor: colors.primary }]} />
            <View style={[styles.corner, styles.bottomRight, { borderColor: colors.primary }]} />

            {/* Scan line */}
            {isScanning && (
              <Animated.View
                style={[
                  styles.scanLine,
                  {
                    transform: [{
                      translateY: scanLineAnim.interpolate({
                        inputRange:  [0, 1],
                        outputRange: [0, 180],
                      }),
                    }],
                  },
                ]}
              />
            )}
          </View>

          {/* Guidance text / rotation hint */}
          <Animated.View
            style={[
              styles.guidancePill,
              isRotateHintVisible && styles.guidancePillWarn,
              {
                opacity: rotateHintAnim.interpolate({
                  inputRange:  [0, 1],
                  outputRange: isRotateHintVisible ? [0.8, 1] : [1, 1],
                }),
              },
            ]}
          >
            {isRotateHintVisible && (
              <MaterialIcons name="rotate-right" size={16} color="#FFD700" style={{ marginRight: 6 }} />
            )}
            <Text style={[styles.guidanceText, isRotateHintVisible && styles.guidanceTextWarn]}>
              {guidanceMessage}
            </Text>
          </Animated.View>
        </View>

        {/* Progress section */}
        {isScanning && scanProgress && (
          <View style={styles.progressContainer}>
            {/* Progress bar */}
            <View style={styles.progressBarBg}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${progressPercentage}%` as any },
                  progressPercentage >= 80 && styles.progressBarComplete,
                ]}
              />
            </View>
            <Text style={styles.progressLabel}>
              {progressPercentage}% · {scanProgress.uniqueLines} lines
              {scanProgress.newLinesThisFrame > 0 && ` (+${scanProgress.newLinesThisFrame})`}
            </Text>

            {/* Field detection badges */}
            <View style={styles.fieldsContainer}>
              {(['drugName', 'strength', 'dosage', 'frequency', 'rxNumber', 'refills'] as const).map(
                field => {
                  const found = scanProgress.detectedFields.includes(field);
                  return (
                    <View
                      key={field}
                      style={[styles.fieldBadge, found && styles.fieldBadgeActive]}
                    >
                      <MaterialIcons
                        name={found ? 'check-circle' : 'radio-button-unchecked'}
                        size={14}
                        color={found ? '#4CAF50' : '#888'}
                      />
                      <Text style={[styles.fieldBadgeText, found && styles.fieldBadgeTextActive]}>
                        {field.replace(/([A-Z])/g, ' $1').trim()}
                      </Text>
                    </View>
                  );
                }
              )}
            </View>

            {/* Live text preview */}
            {detectedText.length > 0 && (
              <View style={styles.textPreview}>
                <Text style={styles.textPreviewLabel}>Detected:</Text>
                <Text style={styles.textPreviewContent} numberOfLines={3}>
                  {detectedText}
                </Text>
              </View>
            )}
          </View>
        )}

        {/* Bottom controls */}
        <View style={styles.bottomControls}>
          {!isScanning ? (
            <TouchableOpacity
              style={[styles.startButton, { backgroundColor: colors.primary }]}
              onPress={startScanning}
            >
              <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
                <MaterialIcons name="center-focus-strong" size={32} color="white" />
              </Animated.View>
              <Text style={styles.startButtonText}>Start Scanning</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.scanningControls}>
              <TouchableOpacity style={styles.cancelButton} onPress={stopScanning}>
                <MaterialIcons name="close" size={24} color="white" />
                <Text style={styles.controlButtonText}>Cancel</Text>
              </TouchableOpacity>

              <View style={styles.scanningIndicator}>
                <ActivityIndicator size="small" color="#4CAF50" />
                <Text style={styles.scanningText}>
                  {capturedFrames} frames
                </Text>
              </View>

              <TouchableOpacity
                style={[
                  styles.completeButton,
                  (scanProgress?.uniqueLines ?? 0) < 3 && styles.completeButtonDisabled,
                ]}
                onPress={handleManualComplete}
                disabled={(scanProgress?.uniqueLines ?? 0) < 3}
              >
                <MaterialIcons name="check" size={24} color="white" />
                <Text style={styles.controlButtonText}>Done</Text>
              </TouchableOpacity>
            </View>
          )}

          <Text style={styles.tipText}>
            {isScanning
              ? 'Hold steady · Good lighting helps · Rotate slowly'
              : 'Tip: Rotate bottle slowly for complete label capture'}
          </Text>
        </View>
      </View>

      {/* Processing overlay */}
      {isProcessing && (
        <View style={styles.processingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.processingText}>Processing scanned text…</Text>
        </View>
      )}
    </View>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'black',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
  },

  // ── Top bar ──────────────────────────────────────────────────────────────────
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 50 : 20,
    paddingHorizontal: 20,
    paddingBottom: 15,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  iconButton: {
    padding: 8,
  },
  title: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },

  // ── Scan frame ───────────────────────────────────────────────────────────────
  scanFrameContainer: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  scanFrame: {
    width: 300,
    height: 200,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.3)',
    borderRadius: 12,
    overflow: 'hidden',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderWidth: 4,
  },
  topLeft: {
    top: -2, left: -2,
    borderRightWidth: 0, borderBottomWidth: 0,
    borderTopLeftRadius: 12,
  },
  topRight: {
    top: -2, right: -2,
    borderLeftWidth: 0, borderBottomWidth: 0,
    borderTopRightRadius: 12,
  },
  bottomLeft: {
    bottom: -2, left: -2,
    borderRightWidth: 0, borderTopWidth: 0,
    borderBottomLeftRadius: 12,
  },
  bottomRight: {
    bottom: -2, right: -2,
    borderLeftWidth: 0, borderTopWidth: 0,
    borderBottomRightRadius: 12,
  },
  scanLine: {
    position: 'absolute',
    left: 10, right: 10,
    height: 3,
    backgroundColor: '#4CAF50',
    borderRadius: 2,
    shadowColor: '#4CAF50',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
  },

  // ── Guidance pill ─────────────────────────────────────────────────────────────
  guidancePill: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  guidancePillWarn: {
    backgroundColor: 'rgba(60,40,0,0.75)',
    borderWidth: 1,
    borderColor: '#FFD700',
  },
  guidanceText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '500',
    textAlign: 'center',
  },
  guidanceTextWarn: {
    color: '#FFD700',
  },

  // ── Progress ──────────────────────────────────────────────────────────────────
  progressContainer: {
    marginHorizontal: 10,
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  progressBarBg: {
    height: 8,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#4CAF50',
    borderRadius: 4,
  },
  progressBarComplete: {
    backgroundColor: '#00C853',
  },
  progressLabel: {
    color: 'white',
    fontSize: 13,
    marginTop: 6,
    textAlign: 'center',
  },
  fieldsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    marginTop: 10,
    gap: 8,
  },
  fieldBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 15,
    gap: 4,
  },
  fieldBadgeActive: {
    backgroundColor: 'rgba(76,175,80,0.2)',
  },
  fieldBadgeText: {
    color: '#888',
    fontSize: 12,
    textTransform: 'capitalize',
  },
  fieldBadgeTextActive: {
    color: '#4CAF50',
  },
  textPreview: {
    marginTop: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    padding: 10,
    borderRadius: 8,
  },
  textPreviewLabel: {
    color: '#888',
    fontSize: 11,
    marginBottom: 4,
  },
  textPreviewContent: {
    color: 'white',
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },

  // ── Bottom controls ────────────────────────────────────────────────────────────
  bottomControls: {
    paddingBottom: Platform.OS === 'ios' ? 40 : 30,
    paddingHorizontal: 20,
    paddingTop: 20,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  startButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 30,
    gap: 12,
  },
  startButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
  },
  scanningControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cancelButton: {
    alignItems: 'center',
    padding: 12,
    backgroundColor: 'rgba(255,59,48,0.8)',
    borderRadius: 12,
    minWidth: 70,
  },
  completeButton: {
    alignItems: 'center',
    padding: 12,
    backgroundColor: '#4CAF50',
    borderRadius: 12,
    minWidth: 70,
  },
  completeButtonDisabled: {
    backgroundColor: 'rgba(76,175,80,0.3)',
  },
  controlButtonText: {
    color: 'white',
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
  },
  scanningIndicator: {
    alignItems: 'center',
    gap: 6,
  },
  scanningText: {
    color: '#4CAF50',
    fontSize: 13,
    fontWeight: '500',
  },
  tipText: {
    color: 'rgba(255,255,255,0.65)',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 14,
  },

  // ── Overlays ───────────────────────────────────────────────────────────────────
  processingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.85)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  processingText: {
    color: 'white',
    fontSize: 16,
    marginTop: 15,
    fontWeight: '600',
  },

  // ── Permission ────────────────────────────────────────────────────────────────
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  permissionTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    marginTop: 20,
    marginBottom: 10,
  },
  permissionText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 30,
    lineHeight: 24,
  },
  permissionButton: {
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 10,
  },
  permissionButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  errorText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
  },

  // ── Expo Go fallback ───────────────────────────────────────────────────────────
  expoGoFallback: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
  },
  expoGoTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 20,
    marginBottom: 15,
  },
  expoGoMessage: {
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 30,
  },
  expoGoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 25,
    paddingVertical: 15,
    borderRadius: 10,
    gap: 10,
  },
  expoGoButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  expoGoBackButton: {
    marginTop: 15,
    padding: 10,
  },
  expoGoBackText: {
    fontSize: 16,
  },
});

export default LiveScannerScreen;
