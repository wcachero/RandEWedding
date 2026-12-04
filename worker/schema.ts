import type { Env } from './types';

let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

/**
 * Ensure RSVP tables exist without altering or deleting any existing data.
 * Safe to run against an already-populated Cloudflare D1 database before or
 * after `wrangler d1 migrations apply`.
 */
export async function ensureSchema(env: Env): Promise<void> {
  if (schemaReady) return;
  if (schemaPromise) return schemaPromise;

  schemaPromise = (async () => {
    await env.DB.batch([
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS guest_list (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL COLLATE NOCASE,
          joyfully_accept INTEGER,
          message TEXT,
          companion_count INTEGER NOT NULL DEFAULT 0,
          date_responded TEXT,
          date_added TEXT NOT NULL,
          date_updated TEXT NOT NULL
        )
      `),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_guest_list_name ON guest_list(name)`),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_guest_list_responded ON guest_list(date_responded)`),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS companion (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guest_id INTEGER NOT NULL REFERENCES guest_list(id) ON DELETE CASCADE,
          name TEXT,
          date_added TEXT NOT NULL,
          date_updated TEXT NOT NULL
        )
      `),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_companion_guest ON companion(guest_id)`),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS admin_user (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          date_added TEXT NOT NULL,
          date_updated TEXT NOT NULL
        )
      `),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS admin_session (
          token TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES admin_user(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL,
          date_added TEXT NOT NULL
        )
      `),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_admin_session_user ON admin_session(user_id)`),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS guest_update_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          guest_id INTEGER REFERENCES guest_list(id) ON DELETE SET NULL,
          guest_name TEXT NOT NULL,
          action TEXT NOT NULL,
          actor_type TEXT NOT NULL,
          actor_name TEXT NOT NULL,
          changes_json TEXT NOT NULL,
          summary TEXT NOT NULL,
          date_added TEXT NOT NULL
        )
      `),
      env.DB.prepare(
        `CREATE INDEX IF NOT EXISTS idx_guest_update_history_guest ON guest_update_history(guest_id, date_added DESC)`,
      ),
      env.DB.prepare(
        `CREATE INDEX IF NOT EXISTS idx_guest_update_history_date ON guest_update_history(date_added DESC)`,
      ),
      env.DB.prepare(`
        CREATE TABLE IF NOT EXISTS hashtag_post (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          platform TEXT NOT NULL DEFAULT 'facebook',
          post_url TEXT NOT NULL,
          post_type TEXT NOT NULL DEFAULT 'post',
          author_name TEXT,
          caption TEXT,
          hashtag TEXT NOT NULL DEFAULT '#EDWARDmazingDayWithROWIE',
          date_added TEXT NOT NULL
        )
      `),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_hashtag_post_date ON hashtag_post(date_added DESC)`),
    ]);
    schemaReady = true;
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });

  return schemaPromise;
}
