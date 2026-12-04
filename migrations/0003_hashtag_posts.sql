-- Curated social posts linked to the official wedding hashtag(s)
CREATE TABLE IF NOT EXISTS hashtag_post (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL DEFAULT 'facebook', -- 'facebook' | 'instagram' | 'tiktok' | 'other'
  post_url TEXT NOT NULL,
  post_type TEXT NOT NULL DEFAULT 'post', -- 'post' | 'video' | 'reel'
  author_name TEXT,
  caption TEXT,
  hashtag TEXT NOT NULL DEFAULT '#EDWARDmazingDayWithROWIE',
  date_added TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hashtag_post_date
  ON hashtag_post(date_added DESC);
