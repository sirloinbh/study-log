-- #577 stage 3: the Google calendar link, its events and the reminder claims belong to a user too (049 left them
-- single-owner). Existing rows go to the owner (database setting app.owner_id, set for 049). The "one per person" keys
-- now include the person: one calendar connection per user, one event per (user, source, source_id), one reminder
-- claim per (user, day). The `id = 1` column of calendar_connection stays so existing queries keep working; it is no
-- longer the key.
DO $$
DECLARE
  owner text := nullif(current_setting('app.owner_id', true), '');
  tbl text;
  missing bigint;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['calendar_connection', 'calendar_events', 'reminder_sends'] LOOP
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

ALTER TABLE calendar_connection DROP CONSTRAINT IF EXISTS calendar_connection_id_check;
ALTER TABLE calendar_connection DROP CONSTRAINT IF EXISTS calendar_connection_pkey;
ALTER TABLE calendar_connection ADD CONSTRAINT calendar_connection_pkey PRIMARY KEY (user_id);
ALTER TABLE calendar_events DROP CONSTRAINT IF EXISTS calendar_events_pkey;
ALTER TABLE calendar_events ADD CONSTRAINT calendar_events_pkey PRIMARY KEY (user_id, source, source_id);
ALTER TABLE reminder_sends DROP CONSTRAINT IF EXISTS reminder_sends_pkey;
ALTER TABLE reminder_sends ADD CONSTRAINT reminder_sends_pkey PRIMARY KEY (user_id, send_date);
