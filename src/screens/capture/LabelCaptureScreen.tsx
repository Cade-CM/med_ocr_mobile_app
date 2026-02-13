import React, {useState, useRef} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from 'react-native';
import {CameraView, CameraType, useCameraPermissions} from 'expo-camera';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {RootStackParamList} from '@types';
import {MaterialIcons} from '@expo/vector-icons';
import * as MediaLibrary from 'expo-media-library';
import * as ImagePicker from 'expo-image-picker';
import {getOCRConfig} from '@config/ocr';
import {OCRService} from '@services/OCRService';
import {MLKitOCRService} from '@services/MLKitOCRService';
import {useTheme} from '../../context/ThemeContext';
import { logger } from '@utils/logger';

type Props = NativeStackScreenProps<RootStackParamList, 'LabelCapture'>;

const LabelCaptureScreen: React.FC<Props> = ({navigation}) => {
  const {colors} = useTheme();
  const [facing, setFacing] = useState<CameraType>('back');
  const [permission, requestPermission] = useCameraPermissions();
  const [mediaPermission, requestMediaPermission] = MediaLibrary.usePermissions();
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStatus, setProcessingStatus] = useState<string>('');
  const [zoom, setZoom] = useState(0.3); // 3x zoom default
  const [enableTorch, setEnableTorch] = useState(false);
  const cameraRef = useRef<CameraView>(null);

  // Request permissions
  if (!permission || !mediaPermission) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading camera...</Text>
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.permissionContainer, { backgroundColor: colors.background }]}>
        <MaterialIcons name="camera-alt" size={80} color={colors.textSecondary} />
        <Text style={[styles.permissionTitle, { color: colors.text }]}>Camera Access Required</Text>
        <Text style={[styles.permissionText, { color: colors.textSecondary }]}>
          This app needs camera access to scan prescription labels
        </Text>
        <TouchableOpacity style={[styles.permissionButton, { backgroundColor: colors.primary }]} onPress={requestPermission}>
          <Text style={styles.permissionButtonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const toggleCameraFacing = () => {
    setFacing(current => (current === 'back' ? 'front' : 'back'));
    // Turn off torch when switching cameras (front camera doesn't have torch)
    if (facing === 'back') {
      setEnableTorch(false);
    }
  };

  const toggleTorch = () => {
    // Only allow torch on back camera
    if (facing === 'back') {
      setEnableTorch(current => !current);
    }
  };

  const pickImage = async () => {
    try {
      // Request permission
      const {status} = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          'Permission Required',
          'Please grant photo library access to upload images',
        );
        return;
      }

      // Pick image
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: 'images',
        allowsEditing: false,
        quality: 1,
      });

      if (result.canceled) {
        return;
      }

      const photo = result.assets[0];
      setIsProcessing(true);

      // Perform OCR on the selected image
      await processImage(photo.uri);
    } catch (error: any) {
      logger.error('Error picking image:', error);
      Alert.alert('Error', 'Failed to load image. Please try again.');
      setIsProcessing(false);
    }
  };

  /**
   * Process image using pure on-device OCR + local parsing
   * NO API calls - everything happens on-device for privacy
   */
  const processImage = async (imageUri: string) => {
    const config = getOCRConfig();
    
    try {
      // ========================================================================
      // ON-DEVICE OCR (ML Kit) - Privacy-first processing
      // ========================================================================
      setProcessingStatus('Scanning label...');
      logger.info('=== ON-DEVICE OCR (ML Kit) ===');

      const { text: ocrText, quality } = await MLKitOCRService.recognizeAndAssess(imageUri);

      logger.info('OCR Text Length:', ocrText.length, 'characters');
      logger.info('Quality:', {
        confidence: Math.round(quality.confidence * 100) + '%',
        isAcceptable: quality.isAcceptable,
        detectedFields: quality.detectedFields,
      });
      
      // Log line-by-line for debugging
      if (config.enableDebugLogging) {
        const lines = ocrText.split('\n').map(line => line.trim()).filter(line => line.length > 0);
        logger.debug('\n=== OCR TEXT LINES ===');
        lines.forEach((line, i) => logger.debug(`Line ${i}: "${line}"`));
        logger.debug('======================\n');
      }
      
      // ========================================================================
      // LOCAL PARSING (regex, heuristics, dictionaries)
      // ========================================================================
      setProcessingStatus('Parsing medication data...');
      logger.info('Parsing on-device...');

      const parsedData = await OCRService.parseMedicationLabel(ocrText);

      logger.info('=== PARSED MEDICATION DATA ===');
      logger.info('Patient Name:', parsedData.patientName || '(not found)');
      logger.info('Drug Name:', parsedData.drugName || '(not found)');
      logger.info('Strength:', parsedData.strength || '(not found)');
      logger.info('Dosage:', parsedData.dosage || '(not found)');
      logger.info('Frequency:', parsedData.frequency || '(not found)');
      logger.info('Confidence:', parsedData.confidence.toFixed(1) + '%');
      logger.info('==============================\n');

      // ========================================================================
      // HANDLE LOW CONFIDENCE - Prompt user to rescan or enter manually
      // ========================================================================
      if (parsedData.confidence < 30) {
        setIsProcessing(false);
        setProcessingStatus('');
        Alert.alert(
          'Low Confidence Scan',
          `The scan quality is low (${parsedData.confidence.toFixed(1)}% confidence). ${quality.userRecommendation}`,
          [
            {text: 'Try Again', style: 'default'},
            {
              text: 'Enter Manually',
              style: 'cancel',
              onPress: () => {
                navigation.navigate('MedicationReview', {
                  imageUri,
                  rawOcrText: ocrText,
                  parsedData: parsedData,
                });
              },
            },
          ],
        );
        return;
      }

      setIsProcessing(false);
      setProcessingStatus('');

      // Navigate to review screen with parsed data
      navigation.navigate('MedicationReview', {
        imageUri,
        rawOcrText: ocrText,
        parsedData: parsedData,
      });
    } catch (error: any) {
      logger.error('OCR Error:', error);
      setProcessingStatus('');
      setIsProcessing(false);
      
      Alert.alert(
        'Scan Failed',
        error.message || 'Failed to process the image. Please try again.',
      );
    }
  };

  const takePicture = async () => {
    if (!cameraRef.current) {
      Alert.alert('Error', 'Camera not ready');
      return;
    }

    try {
      setIsProcessing(true);

      // Take the photo at full resolution
      const photo = await cameraRef.current.takePictureAsync({});

      if (!photo) {
        throw new Error('Failed to capture photo');
      }

      // Request media library permission if not already granted
      if (!mediaPermission?.granted) {
        const {status} = await requestMediaPermission();
        if (status !== 'granted') {
          Alert.alert(
            'Permission Required',
            'Media library permission is needed to save photos',
          );
          setIsProcessing(false);
          return;
        }
      }

      // Save to media library
      await MediaLibrary.createAssetAsync(photo.uri);

      // Process the captured image
      await processImage(photo.uri);
    } catch (error: any) {
      setIsProcessing(false);
      logger.error('Error capturing photo:', error);
      
      if (error.name === 'AbortError') {
        Alert.alert(
          'Timeout',
          'Image processing took too long. The server may be waking up from sleep. Please try again in 30 seconds.'
        );
      } else {
        Alert.alert(
          'Error', 
          'Failed to process image. Please try again.\n\n' + 
          (error.message || 'Unknown error')
        );
      }
    }
  };

  return (
    <View style={styles.container}>
      <CameraView
        style={styles.camera}
        facing={facing}
        ref={cameraRef}
        zoom={zoom}
        enableTorch={enableTorch}
      />
      
      {/* Camera overlay - positioned absolutely */}
      <View style={styles.overlay}>
        {/* Top instructions */}
        <View style={styles.topOverlay} />

        {/* Center frame guide */}
        <View style={styles.centerContainer}>
          <View style={styles.frameGuide}>
            <View style={[styles.corner, styles.topLeft, { borderColor: colors.primary }]} />
            <View style={[styles.corner, styles.topRight, { borderColor: colors.primary }]} />
            <View style={[styles.corner, styles.bottomLeft, { borderColor: colors.primary }]} />
            <View style={[styles.corner, styles.bottomRight, { borderColor: colors.primary }]} />
          </View>
        </View>

        {/* Bottom controls */}
        <View style={styles.bottomOverlay}>
          {/* Zoom slider */}
          <View style={styles.zoomContainer}>
            <Text style={styles.zoomLabel}>Zoom: {Math.round(zoom * 10)}x</Text>
            <View style={styles.sliderContainer}>
              <TouchableOpacity
                style={styles.zoomButton}
                onPress={() => setZoom(Math.max(0, zoom - 0.1))}
              >
                <MaterialIcons name="remove" size={20} color="white" />
              </TouchableOpacity>
              <View style={styles.sliderTrack}>
                <View style={[styles.sliderFill, { width: `${zoom * 100}%`, backgroundColor: colors.primary }]} />
              </View>
              <TouchableOpacity
                style={styles.zoomButton}
                onPress={() => setZoom(Math.min(1, zoom + 0.1))}
              >
                <MaterialIcons name="add" size={20} color="white" />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.controlsContainer}>
            {/* Upload image button */}
            <TouchableOpacity 
              style={styles.controlButton}
              onPress={pickImage}
              disabled={isProcessing}
            >
              <MaterialIcons 
                name="photo-library" 
                size={28} 
                color={isProcessing ? '#666' : 'white'} 
              />
            </TouchableOpacity>

            {/* Flash/Torch button */}
            <TouchableOpacity 
              style={styles.controlButton}
              onPress={toggleTorch}
              disabled={facing !== 'back'}
            >
              <MaterialIcons 
                name={enableTorch ? "flash-on" : "flash-off"} 
                size={28} 
                color={facing === 'back' ? 'white' : '#666'} 
              />
            </TouchableOpacity>

            {/* Capture button */}
            <TouchableOpacity
              style={styles.captureButton}
              onPress={takePicture}
              disabled={isProcessing}
            >
              {isProcessing ? (
                <ActivityIndicator size="large" color={colors.primary} />
              ) : (
                <View style={[styles.captureButtonInner, { borderColor: colors.primary }]} />
              )}
            </TouchableOpacity>

            {/* Flip camera button */}
            <TouchableOpacity
              style={styles.controlButton}
              onPress={toggleCameraFacing}
            >
              <MaterialIcons name="flip-camera-ios" size={28} color="white" />
            </TouchableOpacity>

            {/* Live Scanner button */}
            <TouchableOpacity
              style={styles.controlButton}
              onPress={() => navigation.navigate('LiveScanner')}
              disabled={isProcessing}
            >
              <MaterialIcons 
                name="document-scanner" 
                size={28} 
                color={isProcessing ? '#666' : '#4CAF50'} 
              />
            </TouchableOpacity>
          </View>

          {/* Live scanner promo banner */}
          <TouchableOpacity 
            style={styles.liveScannerBanner}
            onPress={() => navigation.navigate('LiveScanner')}
          >
            <MaterialIcons name="auto-awesome" size={18} color="#4CAF50" />
            <Text style={styles.liveScannerBannerText}>
              Try Live Scanner for curved bottles
            </Text>
            <MaterialIcons name="chevron-right" size={20} color="#4CAF50" />
          </TouchableOpacity>

          <Text style={styles.tipText}>
            Stay far away for clear focus • Zoom in on label • Good lighting
          </Text>
        </View>
      </View>

      {/* Processing overlay */}
      {isProcessing && (
        <View style={styles.processingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.processingText}>
            {processingStatus || 'Processing image...'}
          </Text>
          <Text style={styles.processingSubtext}>
            Processing on-device for privacy
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'black',
  },
  camera: {
    flex: 1,
  },
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#F5F5F5',
  },
  permissionTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#333',
    marginTop: 20,
    marginBottom: 10,
  },
  permissionText: {
    fontSize: 16,
    color: '#666',
    textAlign: 'center',
    marginBottom: 30,
    lineHeight: 24,
  },
  permissionButton: {
    backgroundColor: '#007AFF',
    paddingHorizontal: 30,
    paddingVertical: 15,
    borderRadius: 10,
  },
  permissionButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#666',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
  },
  topOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  instructionText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  centerContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 20,
  },
  frameGuide: {
    width: 300,
    height: 200,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: '#007AFF',
    borderWidth: 3,
  },
  topLeft: {
    top: 0,
    left: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  topRight: {
    top: 0,
    right: 0,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderRightWidth: 0,
    borderTopWidth: 0,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderLeftWidth: 0,
    borderTopWidth: 0,
  },
  bottomOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
    paddingBottom: 40,
  },
  zoomContainer: {
    paddingHorizontal: 30,
    marginBottom: 15,
  },
  zoomLabel: {
    color: 'white',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  sliderContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  zoomButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  sliderTrack: {
    flex: 1,
    height: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    backgroundColor: '#007AFF',
  },
  controlsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  controlButton: {
    width: 50,
    height: 50,
    justifyContent: 'center',
    alignItems: 'center',
  },
  captureButton: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: 'white',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 5,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  captureButtonInner: {
    width: 55,
    height: 55,
    borderRadius: 27.5,
    backgroundColor: 'white',
    borderWidth: 2,
    borderColor: '#007AFF',
  },
  tipText: {
    color: 'white',
    fontSize: 12,
    textAlign: 'center',
    paddingHorizontal: 30,
    opacity: 0.8,
  },
  liveScannerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(76, 175, 80, 0.15)',
    paddingVertical: 10,
    paddingHorizontal: 20,
    marginHorizontal: 30,
    marginBottom: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(76, 175, 80, 0.3)',
    gap: 8,
  },
  liveScannerBannerText: {
    color: '#4CAF50',
    fontSize: 14,
    fontWeight: '600',
  },
  processingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  processingText: {
    color: 'white',
    fontSize: 16,
    marginTop: 15,
    fontWeight: '600',
  },
  processingSubtext: {
    color: 'rgba(255, 255, 255, 0.7)',
    fontSize: 12,
    marginTop: 8,
  },
});

export default LabelCaptureScreen;
