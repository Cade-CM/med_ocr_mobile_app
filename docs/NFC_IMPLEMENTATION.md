# NFC Medication Confirmation - Implementation Guide

## Overview

This document describes the NFC-based medication confirmation system. Users can link NFC tags (stickers) to their medication bottles and then scan those tags to quickly confirm doses.

## Architecture

### Services

1. **NFCService** (`src/services/NFCService.ts`)
   - Low-level NFC hardware interface
   - Wraps `react-native-nfc-manager`
   - Provides: `initialize()`, `isEnabled()`, `readTag()`, `readTagWithTimeout()`
   - Gracefully handles Expo Go (NFC unavailable)

2. **NFCDoseConfirmationService** (`src/services/NFCDoseConfirmationService.ts`)
   - High-level dose confirmation logic
   - Provides:
     - `isNFCAvailable()` - Check device NFC support
     - `scanAndConfirmDose()` - Scan and confirm a specific scheduled dose
     - `scanAndFindMedication()` - Scan and identify which medication
     - `quickScanAndConfirm()` - One-tap scan from schedule view

### Screens

1. **LinkRFIDScreen** (`src/screens/medications/LinkRFIDScreen.tsx`)
   - Link/unlink NFC tags to medications
   - Shows tag status and allows re-scanning

2. **MedicationConfirmationScreen** (`src/screens/medications/MedicationConfirmationScreen.tsx`)
   - Standard dose confirmation flow
   - Supports NFC scan when tag is linked

3. **ScheduleCalendarScreen** (`src/screens/schedule/ScheduleCalendarScreen.tsx`)
   - Quick NFC scan FAB (floating action button)
   - Appears when any medication has NFC tag linked

## User Flow

### Linking a Tag

1. User navigates to Medication Details → "Link RFID Tag"
2. User taps "Scan Tag" and holds phone near NFC sticker
3. Tag UID is captured and saved with medication
4. Success confirmation shown

### Confirming a Dose

**Option A: From Notification**
1. User taps medication reminder notification
2. Opens MedicationConfirmationScreen
3. If medication has NFC tag linked:
   - User taps "Scan RFID Tag"
   - Holds phone near bottle
   - Tag is validated → dose confirmed

**Option B: Quick Scan from Schedule**
1. User opens Schedule screen
2. Blue NFC FAB button visible (bottom-right)
3. User taps FAB
4. Modal appears: "Scanning for NFC Tag..."
5. User holds phone near any linked tag
6. System identifies medication and confirms dose
7. Success alert shows which medication was confirmed

## Security Model

### Threat Assessment

NFC tag UIDs are stored directly (no cryptographic processing). This is acceptable because:

1. **Low attack value**: An attacker would need:
   - Physical access to user's medication bottle
   - Access to user's unlocked phone with the app
   - Even then, they could only "falsely confirm" a dose (not steal data)

2. **Tag cloning is impractical**: While NFC tags can be cloned:
   - Attacker would need the original tag
   - Only benefit is fake confirmation (no harm to user)
   - User would notice missed doses

3. **Not a medical device**: This app is a personal organizer, not a clinical system

### Why NOT HMAC/Cryptographic Verification

The original proposal suggested HMAC-based tag verification. This was rejected because:

1. **No real security benefit** against the actual threats
2. **UX problems**: Required writing to tags, incompatible with existing NFC stickers
3. **Breaks multi-device**: Per-device secrets prevent syncing across phones
4. **Complexity**: Added failure modes without added value

## Tag Format

### Supported Tags
- Standard NFC-A tags (most common)
- NDEF-formatted tags
- Raw UID reading (fallback)

### Tag ID Storage
- Stored as hex string in `Medication.rfidTagId`
- Example: `04A5B6C7D8E9F0` (14 hex characters for 7-byte UID)

### Tag ID Comparison
Tag IDs are normalized before comparison:
- Case-insensitive (uppercase)
- Separators removed (`:`, `-`)

```typescript
// Example: These are all equivalent:
"04:A5:B6:C7:D8:E9:F0"
"04-a5-b6-c7-d8-e9-f0"
"04A5B6C7D8E9F0"
```

## Error Handling

### Common Errors

| Error | Cause | User Message |
|-------|-------|--------------|
| `NFC_NOT_SUPPORTED` | Device lacks NFC | "NFC is not supported on this device" |
| `NFC_DISABLED` | NFC turned off | "Enable NFC in device settings" |
| `SCAN_TIMEOUT` | No tag detected in 15s | "Hold your phone near the tag" |
| `WRONG_MEDICATION` | Tag doesn't match any medication | "Unknown tag" or "Wrong medication" |
| `NO_TAG_LINKED` | Medication has no tag | "Link a tag first" |

### Offline Support

NFC confirmation works offline:
- Adherence records saved to local storage
- Backend sync attempted but non-blocking
- Notification cancellation works locally

## Development Notes

### Testing NFC

NFC requires a development build (not Expo Go). See [NFC_DEVELOPMENT_BUILD_GUIDE.md](./NFC_DEVELOPMENT_BUILD_GUIDE.md).

### Debugging

Enable debug logging:
```typescript
// In NFCDoseConfirmationService
if (__DEV__) {
  console.log('[NFCDoseConfirmation] ...');
}
```

### Mock Testing

For UI testing without hardware:
```typescript
// Temporarily mock NFCService
NFCService.readTagWithTimeout = async () => ({
  success: true,
  tagId: 'MOCK_TAG_123',
});
```

## Integration Points

### Adherence Records

When dose is confirmed via NFC:
```typescript
{
  confirmationMethod: 'rfid',
  rfidTagId: '<scanned-tag-id>',
  status: 'taken',
  // ... other fields
}
```

### Backend Logging

NFC confirmations are logged to backend:
```typescript
logMedEvent({
  event_type: 'taken',
  source: 'rfid',
  metadata: {
    scheduled_time: '...',
    is_on_time: true,
  }
});
```

### Notifications

On NFC confirmation, conditional reminders ("It's been 15 minutes...") are cancelled via `onDoseMarkedTaken()`.

## Future Improvements

### Potential Enhancements
1. **Background tag detection**: Confirm doses without opening app
2. **NFC writing**: Store medication name in tag payload (for multi-user scenarios)
3. **Widget integration**: NFC scan from home screen widget
4. **Apple Watch**: NFC scanning from watch

### Not Recommended
- Per-tag encryption (complexity without benefit)
- Cloud-based tag validation (requires connectivity)
- Biometric + NFC (over-engineering for use case)
