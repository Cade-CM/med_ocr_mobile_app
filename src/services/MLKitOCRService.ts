/**
 * ML Kit OCR Service - On-device text recognition using Google ML Kit
 *
 * Handles real-time text recognition for medication label scanning.
 * Accumulates text from multiple camera frames to capture the full label
 * of curved pill bottles as the user rotates the bottle.
 *
 * Key features:
 * - Fuzzy line deduplication: handles OCR character substitutions
 *   (e.g., "AMOXICILLIN" and "AM0X1CILLIN" are treated as the same line)
 * - Hyphen-split word joining: fixes curvature-induced line breaks
 *   (e.g., "AMOX-" + "ICILLIN" is joined to "AMOXICILLIN")
 * - Rotation hints: tells the UI when user should rotate the bottle more
 * - Privacy-first: all OCR happens on-device, no images leave the phone
 */

import TextRecognition, { TextRecognitionResult } from '@react-native-ml-kit/text-recognition';
import {
  OCRQualityAssessment,
  assessOCRQuality,
  logOCRMetrics,
} from '@config/ocr';
import { logger } from '@utils/logger';

export interface ScanProgress {
  totalTextLength: number;
  uniqueLines: number;
  confidenceScore: number;
  isComplete: boolean;
  detectedFields: string[];
  /** Lines added from the most recent frame — used for rotation guidance */
  newLinesThisFrame: number;
  /** 'rotate' = user should turn bottle; 'good' = new content arriving */
  rotationHint: 'rotate' | 'good';
}

export interface AccumulatedText {
  allText: string;
  uniqueLines: Set<string>;
  blockConfidences: number[];
  lastUpdateTime: number;
}

const SCAN_REQUIREMENTS = {
  MIN_UNIQUE_LINES: 5,
  MIN_TEXT_LENGTH: 100,
  MIN_CONFIDENCE: 0.6,
  STABILITY_DURATION_MS: 1500,
  MAX_SCAN_TIME_MS: 30000,
  /** Number of recent frames to average for the rotation hint */
  ROTATION_WINDOW_FRAMES: 4,
  /** Avg new lines per frame below this → suggest rotating */
  ROTATION_STALE_THRESHOLD: 0.3,
};

const MEDICATION_PATTERNS = {
  PATIENT_NAME: /^[A-Z][A-Za-z]+,?\s+[A-Z][A-Za-z]+/,
  DRUG_NAME: /[A-Za-z]+(?:mycin|cillin|pril|olol|statin|prazole|azole|ine|ide|ate|one)\b/i,
  STRENGTH: /\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|%|units?|iu)/i,
  DOSAGE: /take\s+\d+\s*(?:tablet|capsule|pill|drop|ml|teaspoon)/i,
  FREQUENCY: /(?:once|twice|three times|four times|every|daily|weekly|as needed)/i,
  RX_NUMBER: /(?:rx|rx#|rxn|prescription)\s*[:#]?\s*\d+/i,
  QUANTITY: /(?:qty|quantity|#)\s*[:#]?\s*\d+/i,
  REFILLS: /(?:refill|rf|ref)\s*[:#]?\s*\d+/i,
  DATE: /\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/,
  PHONE: /\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/,
};

class MLKitOCRServiceClass {
  private accumulatedText: AccumulatedText = {
    allText: '',
    uniqueLines: new Set(),
    blockConfidences: [],
    lastUpdateTime: Date.now(),
  };

  private scanStartTime = 0;
  private lastTextSnapshot = '';
  private stableTextTime = 0;
  /** Sliding window of new-line counts per frame, for rotation hints */
  private recentFrameNewLines: number[] = [];

  resetAccumulation(): void {
    this.accumulatedText = {
      allText: '',
      uniqueLines: new Set(),
      blockConfidences: [],
      lastUpdateTime: Date.now(),
    };
    this.scanStartTime = Date.now();
    this.lastTextSnapshot = '';
    this.stableTextTime = 0;
    this.recentFrameNewLines = [];
  }

  async recognizeFromImage(imageUri: string): Promise<TextRecognitionResult> {
    try {
      return await TextRecognition.recognize(imageUri);
    } catch (error) {
      logger.error('ML Kit recognition error', error);
      throw error;
    }
  }

  /**
   * Process text from a camera frame and accumulate unique lines.
   * Returns the current scan progress including a rotation hint.
   */
  processFrameText(result: TextRecognitionResult): ScanProgress {
    const now = Date.now();

    // 1. Extract and normalize lines from this frame
    const rawLines = this.extractRawLines(result);

    // 2. Join words broken by hyphenation (curvature artifact)
    const processedLines = this.joinHyphenatedLines(rawLines);

    // 3. Add lines that are not fuzzy-duplicates of already-accumulated text
    let newLinesThisFrame = 0;
    for (const line of processedLines) {
      if (!this.isFuzzyDuplicate(line)) {
        this.accumulatedText.uniqueLines.add(line);
        newLinesThisFrame++;
      }
    }

    // 4. Estimate frame confidence and track it
    const confidence = this.estimateConfidence(result);
    this.accumulatedText.blockConfidences.push(confidence);

    // 5. Rebuild accumulated text in insertion order
    this.accumulatedText.allText = Array.from(this.accumulatedText.uniqueLines).join('\n');
    this.accumulatedText.lastUpdateTime = now;

    // 6. Text stability tracking (used for auto-complete)
    const currentSnapshot = this.accumulatedText.allText;
    if (currentSnapshot === this.lastTextSnapshot) {
      if (this.stableTextTime === 0) this.stableTextTime = now;
    } else {
      this.lastTextSnapshot = currentSnapshot;
      this.stableTextTime = now;
    }

    // 7. Update rotation hint sliding window
    this.recentFrameNewLines.push(newLinesThisFrame);
    if (this.recentFrameNewLines.length > SCAN_REQUIREMENTS.ROTATION_WINDOW_FRAMES) {
      this.recentFrameNewLines.shift();
    }

    const detectedFields = this.detectFields(this.accumulatedText.allText);
    return this.buildProgress(detectedFields, now, newLinesThisFrame);
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  /**
   * Extract lines from ML Kit result with basic whitespace normalization
   * and removal of common OCR artifacts (seam lines, bullet points, etc.)
   */
  private extractRawLines(result: TextRecognitionResult): string[] {
    const lines: string[] = [];
    for (const block of result.blocks) {
      for (const line of block.lines) {
        const cleaned = this.normalizeOCRLine(line.text);
        if (cleaned.length >= 3) {
          lines.push(cleaned);
        }
      }
    }
    return lines;
  }

  /**
   * Normalize a single OCR line:
   * - Trim and collapse whitespace
   * - Remove high-noise artifact characters (pipe, long underscores from seams)
   * - Normalize quotes
   */
  private normalizeOCRLine(text: string): string {
    return text
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/\|{2,}|_{3,}/g, '')  // bottle-seam artifacts
      .replace(/^[-•·]\s*/, '')       // leading bullet/dash
      .replace(/[""]/g, '"')
      .replace(/['']/g, "'");
  }

  /**
   * Join words that curvature split across lines via hyphens.
   * "AMOX-" + "ICILLIN" → "AMOXICILLIN"
   */
  private joinHyphenatedLines(lines: string[]): string[] {
    const result: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.endsWith('-') && i < lines.length - 1) {
        const next = lines[i + 1];
        // Only join when the continuation starts with a letter (not a new sentence)
        if (/^[A-Za-z]/.test(next) && next.length > 2) {
          result.push(line.slice(0, -1) + next);
          i++; // consume the continuation
          continue;
        }
      }
      result.push(line);
    }
    return result;
  }

  /**
   * Returns true if `newLine` is a near-duplicate of any already-accumulated line.
   *
   * The comparison normalizes common OCR character substitutions:
   *   0 ↔ O,  1 ↔ l,  5 ↔ S,  8 ↔ B
   * so that "AM0X1CILLIN" and "AMOXICILLIN" are treated as the same line.
   */
  private isFuzzyDuplicate(newLine: string, threshold = 0.88): boolean {
    const norm = this.normalizeForCompare(newLine);
    if (norm.length < 4) return false;

    for (const existing of this.accumulatedText.uniqueLines) {
      const existingNorm = this.normalizeForCompare(existing);
      // Quick length-ratio rejection before computing edit distance
      const shorter = Math.min(norm.length, existingNorm.length);
      const longer  = Math.max(norm.length, existingNorm.length);
      if (shorter / longer < threshold - 0.1) continue;

      const sim = this.stringSimilarity(norm, existingNorm);
      if (sim >= threshold) return true;
    }
    return false;
  }

  /**
   * Normalize text for fuzzy comparison (strip punctuation + map look-alike chars)
   */
  private normalizeForCompare(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .replace(/0/g, 'o')
      .replace(/1/g, 'l')
      .replace(/5/g, 's')
      .replace(/8/g, 'b');
  }

  /** Levenshtein-based string similarity in [0, 1] */
  private stringSimilarity(a: string, b: string): number {
    if (a === b) return 1.0;
    if (a.length === 0 || b.length === 0) return 0.0;

    const longer  = a.length >= b.length ? a : b;
    const shorter = a.length >= b.length ? b : a;
    const dist = this.levenshtein(longer, shorter);
    return (longer.length - dist) / longer.length;
  }

  /** Space-optimized Levenshtein distance (single-row DP) */
  private levenshtein(s: string, t: string): number {
    const n = t.length;
    const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= s.length; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= n; j++) {
        const temp = dp[j];
        dp[j] = s[i - 1] === t[j - 1]
          ? prev
          : 1 + Math.min(prev, dp[j], dp[j - 1]);
        prev = temp;
      }
    }
    return dp[n];
  }

  /**
   * Heuristic confidence estimate based on recognised word count
   * and presence of known medication patterns.
   */
  private estimateConfidence(result: TextRecognitionResult): number {
    if (result.blocks.length === 0) return 0;
    let score = 0;
    let checks = 0;
    for (const block of result.blocks) {
      const wordCount = block.text.split(/\s+/).filter(w => w.length > 2).length;
      if (wordCount > 0) {
        score += Math.min(wordCount / 5, 1);
        checks++;
      }
      for (const pattern of Object.values(MEDICATION_PATTERNS)) {
        if (pattern.test(block.text)) {
          score += 0.5;
          checks++;
        }
      }
    }
    return checks > 0 ? score / checks : 0;
  }

  private detectFields(text: string): string[] {
    const detected: string[] = [];
    if (MEDICATION_PATTERNS.PATIENT_NAME.test(text)) detected.push('patientName');
    if (MEDICATION_PATTERNS.DRUG_NAME.test(text))    detected.push('drugName');
    if (MEDICATION_PATTERNS.STRENGTH.test(text))     detected.push('strength');
    if (MEDICATION_PATTERNS.DOSAGE.test(text))       detected.push('dosage');
    if (MEDICATION_PATTERNS.FREQUENCY.test(text))    detected.push('frequency');
    if (MEDICATION_PATTERNS.RX_NUMBER.test(text))    detected.push('rxNumber');
    if (MEDICATION_PATTERNS.QUANTITY.test(text))     detected.push('quantity');
    if (MEDICATION_PATTERNS.REFILLS.test(text))      detected.push('refills');
    if (MEDICATION_PATTERNS.DATE.test(text))         detected.push('date');
    if (MEDICATION_PATTERNS.PHONE.test(text))        detected.push('phone');
    return detected;
  }

  private buildProgress(
    detectedFields: string[],
    now: number,
    newLinesThisFrame: number,
  ): ScanProgress {
    const uniqueLines  = this.accumulatedText.uniqueLines.size;
    const textLength   = this.accumulatedText.allText.length;
    const confidences  = this.accumulatedText.blockConfidences;
    const avgConfidence = confidences.length > 0
      ? confidences.reduce((a, b) => a + b, 0) / confidences.length
      : 0;

    const timeSinceLastChange = now - this.stableTextTime;
    const isStable = this.stableTextTime > 0 &&
      timeSinceLastChange >= SCAN_REQUIREMENTS.STABILITY_DURATION_MS;

    const totalScanTime = now - this.scanStartTime;
    const hasTimedOut   = totalScanTime >= SCAN_REQUIREMENTS.MAX_SCAN_TIME_MS;

    const hasMinimumData = uniqueLines >= SCAN_REQUIREMENTS.MIN_UNIQUE_LINES &&
      textLength >= SCAN_REQUIREMENTS.MIN_TEXT_LENGTH;

    const isComplete =
      (hasMinimumData && isStable && avgConfidence >= SCAN_REQUIREMENTS.MIN_CONFIDENCE) ||
      (hasMinimumData && hasTimedOut);

    // Rotation hint: suggest rotating if recent frames aren't adding new lines
    // (only start hinting after we have at least some captured text)
    let rotationHint: 'rotate' | 'good' = 'good';
    if (uniqueLines > 5 && this.recentFrameNewLines.length >= 3) {
      const recentAvg =
        this.recentFrameNewLines.reduce((a, b) => a + b, 0) /
        this.recentFrameNewLines.length;
      if (recentAvg < SCAN_REQUIREMENTS.ROTATION_STALE_THRESHOLD) {
        rotationHint = 'rotate';
      }
    }

    return {
      totalTextLength: textLength,
      uniqueLines,
      confidenceScore: avgConfidence,
      isComplete,
      detectedFields,
      newLinesThisFrame,
      rotationHint,
    };
  }

  // ---------------------------------------------------------------------------
  // Public accessors
  // ---------------------------------------------------------------------------

  getAccumulatedText(): string {
    return this.accumulatedText.allText;
  }

  getUniqueLines(): string[] {
    return Array.from(this.accumulatedText.uniqueLines);
  }

  forceComplete(): string {
    return this.accumulatedText.allText;
  }

  getStats(): {
    uniqueLines: number;
    totalChars: number;
    scanDuration: number;
    avgConfidence: number;
  } {
    const confidences = this.accumulatedText.blockConfidences;
    return {
      uniqueLines:   this.accumulatedText.uniqueLines.size,
      totalChars:    this.accumulatedText.allText.length,
      scanDuration:  Date.now() - this.scanStartTime,
      avgConfidence: confidences.length > 0
        ? confidences.reduce((a, b) => a + b, 0) / confidences.length
        : 0,
    };
  }

  assessQuality(): OCRQualityAssessment {
    const text   = this.getAccumulatedText();
    const stats  = this.getStats();
    const fields = this.detectFields(text);
    const assessment = assessOCRQuality(text, stats.avgConfidence, fields, stats.uniqueLines);
    logOCRMetrics(assessment);
    return assessment;
  }

  async recognizeAndAssess(imageUri: string): Promise<{
    result: TextRecognitionResult;
    text: string;
    quality: OCRQualityAssessment;
  }> {
    this.resetAccumulation();
    const result = await this.recognizeFromImage(imageUri);
    this.processFrameText(result);
    const quality = this.assessQuality();
    return { result, text: this.getAccumulatedText(), quality };
  }
}

export const MLKitOCRService = new MLKitOCRServiceClass();
export { MLKitOCRServiceClass };
export type { OCRQualityAssessment } from '@config/ocr';
