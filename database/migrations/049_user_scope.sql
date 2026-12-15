-- Per-user data (#577, epic sirloinbh/project-standards#1321). Every table of user data gets a user_id and a row-level
-- security policy: a request sees and writes only the rows of app.user_id, the user the API sets per connection.
--
-- The rows that exist today belong to the owner. Their id is the database setting app.owner_id, set once on the server
-- (ALTER DATABASE ... SET app.owner_id = '<shared-auth user id>'); this file fails, and changes nothing, when rows exist
-- and it is not set. The default of user_id is the connection's app.user_id, so an INSERT needs no change; outside a
-- request (tests, local runs, the jobs) the default is 'local'.
--
-- Shared on purpose, no user_id: holiday_years and holidays (public data), the Level module tables (central module),
-- app_settings. Still single-owner and guarded in the API until the next stage: calendar_connection, calendar_events and
-- reminder_sends.
DO $$
DECLARE
  owner text := nullif(current_setting('app.owner_id', true), '');
  tbl text;
  missing bigint;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'study_logs', 'textbooks', 'textbook_contents', 'study_log_contents', 'exercises', 'exercise_answers',
    'exercise_translations', 'exercise_files', 'exercise_attempts', 'exercise_attempt_feedback', 'exercise_reviews',
    'retrospectives', 'reviews', 'schedules', 'schedule_items', 'schedule_item_contents', 'coding_problems',
    'coding_attempts', 'coding_goal_lists', 'coding_goal_items', 'coding_topic_notes', 'audit_log', 'request_keys'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id text', tbl);
    EXECUTE format('SELECT count(*) FROM %I WHERE user_id IS NULL', tbl) INTO missing;
    IF missing > 0 AND owner IS NULL THEN
      RAISE EXCEPTION 'app.owner_id is not set, but % has % rows to give to the owner', tbl, missing;
    END IF;
    EXECUTE format('UPDATE %I SET user_id = $1 WHERE user_id IS NULL', tbl) USING owner;
    EXECUTE format(
      'ALTER TABLE %I ALTER COLUMN user_id SET DEFAULT coalesce(nullif(current_setting(''app.user_id'', true), ''''), ''local'')',
      tbl);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET NOT NULL', tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', tbl || '_user_id_idx', tbl);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_user_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (user_id = current_setting(''app.user_id'', true)) WITH CHECK (user_id = current_setting(''app.user_id'', true))',
      tbl || '_user_isolation', tbl);
  END LOOP;
END
$$;

-- "One per person" keys now include the person.
ALTER TABLE retrospectives DROP CONSTRAINT retrospectives_period_key;
ALTER TABLE retrospectives ADD CONSTRAINT retrospectives_period_key UNIQUE (user_id, kind, period_start);
ALTER TABLE coding_problems DROP CONSTRAINT coding_problems_site_key_key;
ALTER TABLE coding_problems ADD CONSTRAINT coding_problems_site_key_key UNIQUE (user_id, site, problem_key);
ALTER TABLE coding_goal_lists DROP CONSTRAINT coding_goal_lists_name_key;
ALTER TABLE coding_goal_lists ADD CONSTRAINT coding_goal_lists_name_key UNIQUE (user_id, name);
ALTER TABLE coding_topic_notes DROP CONSTRAINT coding_topic_notes_group_topic_key;
ALTER TABLE coding_topic_notes ADD CONSTRAINT coding_topic_notes_group_topic_key UNIQUE (user_id, group_name, topic);
