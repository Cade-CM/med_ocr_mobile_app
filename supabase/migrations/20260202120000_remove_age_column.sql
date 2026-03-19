-- Remove age column from users table
-- Age is being replaced by birth_date for more accurate tracking

ALTER TABLE users DROP COLUMN IF EXISTS age;
