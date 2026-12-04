/** Cloudflare Workers Rate Limiting binding. */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  RATE_LIMIT_PUBLIC?: RateLimiter;
  RATE_LIMIT_LOGIN?: RateLimiter;
  RATE_LIMIT_ADMIN?: RateLimiter;
  ADMIN_BOOTSTRAP_USER?: string;
  ADMIN_BOOTSTRAP_PASS?: string;
}

export type GuestRow = {
  id: number;
  name: string;
  joyfully_accept: number | null;
  message: string | null;
  companion_count: number;
  date_responded: string | null;
  date_added: string;
  date_updated: string;
};

export type CompanionRow = {
  id: number;
  guest_id: number;
  name: string | null;
  date_added: string;
  date_updated: string;
};

export type HistoryAction =
  | 'created'
  | 'updated'
  | 'rsvp_submitted'
  | 'rsvp_updated'
  | 'rsvp_cleared'
  | 'deleted';

export type HistoryActorType = 'admin' | 'guest';

export type HistoryChange = {
  field: string;
  label: string;
  oldValue: string | null;
  newValue: string | null;
};

export type GuestUpdateHistoryRow = {
  id: number;
  guest_id: number | null;
  guest_name: string;
  action: HistoryAction;
  actor_type: HistoryActorType;
  actor_name: string;
  changes_json: string;
  summary: string;
  date_added: string;
};

export type HashtagPostPlatform = 'facebook' | 'instagram' | 'tiktok' | 'other';
export type HashtagPostType = 'post' | 'video' | 'reel';

export type HashtagPostRow = {
  id: number;
  platform: HashtagPostPlatform;
  post_url: string;
  post_type: HashtagPostType;
  author_name: string | null;
  caption: string | null;
  hashtag: string;
  date_added: string;
};
