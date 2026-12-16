-- 013_call_transcript_turns.sql
-- Store detected spoken language, target translated language, and diarized speaker turns for call playback & translation.

ALTER TABLE exotel_call_logs
  ADD COLUMN IF NOT EXISTS transcript_language text,
  ADD COLUMN IF NOT EXISTS translated_language text,
  ADD COLUMN IF NOT EXISTS transcript_turns jsonb;
