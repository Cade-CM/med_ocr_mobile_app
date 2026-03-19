-- Add RFID fields to the medications table
-- These allow RFID/NFC tags to be linked to specific medications
-- for secure dose confirmation.

ALTER TABLE medications
  ADD COLUMN IF NOT EXISTS rfid_tag_id TEXT,
  ADD COLUMN IF NOT EXISTS requires_rfid_confirmation BOOLEAN NOT NULL DEFAULT FALSE;

-- Index for fast tag lookup (used when scanning NFC on any screen)
CREATE INDEX IF NOT EXISTS idx_medications_rfid_tag_id
  ON medications (rfid_tag_id)
  WHERE rfid_tag_id IS NOT NULL;
