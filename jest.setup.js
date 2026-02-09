/**
 * Jest Setup File
 * 
 * This file runs before each test suite.
 */

// Set global __DEV__ flag for React Native
global.__DEV__ = true;

// Mock console methods for cleaner test output if needed
// Uncomment if tests are too noisy:
// global.console = {
//   ...console,
//   log: jest.fn(),
//   warn: jest.fn(),
//   error: jest.fn(),
// };

// Mock Intl.DateTimeFormat for consistent timezone testing
// Note: Tests that need specific timezones should mock this per-test
const originalDateTimeFormat = Intl.DateTimeFormat;
jest.spyOn(Intl, 'DateTimeFormat').mockImplementation((locale, options) => {
  // Return a mock that returns America/Chicago timezone by default for consistency
  const formatter = new originalDateTimeFormat(locale, options);
  const originalResolvedOptions = formatter.resolvedOptions.bind(formatter);
  formatter.resolvedOptions = () => ({
    ...originalResolvedOptions(),
    timeZone: process.env.TZ || 'America/Chicago',
  });
  return formatter;
});
