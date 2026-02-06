-- Migration: Add avatar_url column to user_profiles table
-- Date: 2026-02-02
-- Purpose: Enable profile photo sync across devices

-- Add avatar_url column to user_profiles
ALTER TABLE user_profiles 
ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- Create storage bucket for avatars (if not exists)
-- Note: This needs to be run via Supabase Dashboard or supabase CLI
-- INSERT INTO storage.buckets (id, name, public)
-- VALUES ('avatars', 'avatars', true)
-- ON CONFLICT (id) DO NOTHING;

-- Storage policy for avatars bucket (run in Supabase Dashboard):
-- Allow users to upload their own avatar
-- CREATE POLICY "Users can upload own avatar" ON storage.objects
--   FOR INSERT WITH CHECK (
--     bucket_id = 'avatars' AND 
--     (storage.foldername(name))[1] = auth.uid()::text
--   );

-- Allow users to update/delete their own avatar
-- CREATE POLICY "Users can update own avatar" ON storage.objects
--   FOR UPDATE USING (
--     bucket_id = 'avatars' AND 
--     (storage.foldername(name))[1] = auth.uid()::text
--   );

-- CREATE POLICY "Users can delete own avatar" ON storage.objects
--   FOR DELETE USING (
--     bucket_id = 'avatars' AND 
--     (storage.foldername(name))[1] = auth.uid()::text
--   );

-- Allow public read access to avatars
-- CREATE POLICY "Public read access for avatars" ON storage.objects
--   FOR SELECT USING (bucket_id = 'avatars');

COMMENT ON COLUMN user_profiles.avatar_url IS 'URL to user profile photo stored in Supabase Storage';
