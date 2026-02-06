-- Migration: Add phone_number and birth_date columns to user_profiles table
-- Date: 2026-02-02
-- Purpose: Store phone number and birth date for user profiles

-- Add phone_number column to user_profiles
ALTER TABLE user_profiles 
ADD COLUMN IF NOT EXISTS phone_number TEXT;

-- Add birth_date column to user_profiles (stored as DATE for proper date handling)
ALTER TABLE user_profiles 
ADD COLUMN IF NOT EXISTS birth_date DATE;

COMMENT ON COLUMN user_profiles.phone_number IS 'User phone number in international format';
COMMENT ON COLUMN user_profiles.birth_date IS 'User birth date for age calculation';
