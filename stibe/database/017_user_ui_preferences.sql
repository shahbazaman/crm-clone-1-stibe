-- Add per-user UI preferences (theme, appearance mode, navigation layout, chart modes)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS ui_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
