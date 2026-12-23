-- For the existing OmniVision PostgreSQL schema. Back up and test on a copy first.
-- Existing documents and legacy un-attributed edges are preserved.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL search_path TO public;
SELECT pg_advisory_xact_lock(1331056197, 1);
ALTER TABLE knowledge_items ADD COLUMN IF NOT EXISTS sources_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE entities ADD COLUMN IF NOT EXISTS card_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE relations ADD COLUMN IF NOT EXISTS card_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE entities ADD COLUMN IF NOT EXISTS has_legacy BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE relations ADD COLUMN IF NOT EXISTS has_legacy BOOLEAN NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS topic_watches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  state TEXT NOT NULL,
  paused BOOLEAN NOT NULL DEFAULT false,
  next_check TIMESTAMP(3) NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0
);
-- Restrict the new table to the backend owner on installations with a public data API.
ALTER TABLE topic_watches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON topic_watches FROM PUBLIC;
DO $permissions$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON topic_watches FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON topic_watches FROM authenticated;
  END IF;
END
$permissions$;
CREATE UNIQUE INDEX IF NOT EXISTS topic_watches_user_id_topic_key ON topic_watches(user_id, topic);
CREATE INDEX IF NOT EXISTS topic_watches_paused_next_check_idx ON topic_watches(paused, next_check);
CREATE INDEX IF NOT EXISTS knowledge_items_user_id_saved_at_idx ON knowledge_items(user_id, saved_at);
CREATE INDEX IF NOT EXISTS knowledge_items_user_id_folder_id_saved_at_idx ON knowledge_items(user_id, folder_id, saved_at);
CREATE INDEX IF NOT EXISTS exploration_sessions_user_id_updated_at_idx ON exploration_sessions(user_id, updated_at);
CREATE INDEX IF NOT EXISTS exploration_steps_session_id_step_index_idx ON exploration_steps(session_id, step_index);
CREATE INDEX IF NOT EXISTS search_cache_created_at_idx ON search_cache(created_at);
CREATE INDEX IF NOT EXISTS final_card_cache_created_at_idx ON final_card_cache(created_at);
COMMIT;
