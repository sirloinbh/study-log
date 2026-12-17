-- Glossary (#722, epic #721): terms and textbook notes, each with a title, a Markdown description (code blocks
-- included), the day it was recorded and links to related entries. A textbook note may point to a textbook and a
-- place in it (a chapter or page); a term has neither. Deleting a textbook keeps its notes, without the link.
--
-- Both tables hold user data, so they get user_id and a forced row-level security policy like the tables of 049.
CREATE TABLE IF NOT EXISTS glossary_entries (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     text NOT NULL DEFAULT coalesce(nullif(current_setting('app.user_id', true), ''), 'local'),
  kind        text NOT NULL CHECK (kind IN ('term', 'textbook')),
  title       text NOT NULL CHECK (title ~ '\S' AND length(title) <= 200),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 50000),
  entry_date  date NOT NULL,
  textbook_id bigint REFERENCES textbooks (id) ON DELETE SET NULL,
  location    text NOT NULL DEFAULT '' CHECK (length(location) <= 200),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glossary_entries_term_check CHECK (kind = 'textbook' OR (textbook_id IS NULL AND location = ''))
);
CREATE INDEX IF NOT EXISTS glossary_entries_user_id_idx ON glossary_entries (user_id);
CREATE INDEX IF NOT EXISTS glossary_entries_list_idx ON glossary_entries (user_id, kind, entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS glossary_entries_textbook_idx ON glossary_entries (textbook_id) WHERE textbook_id IS NOT NULL;

-- A link between two related entries works both ways, so it is stored once, with the smaller id first.
CREATE TABLE IF NOT EXISTS glossary_links (
  entry_a    bigint NOT NULL REFERENCES glossary_entries (id) ON DELETE CASCADE,
  entry_b    bigint NOT NULL REFERENCES glossary_entries (id) ON DELETE CASCADE,
  user_id    text NOT NULL DEFAULT coalesce(nullif(current_setting('app.user_id', true), ''), 'local'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entry_a, entry_b),
  CONSTRAINT glossary_links_order_check CHECK (entry_a < entry_b)
);
CREATE INDEX IF NOT EXISTS glossary_links_user_id_idx ON glossary_links (user_id);
CREATE INDEX IF NOT EXISTS glossary_links_entry_b_idx ON glossary_links (entry_b);

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['glossary_entries', 'glossary_links'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_user_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (user_id = current_setting(''app.user_id'', true)) WITH CHECK (user_id = current_setting(''app.user_id'', true))',
      tbl || '_user_isolation', tbl);
  END LOOP;
END
$$;
