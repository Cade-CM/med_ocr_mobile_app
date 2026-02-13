# Console.log → Logger Migration Guide

## Overview
Replace 584 console.* statements across 51 files with the new PHI-safe logger.

## Quick Reference

### Before → After

```typescript
// Debug logging (dev only)
console.log('User logged in', userId);
→ logger.debug('User logged in', { userId });

// Info logging
console.log('✅ Fetched 10 medications');
→ logger.info('✅ Fetched 10 medications');

// Warnings
console.warn('Cache expired', error);
→ logger.warn('Cache expired', error);

// Errors
console.error('❌ API failed:', error);
→ logger.error('API failed', error);

// Performance timing
const start = Date.now();
// ... code ...
console.log(`Took ${Date.now() - start}ms`);
→
const endTimer = logger.time('Operation label');
// ... code ...
endTimer();
```

## Import Statement

Add to top of each file:
```typescript
import { logger } from '@utils/logger';
```

## Migration by File Priority

### HIGH PRIORITY (Contains PHI - Fix First)
Files with patient names, medications, emails:

1. `src/services/OCRService.ts` (71 calls)
2. `src/services/BackendService.ts` (50 calls)
3. `src/screens/medications/MedicationReviewScreen.tsx` (19 calls)
4. `src/screens/medications/MedicationConfirmationScreen.tsx` (32 calls)
5. `src/services/MedicationDatabase.ts` (36 calls)

### MEDIUM PRIORITY (System logs)
6. `src/services/NotificationService.ts` (29 calls)
7. `src/services/notifications/idempotentScheduler.ts` (39 calls)
8. `src/screens/capture/LiveScannerScreen.tsx` (17 calls)
9. `src/screens/capture/LabelCaptureScreen.tsx` (18 calls)

### LOW PRIORITY (Simple debug logs)
10-51. Remaining files with <10 calls each

## Automated Find & Replace Patterns

### Pattern 1: Simple console.log
```regex
Find: console\.log\(
Replace: logger.debug(
```

### Pattern 2: console.warn
```regex
Find: console\.warn\(
Replace: logger.warn(
```

### Pattern 3: console.error (with message)
```regex
Find: console\.error\('(.+?):',
Replace: logger.error('$1',
```

### Pattern 4: Debug comments
```regex
Find: console\.log\('DEBUG: (.+?)',
Replace: logger.debug('$1',
```

## Manual Review Required

### Category 1: Performance Logs
**Before:**
```typescript
const start = Date.now();
const data = await fetchData();
console.log(`Fetch took ${Date.now() - start}ms`);
```

**After:**
```typescript
const endTimer = logger.time('fetchData');
const data = await fetchData();
endTimer();
```

### Category 2: Complex Objects
**Before:**
```typescript
console.log('Medication:', med.drugName, med.strength);
```

**After:**
```typescript
logger.debug('Medication details', {
  drugName: med.drugName,
  strength: med.strength,
});
```

### Category 3: Conditional Logs
**Before:**
```typescript
if (__DEV__) {
  console.log('Debug info');
}
```

**After:**
```typescript
logger.debug('Debug info'); // Automatically dev-only
```

## File-by-File Checklist

### Step 1: Add Import
```typescript
import { logger } from '@utils/logger';
```

### Step 2: Replace by Type
- `console.log('DEBUG:` → `logger.debug(`
- `console.log('✅` → `logger.info(`
- `console.log('📦` → `logger.info(`
- `console.log('🔄` → `logger.debug(`
- `console.warn(` → `logger.warn(`
- `console.error('❌` → `logger.error(`

### Step 3: Remove __DEV__ Guards
```typescript
// Before
if (__DEV__) console.log('Debug');

// After
logger.debug('Debug'); // __DEV__ check built-in
```

### Step 4: Test
- Verify app runs in dev mode
- Check logs appear in console
- Verify production build suppresses debug/info

## Testing Checklist

- [ ] App starts without errors
- [ ] Debug logs visible in dev console
- [ ] Error logs always visible
- [ ] Production build: only errors logged
- [ ] PHI redacted in all logs
- [ ] Performance metrics working

## Verification Script

Run after migration:
```bash
# Should return 0 matches
grep -r "console\.log" src/ --include="*.ts" --include="*.tsx" | grep -v "// console.log"

# Should return 0 matches
grep -r "console\.warn" src/ --include="*.ts" --include="*.tsx"

# Should return 0 matches (except in logger.ts itself)
grep -r "console\.error" src/ --include="*.ts" --include="*.tsx" | grep -v "logger.ts"
```

## Rollout Plan

### Phase 1: Critical Files (2-3 hours)
Migrate top 10 files with PHI logging

### Phase 2: Notification System (1 hour)
Migrate all notification services

### Phase 3: Screens (2 hours)
Migrate all screen components

### Phase 4: Remaining Files (1 hour)
Migrate utilities and minor services

### Phase 5: Verification (1 hour)
- Run verification script
- Test dev/prod modes
- Check PHI redaction

## Production Readiness

Before deploying:
1. ✅ All console.* replaced with logger.*
2. ✅ Verification script passes
3. ✅ Manual test in production mode
4. ✅ PHI redaction tested
5. ✅ Error reporting still works
