/**
 * Safe Logger - HIPAA-compliant logging utility
 *
 * Replaces direct console.* calls with PHI-aware logging.
 * - Development: Full logging with PHI redaction
 * - Production: Error-only logging, all PHI stripped
 *
 * Usage:
 *   import { logger } from '@utils/logger';
 *   logger.debug('User logged in', { userId });        // Dev only
 *   logger.info('Medication created', { medId });      // Info level
 *   logger.warn('Cache expired', { age });             // Warnings
 *   logger.error('API failed', error);                 // Always logged
 */

import { safeLog } from './phiRedaction';

/**
 * Log levels (ordered by severity)
 */
export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

/**
 * Current log level based on environment
 * - DEV: DEBUG (log everything)
 * - PROD: ERROR (errors only)
 */
const CURRENT_LOG_LEVEL: LogLevel = __DEV__ ? LogLevel.DEBUG : LogLevel.ERROR;

/**
 * Logger class with PHI redaction and environment awareness
 */
class Logger {
  /**
   * Debug-level logging (development only)
   * Use for detailed debugging information
   */
  debug(message: string, data?: any): void {
    if (CURRENT_LOG_LEVEL <= LogLevel.DEBUG) {
      safeLog(`[DEBUG] ${message}`, data);
    }
  }

  /**
   * Info-level logging (development only)
   * Use for general informational messages
   */
  info(message: string, data?: any): void {
    if (CURRENT_LOG_LEVEL <= LogLevel.INFO) {
      safeLog(`[INFO] ${message}`, data);
    }
  }

  /**
   * Warning-level logging (development + production)
   * Use for recoverable errors or unexpected situations
   */
  warn(message: string, data?: any): void {
    if (CURRENT_LOG_LEVEL <= LogLevel.WARN) {
      if (data) {
        console.warn(`[WARN] ${message}`, data);
      } else {
        console.warn(`[WARN] ${message}`);
      }
    }
  }

  /**
   * Error-level logging (always logged)
   * Use for critical errors and exceptions
   */
  error(message: string, error?: Error | any): void {
    if (error instanceof Error) {
      console.error(`[ERROR] ${message}`, {
        name: error.name,
        message: error.message,
        stack: __DEV__ ? error.stack : undefined, // Stack traces in dev only
      });
    } else if (error) {
      console.error(`[ERROR] ${message}`, error);
    } else {
      console.error(`[ERROR] ${message}`);
    }
  }

  /**
   * Time a function execution (development only)
   * Returns duration in milliseconds
   */
  time(label: string): () => void {
    if (!__DEV__) return () => {}; // No-op in production

    const start = Date.now();
    this.debug(`⏱️ ${label} started`);

    return () => {
      const duration = Date.now() - start;
      this.debug(`⏱️ ${label} completed`, { durationMs: duration });
    };
  }

  /**
   * Log performance metrics (development only)
   */
  perf(label: string, durationMs: number): void {
    if (__DEV__) {
      const formatted = durationMs < 1000
        ? `${Math.round(durationMs)}ms`
        : `${(durationMs / 1000).toFixed(2)}s`;
      this.debug(`⚡ ${label}: ${formatted}`);
    }
  }
}

/**
 * Singleton logger instance
 * Import and use throughout the app
 */
export const logger = new Logger();

/**
 * Legacy console.log replacement
 * @deprecated Use logger.debug() instead
 */
export const log = (message: string, data?: any) => {
  logger.debug(message, data);
};
