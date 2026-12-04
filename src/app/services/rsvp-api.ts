import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface GuestCompanion {
  id?: number;
  name: string | null;
  dateAdded?: string;
  dateUpdated?: string;
}

export interface GuestRecord {
  id: number;
  name: string;
  joyfullyAccept: boolean | null;
  message: string | null;
  companionCount: number;
  dateResponded: string | null;
  dateAdded: string;
  dateUpdated: string;
  updateCount?: number;
  companions: GuestCompanion[];
  responded?: boolean;
}

export interface GuestSearchHit {
  id: number;
  name: string;
  companionCount: number;
  responded: boolean;
  joyfullyAccept: boolean | null;
}

export type HistoryAction =
  | 'created'
  | 'updated'
  | 'rsvp_submitted'
  | 'rsvp_updated'
  | 'rsvp_cleared'
  | 'deleted';

export type HistoryActorType = 'admin' | 'guest';

export interface HistoryChangeItem {
  field: string;
  label: string;
  oldValue: string | null;
  newValue: string | null;
}

export interface HistoryRecord {
  id: number;
  guestId: number | null;
  guestName: string;
  action: HistoryAction;
  actorType: HistoryActorType;
  actorName: string;
  summary: string;
  changes: HistoryChangeItem[];
  dateAdded: string;
}

export interface HistorySummary {
  totalLogs: number;
  totalUpdates: number;
}

export interface GuestHistoryResponse {
  guest: {
    id: number;
    name: string;
    dateAdded: string;
    dateUpdated: string;
  };
  updateCount: number;
  totalEntries: number;
  history: HistoryRecord[];
}

export interface AllHistoryResponse {
  totalCount: number;
  updateCount: number;
  guestUpdateCount: number;
  adminUpdateCount: number;
  history: HistoryRecord[];
}

export type HashtagPostPlatform = 'facebook' | 'instagram' | 'tiktok' | 'other';
export type HashtagPostType = 'post' | 'video' | 'reel';

export interface HashtagPostRecord {
  id: number;
  platform: HashtagPostPlatform;
  postUrl: string;
  postType: HashtagPostType;
  authorName: string | null;
  caption: string | null;
  hashtag: string;
  dateAdded: string;
}

@Injectable({ providedIn: 'root' })
export class RsvpApi {
  private readonly http = inject(HttpClient);

  searchGuests(q: string): Observable<{ guests: GuestSearchHit[] }> {
    const params = new HttpParams().set('q', q);
    return this.http.get<{ guests: GuestSearchHit[] }>('/api/guests/search', { params });
  }

  getGuest(id: number): Observable<{ guest: GuestRecord }> {
    return this.http.get<{ guest: GuestRecord }>(`/api/guests/${id}`);
  }

  submitRsvp(payload: {
    guestId: number;
    joyfullyAccept: boolean;
    message?: string;
    companions?: Array<{ name?: string | null }>;
  }): Observable<{ ok: boolean; guest: GuestRecord }> {
    return this.http.post<{ ok: boolean; guest: GuestRecord }>('/api/rsvp', payload);
  }

  adminLogin(username: string, password: string): Observable<{ ok: boolean; username: string }> {
    return this.http.post<{ ok: boolean; username: string }>(
      '/api/admin/login',
      { username, password },
      { withCredentials: true },
    );
  }

  adminLogout(): Observable<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('/api/admin/logout', {}, { withCredentials: true });
  }

  adminMe(): Observable<{ username: string }> {
    return this.http.get<{ username: string }>('/api/admin/me', { withCredentials: true });
  }

  listGuests(): Observable<{ guests: GuestRecord[]; historySummary?: HistorySummary }> {
    return this.http.get<{ guests: GuestRecord[]; historySummary?: HistorySummary }>('/api/admin/guests', {
      withCredentials: true,
    });
  }

  createGuest(name: string, companionCount: number): Observable<{ guest: GuestRecord }> {
    return this.http.post<{ guest: GuestRecord }>(
      '/api/admin/guests',
      { name, companionCount },
      { withCredentials: true },
    );
  }

  updateGuest(
    id: number,
    body: {
      name?: string;
      companionCount?: number;
      joyfullyAccept?: boolean | null;
      message?: string | null;
      companions?: Array<{ name?: string | null }>;
      clearResponse?: boolean;
    },
  ): Observable<{ guest: GuestRecord }> {
    return this.http.put<{ guest: GuestRecord }>(`/api/admin/guests/${id}`, body, {
      withCredentials: true,
    });
  }

  deleteGuest(id: number): Observable<{ ok: boolean }> {
    return this.http.delete<{ ok: boolean }>(`/api/admin/guests/${id}`, { withCredentials: true });
  }

  listRespondents(): Observable<{ respondents: GuestRecord[] }> {
    return this.http.get<{ respondents: GuestRecord[] }>('/api/admin/respondents', {
      withCredentials: true,
    });
  }

  getGuestHistory(id: number): Observable<GuestHistoryResponse> {
    return this.http.get<GuestHistoryResponse>(`/api/admin/guests/${id}/history`, {
      withCredentials: true,
    });
  }

  getAllHistory(options?: {
    actorType?: HistoryActorType;
    limit?: number;
  }): Observable<AllHistoryResponse> {
    let params = new HttpParams();
    if (options?.actorType) params = params.set('actorType', options.actorType);
    if (options?.limit) params = params.set('limit', String(options.limit));
    return this.http.get<AllHistoryResponse>('/api/admin/history', {
      params,
      withCredentials: true,
    });
  }

  listHashtagPosts(): Observable<{ posts: HashtagPostRecord[] }> {
    return this.http.get<{ posts: HashtagPostRecord[] }>('/api/hashtag-posts');
  }

  listAdminHashtagPosts(): Observable<{ posts: HashtagPostRecord[] }> {
    return this.http.get<{ posts: HashtagPostRecord[] }>('/api/admin/hashtag-posts', {
      withCredentials: true,
    });
  }

  createHashtagPost(payload: {
    postUrl: string;
    authorName?: string;
    caption?: string;
    hashtag?: string;
  }): Observable<{ post: HashtagPostRecord }> {
    return this.http.post<{ post: HashtagPostRecord }>('/api/admin/hashtag-posts', payload, {
      withCredentials: true,
    });
  }

  deleteHashtagPost(id: number): Observable<{ ok: boolean }> {
    return this.http.delete<{ ok: boolean }>(`/api/admin/hashtag-posts/${id}`, {
      withCredentials: true,
    });
  }
}
