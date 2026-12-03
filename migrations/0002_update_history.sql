-- Audit / update history for guest list and RSVP changes
CREATE TABLE IF NOT EXISTS guest_update_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guest_id INTEGER REFERENCES guest_list(id) ON DELETE SET NULL,
  guest_name TEXT NOT NULL,
  action TEXT NOT NULL, -- 'created' | 'updated' | 'rsvp_submitted' | 'rsvp_updated' | 'rsvp_cleared' | 'deleted'
  actor_type TEXT NOT NULL, -- 'admin' | 'guest'
  actor_name TEXT NOT NULL,
  changes_json TEXT NOT NULL, -- JSON array of { field, label, oldValue, newValue }
  summary TEXT NOT NULL,
  date_added TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guest_update_history_guest
  ON guest_update_history(guest_id, date_added DESC);
CREATE INDEX IF NOT EXISTS idx_guest_update_history_date
  ON guest_update_history(date_added DESC);
