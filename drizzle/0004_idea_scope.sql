-- Existing suggestions retain their original keys and unknown ownership.
ALTER TABLE cap_ideas_v2 ADD COLUMN scope TEXT CHECK (scope IN ('work','personal'));
