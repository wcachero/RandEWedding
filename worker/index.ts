import {
  clearSessionCookie,
  createSession,
  ensureAdminUser,
  hashPassword,
  isSecureRequest,
  json,
  nowIso,
  requireAdmin,
  verifyPassword,
} from './auth';
import {
  buildCreatedChanges,
  buildDeletedChanges,
  diffGuestSnapshots,
  prepareHistoryInsert,
  serializeHistoryRow,
  summarizeHistoryAction,
  type GuestSnapshot,
} from './history';
import { enforceRateLimit, rateLimitKind } from './rate-limit';
import { ensureSchema } from './schema';
import type {
  CompanionRow,
  Env,
  GuestRow,
  GuestUpdateHistoryRow,
  HashtagPostPlatform,
  HashtagPostRow,
  HashtagPostType,
} from './types';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error('API error:', err);
        const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
        const detail = err instanceof Error ? err.message : String(err);
        return withCors(
          request,
          json(isLocal ? { error: 'Server error', detail } : { error: 'Server error' }, 500),
        );
      }
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(request),
    });
  }

  await ensureSchema(env);

  const limited = await enforceRateLimit(env, request, rateLimitKind(path, method));
  if (limited) return withCors(request, limited);

  // Public guest search (debounce)
  if (method === 'GET' && path === '/api/guests/search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 1) return withCors(request, json({ guests: [] }));
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const { results } = await env.DB.prepare(
      `SELECT id, name, companion_count, joyfully_accept, date_responded
       FROM guest_list
       WHERE name LIKE ? COLLATE NOCASE
       ORDER BY name ASC
       LIMIT 12`,
    )
      .bind(like)
      .all<{
        id: number;
        name: string;
        companion_count: number;
        joyfully_accept: number | null;
        date_responded: string | null;
      }>();

    return withCors(
      request,
      json({
        guests: (results || []).map((g) => ({
          id: g.id,
          name: g.name,
          companionCount: g.companion_count ?? 0,
          responded: g.date_responded != null,
          joyfullyAccept: g.joyfully_accept === null ? null : g.joyfully_accept === 1,
        })),
      }),
    );
  }

  // Public guest detail for RSVP form
  if (method === 'GET' && /^\/api\/guests\/\d+$/.test(path)) {
    const id = Number(path.split('/').pop());
    const guest = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(id).first<GuestRow>();
    if (!guest) return withCors(request, json({ error: 'Guest not found' }, 404));
    const companions = await listCompanions(env, id);
    return withCors(request, json({ guest: serializeGuest(guest, companions) }));
  }

  // Public RSVP submit
  if (method === 'POST' && path === '/api/rsvp') {
    const body = await readJson<{
      guestId?: number;
      joyfullyAccept?: boolean;
      message?: string;
      companions?: Array<{ name?: string | null }>;
    }>(request);
    if (!body?.guestId || typeof body.joyfullyAccept !== 'boolean') {
      return withCors(request, json({ error: 'guestId and joyfullyAccept are required' }, 400));
    }

    const guest = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(body.guestId).first<GuestRow>();
    if (!guest) return withCors(request, json({ error: 'Guest not found' }, 404));

    const previousCompanions = await listCompanions(env, guest.id);
    const allowed = Math.max(0, guest.companion_count ?? 0);
    const rawCompanions = Array.isArray(body.companions) ? body.companions : [];
    if (rawCompanions.length > allowed) {
      return withCors(request, json({ error: `At most ${allowed} companion(s) allowed` }, 400));
    }
    const companions = rawCompanions.slice(0, allowed).map((c) => ({
      name: (c.name || '').trim().slice(0, 120) || null,
    }));

    const ts = nowIso();
    const message = (body.message || '').trim().slice(0, 500) || null;
    const nextJoyfully = body.joyfullyAccept ? 1 : 0;

    const beforeSnapshot: GuestSnapshot = {
      name: guest.name,
      companionCount: guest.companion_count ?? 0,
      joyfullyAccept: guest.joyfully_accept,
      message: guest.message,
      companions: previousCompanions.map((c) => ({ name: c.name })),
    };
    const afterSnapshot: GuestSnapshot = {
      name: guest.name,
      companionCount: guest.companion_count ?? 0,
      joyfullyAccept: nextJoyfully,
      message,
      companions,
    };

    const isUpdate = guest.date_responded != null || guest.joyfully_accept != null;
    const action = isUpdate ? 'rsvp_updated' : 'rsvp_submitted';
    const changes = diffGuestSnapshots(beforeSnapshot, afterSnapshot);
    const recordedChanges = changes.length
      ? changes
      : [
          {
            field: 'rsvp',
            label: 'RSVP Confirmation',
            oldValue: null,
            newValue: 'Re-submitted with identical details',
          },
        ];

    await env.DB.batch([
      env.DB.prepare(
        `UPDATE guest_list
         SET joyfully_accept = ?, message = ?, date_responded = ?, date_updated = ?
         WHERE id = ?`,
      ).bind(nextJoyfully, message, ts, ts, guest.id),
      env.DB.prepare(`DELETE FROM companion WHERE guest_id = ?`).bind(guest.id),
      ...companions.map((c) =>
        env.DB.prepare(
          `INSERT INTO companion (guest_id, name, date_added, date_updated) VALUES (?, ?, ?, ?)`,
        ).bind(guest.id, c.name, ts, ts),
      ),
      prepareHistoryInsert(env, {
        guestId: guest.id,
        guestName: guest.name,
        action,
        actorType: 'guest',
        actorName: guest.name,
        changes: recordedChanges,
        summary: summarizeHistoryAction(action, changes, nextJoyfully),
        dateAdded: ts,
      }),
    ]);

    const updated = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(guest.id).first<GuestRow>();
    const savedCompanions = await listCompanions(env, guest.id);
    const updateCount = await countGuestUpdates(env, guest.id);
    return withCors(request, json({ ok: true, guest: serializeGuest(updated!, savedCompanions, updateCount) }));
  }

  // Admin auth
  if (method === 'POST' && path === '/api/admin/login') {
    await ensureAdminUser(env);
    const body = await readJson<{ username?: string; password?: string }>(request);
    const username = (body?.username || '').trim();
    const password = body?.password || '';
    if (!username || !password) return withCors(request, json({ error: 'Username and password required' }, 400));

    const user = await env.DB.prepare(
      `SELECT id, username, password_hash, password_salt FROM admin_user WHERE username = ? COLLATE NOCASE`,
    )
      .bind(username)
      .first<{ id: number; username: string; password_hash: string; password_salt: string }>();

    if (!user || !(await verifyPassword(password, user.password_hash, user.password_salt))) {
      return withCors(request, json({ error: 'Invalid credentials' }, 401));
    }

    const session = await createSession(env, user.id, isSecureRequest(request));
    return withCors(
      request,
      json(
        { ok: true, username: user.username },
        200,
        { 'Set-Cookie': session.cookie },
      ),
    );
  }

  if (method === 'POST' && path === '/api/admin/logout') {
    const secure = isSecureRequest(request);
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) {
      return withCors(request, json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(secure) }));
    }
    const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)gk_admin_session=([^;]+)/)?.[1];
    if (token) {
      await env.DB.prepare(`DELETE FROM admin_session WHERE token = ?`)
        .bind(decodeURIComponent(token))
        .run();
    }
    return withCors(request, json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(secure) }));
  }

  if (method === 'GET' && path === '/api/admin/me') {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);
    return withCors(request, json({ username: admin.username }));
  }

  // Admin guests CRUD
  if (path === '/api/admin/guests') {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);

    if (method === 'GET') {
      const [guestRes, companionRes, updateCountRes, historySummaryRow] = await Promise.all([
        env.DB.prepare(`SELECT * FROM guest_list ORDER BY name COLLATE NOCASE ASC`).all<GuestRow>(),
        env.DB.prepare(`SELECT * FROM companion ORDER BY id ASC`).all<CompanionRow>(),
        env.DB.prepare(
          `SELECT guest_id, COUNT(*) AS update_count
           FROM guest_update_history
           WHERE guest_id IS NOT NULL AND action != 'created'
           GROUP BY guest_id`,
        ).all<{ guest_id: number; update_count: number }>(),
        env.DB.prepare(
          `SELECT
             COUNT(*) AS total_logs,
             COALESCE(SUM(CASE WHEN action != 'created' THEN 1 ELSE 0 END), 0) AS total_updates
           FROM guest_update_history`,
        ).first<{ total_logs: number; total_updates: number }>(),
      ]);

      const companionsByGuest = groupCompanions(companionRes.results || []);
      const updateCountsByGuest = new Map<number, number>();
      for (const row of updateCountRes.results || []) {
        updateCountsByGuest.set(row.guest_id, Number(row.update_count) || 0);
      }

      const guests = (guestRes.results || []).map((g) =>
        serializeGuest(g, companionsByGuest.get(g.id) || [], updateCountsByGuest.get(g.id) || 0),
      );

      return withCors(
        request,
        json({
          guests,
          historySummary: {
            totalLogs: Number(historySummaryRow?.total_logs) || 0,
            totalUpdates: Number(historySummaryRow?.total_updates) || 0,
          },
        }),
      );
    }

    if (method === 'POST') {
      const body = await readJson<{ name?: string; companionCount?: number }>(request);
      const name = (body?.name || '').trim();
      if (!name) return withCors(request, json({ error: 'Name is required' }, 400));
      const companionCount = Math.max(0, Math.min(20, Math.floor(Number(body?.companionCount ?? 0) || 0)));
      const ts = nowIso();
      const result = await env.DB.prepare(
        `INSERT INTO guest_list (name, joyfully_accept, message, companion_count, date_responded, date_added, date_updated)
         VALUES (?, NULL, NULL, ?, NULL, ?, ?)`,
      )
        .bind(name, companionCount, ts, ts)
        .run();
      const id = Number(result.meta.last_row_id);
      const createdSnapshot: GuestSnapshot = {
        name,
        companionCount,
        joyfullyAccept: null,
        message: null,
        companions: [],
      };
      await prepareHistoryInsert(env, {
        guestId: id,
        guestName: name,
        action: 'created',
        actorType: 'admin',
        actorName: admin.username,
        changes: buildCreatedChanges(createdSnapshot),
        dateAdded: ts,
      }).run();

      const guest = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(id).first<GuestRow>();
      return withCors(request, json({ guest: serializeGuest(guest!, [], 0) }, 201));
    }
  }

  // Admin per-guest update history
  if (method === 'GET' && /^\/api\/admin\/guests\/\d+\/history$/.test(path)) {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);
    const id = Number(path.split('/')[4]);

    const guest = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(id).first<GuestRow>();
    if (!guest) return withCors(request, json({ error: 'Guest not found' }, 404));

    const { results } = await env.DB.prepare(
      `SELECT * FROM guest_update_history
       WHERE guest_id = ?
       ORDER BY date_added DESC, id DESC
       LIMIT 200`,
    )
      .bind(id)
      .all<GuestUpdateHistoryRow>();

    const entries = (results || []).map(serializeHistoryRow);
    const updateCount = entries.filter((e) => e.action !== 'created').length;

    return withCors(
      request,
      json({
        guest: {
          id: guest.id,
          name: guest.name,
          dateAdded: guest.date_added,
          dateUpdated: guest.date_updated,
        },
        updateCount,
        totalEntries: entries.length,
        history: entries,
      }),
    );
  }

  // Admin global update history
  if (method === 'GET' && path === '/api/admin/history') {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);

    const limitParam = Number(url.searchParams.get('limit') || 200);
    const limit = Math.max(1, Math.min(500, Number.isFinite(limitParam) ? Math.floor(limitParam) : 200));
    const actorType = url.searchParams.get('actorType');

    let query = `SELECT * FROM guest_update_history`;
    const bindings: unknown[] = [];
    if (actorType === 'admin' || actorType === 'guest') {
      query += ` WHERE actor_type = ?`;
      bindings.push(actorType);
    }
    query += ` ORDER BY date_added DESC, id DESC LIMIT ?`;
    bindings.push(limit);

    const [rowsRes, countsRow] = await Promise.all([
      env.DB.prepare(query).bind(...bindings).all<GuestUpdateHistoryRow>(),
      env.DB.prepare(
        `SELECT
           COUNT(*) AS total_count,
           COALESCE(SUM(CASE WHEN action != 'created' THEN 1 ELSE 0 END), 0) AS update_count,
           COALESCE(SUM(CASE WHEN actor_type = 'guest' THEN 1 ELSE 0 END), 0) AS guest_update_count,
           COALESCE(SUM(CASE WHEN actor_type = 'admin' AND action != 'created' THEN 1 ELSE 0 END), 0) AS admin_update_count
         FROM guest_update_history`,
      ).first<{
        total_count: number;
        update_count: number;
        guest_update_count: number;
        admin_update_count: number;
      }>(),
    ]);

    return withCors(
      request,
      json({
        totalCount: Number(countsRow?.total_count) || 0,
        updateCount: Number(countsRow?.update_count) || 0,
        guestUpdateCount: Number(countsRow?.guest_update_count) || 0,
        adminUpdateCount: Number(countsRow?.admin_update_count) || 0,
        history: (rowsRes.results || []).map(serializeHistoryRow),
      }),
    );
  }

  if (/^\/api\/admin\/guests\/\d+$/.test(path)) {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);
    const id = Number(path.split('/').pop());

    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJson<{
        name?: string;
        companionCount?: number;
        joyfullyAccept?: boolean | null;
        message?: string | null;
        companions?: Array<{ name?: string | null }>;
        clearResponse?: boolean;
      }>(request);

      const guest = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(id).first<GuestRow>();
      if (!guest) return withCors(request, json({ error: 'Guest not found' }, 404));

      const previousCompanions = await listCompanions(env, id);
      const beforeSnapshot: GuestSnapshot = {
        name: guest.name,
        companionCount: guest.companion_count ?? 0,
        joyfullyAccept: guest.joyfully_accept,
        message: guest.message,
        companions: previousCompanions.map((c) => ({ name: c.name })),
      };

      const name = body?.name != null ? body.name.trim() : guest.name;
      if (!name) return withCors(request, json({ error: 'Name is required' }, 400));
      const companionCount =
        body?.companionCount != null
          ? Math.max(0, Math.min(20, Math.floor(Number(body.companionCount) || 0)))
          : guest.companion_count;

      const ts = nowIso();
      let joyfully = guest.joyfully_accept;
      let message = guest.message;
      let dateResponded = guest.date_responded;
      let nextCompanions: Array<{ name: string | null }> = previousCompanions.map((c) => ({ name: c.name }));
      let replaceCompanions = false;

      if (body?.clearResponse) {
        joyfully = null;
        message = null;
        dateResponded = null;
        nextCompanions = [];
        replaceCompanions = true;
      } else {
        if (body?.joyfullyAccept !== undefined) {
          joyfully = body.joyfullyAccept === null ? null : body.joyfullyAccept ? 1 : 0;
          if (joyfully === null) {
            dateResponded = null;
          } else if (!dateResponded) {
            dateResponded = ts;
          }
        }
        if (body?.message !== undefined) {
          message = (body.message || '').trim().slice(0, 500) || null;
        }
        if (Array.isArray(body?.companions)) {
          nextCompanions = body.companions
            .slice(0, companionCount)
            .map((c) => ({ name: (c.name || '').trim().slice(0, 120) || null }))
            .filter((c) => c.name !== null);
          replaceCompanions = true;
        } else if (nextCompanions.length > companionCount) {
          nextCompanions = nextCompanions.slice(0, companionCount);
          replaceCompanions = true;
        }
      }

      const afterSnapshot: GuestSnapshot = {
        name,
        companionCount,
        joyfullyAccept: joyfully,
        message,
        companions: nextCompanions,
      };

      const changes = diffGuestSnapshots(beforeSnapshot, afterSnapshot);
      const shouldRecordHistory = body?.clearResponse ? true : changes.length > 0;
      const action = body?.clearResponse ? 'rsvp_cleared' : 'updated';

      const statements: D1PreparedStatement[] = [
        env.DB.prepare(
          `UPDATE guest_list
           SET name = ?, companion_count = ?, joyfully_accept = ?, message = ?, date_responded = ?, date_updated = ?
           WHERE id = ?`,
        ).bind(name, companionCount, joyfully, message, dateResponded, ts, id),
      ];

      if (replaceCompanions) {
        statements.push(env.DB.prepare(`DELETE FROM companion WHERE guest_id = ?`).bind(id));
        for (const c of nextCompanions) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO companion (guest_id, name, date_added, date_updated) VALUES (?, ?, ?, ?)`,
            ).bind(id, c.name, ts, ts),
          );
        }
      }

      if (shouldRecordHistory) {
        const recordedChanges = changes.length
          ? changes
          : [
              {
                field: 'rsvp',
                label: 'RSVP Response',
                oldValue: 'Responded',
                newValue: 'Cleared',
              },
            ];
        statements.push(
          prepareHistoryInsert(env, {
            guestId: id,
            guestName: name,
            action,
            actorType: 'admin',
            actorName: admin.username,
            changes: recordedChanges,
            summary: summarizeHistoryAction(action, changes),
            dateAdded: ts,
          }),
        );
      }

      await env.DB.batch(statements);

      const updated = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(id).first<GuestRow>();
      const companions = await listCompanions(env, id);
      const updateCount = await countGuestUpdates(env, id);
      return withCors(request, json({ guest: serializeGuest(updated!, companions, updateCount) }));
    }

    if (method === 'DELETE') {
      const guest = await env.DB.prepare(`SELECT * FROM guest_list WHERE id = ?`).bind(id).first<GuestRow>();
      if (!guest) return withCors(request, json({ error: 'Guest not found' }, 404));
      const companions = await listCompanions(env, id);
      const ts = nowIso();
      const deletedSnapshot: GuestSnapshot = {
        name: guest.name,
        companionCount: guest.companion_count ?? 0,
        joyfullyAccept: guest.joyfully_accept,
        message: guest.message,
        companions: companions.map((c) => ({ name: c.name })),
      };

      await env.DB.batch([
        env.DB.prepare(`DELETE FROM guest_list WHERE id = ?`).bind(id),
        prepareHistoryInsert(env, {
          guestId: null,
          guestName: guest.name,
          action: 'deleted',
          actorType: 'admin',
          actorName: admin.username,
          changes: buildDeletedChanges(deletedSnapshot),
          dateAdded: ts,
        }),
      ]);

      return withCors(request, json({ ok: true }));
    }
  }

  // Public curated hashtag posts feed
  if (method === 'GET' && path === '/api/hashtag-posts') {
    const { results } = await env.DB.prepare(
      `SELECT * FROM hashtag_post ORDER BY date_added DESC, id DESC LIMIT 40`,
    ).all<HashtagPostRow>();
    return withCors(
      request,
      json({ posts: (results || []).map(serializeHashtagPost) }),
    );
  }

  // Admin hashtag posts CRUD
  if (path === '/api/admin/hashtag-posts') {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);

    if (method === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT * FROM hashtag_post ORDER BY date_added DESC, id DESC LIMIT 100`,
      ).all<HashtagPostRow>();
      return withCors(
        request,
        json({ posts: (results || []).map(serializeHashtagPost) }),
      );
    }

    if (method === 'POST') {
      const body = await readJson<{
        postUrl?: string;
        authorName?: string;
        caption?: string;
        hashtag?: string;
      }>(request);

      const parsed = parseSocialPostInput(body?.postUrl || '');
      if (!parsed) {
        return withCors(
          request,
          json({ error: 'Please paste a valid https:// post, photo, reel, or video URL (or Facebook embed code).' }, 400),
        );
      }

      const authorName = (body?.authorName || '').trim().slice(0, 120) || null;
      const caption = (body?.caption || '').trim().slice(0, 400) || null;
      const rawTag = (body?.hashtag || '#EDWARDmazingDayWithROWIE').trim().slice(0, 80);
      const hashtag = rawTag ? (rawTag.startsWith('#') ? rawTag : `#${rawTag}`) : '#EDWARDmazingDayWithROWIE';
      const ts = nowIso();

      const result = await env.DB.prepare(
        `INSERT INTO hashtag_post (platform, post_url, post_type, author_name, caption, hashtag, date_added)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(parsed.platform, parsed.postUrl, parsed.postType, authorName, caption, hashtag, ts)
        .run();

      const id = Number(result.meta.last_row_id);
      const row = await env.DB.prepare(`SELECT * FROM hashtag_post WHERE id = ?`).bind(id).first<HashtagPostRow>();
      return withCors(request, json({ post: serializeHashtagPost(row!) }, 201));
    }
  }

  if (method === 'DELETE' && /^\/api\/admin\/hashtag-posts\/\d+$/.test(path)) {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);
    const id = Number(path.split('/').pop());
    const existing = await env.DB.prepare(`SELECT id FROM hashtag_post WHERE id = ?`).bind(id).first();
    if (!existing) return withCors(request, json({ error: 'Post not found' }, 404));
    await env.DB.prepare(`DELETE FROM hashtag_post WHERE id = ?`).bind(id).run();
    return withCors(request, json({ ok: true }));
  }

  // Respondents = guests who have date_responded
  if (method === 'GET' && path === '/api/admin/respondents') {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);
    const [respRes, companionRes, updateCountRes] = await Promise.all([
      env.DB.prepare(
        `SELECT * FROM guest_list
         WHERE date_responded IS NOT NULL
         ORDER BY date_responded DESC`,
      ).all<GuestRow>(),
      env.DB.prepare(`SELECT * FROM companion ORDER BY id ASC`).all<CompanionRow>(),
      env.DB.prepare(
        `SELECT guest_id, COUNT(*) AS update_count
         FROM guest_update_history
         WHERE guest_id IS NOT NULL AND action != 'created'
         GROUP BY guest_id`,
      ).all<{ guest_id: number; update_count: number }>(),
    ]);
    const companionsByGuest = groupCompanions(companionRes.results || []);
    const updateCountsByGuest = new Map<number, number>();
    for (const row of updateCountRes.results || []) {
      updateCountsByGuest.set(row.guest_id, Number(row.update_count) || 0);
    }
    const respondents = (respRes.results || []).map((g) =>
      serializeGuest(g, companionsByGuest.get(g.id) || [], updateCountsByGuest.get(g.id) || 0),
    );
    return withCors(request, json({ respondents }));
  }

  // Change admin password (optional convenience)
  if (method === 'POST' && path === '/api/admin/password') {
    const admin = await requireAdmin(env, request);
    if (admin instanceof Response) return withCors(request, admin);
    const body = await readJson<{ currentPassword?: string; newPassword?: string }>(request);
    if (!body?.currentPassword || !body?.newPassword) {
      return withCors(request, json({ error: 'currentPassword and newPassword required' }, 400));
    }
    const user = await env.DB.prepare(
      `SELECT id, password_hash, password_salt FROM admin_user WHERE id = ?`,
    )
      .bind(admin.id)
      .first<{ id: number; password_hash: string; password_salt: string }>();
    if (!user || !(await verifyPassword(body.currentPassword, user.password_hash, user.password_salt))) {
      return withCors(request, json({ error: 'Current password is incorrect' }, 401));
    }
    const next = await hashPassword(body.newPassword);
    await env.DB.prepare(
      `UPDATE admin_user SET password_hash = ?, password_salt = ?, date_updated = ? WHERE id = ?`,
    )
      .bind(next.hash, next.salt, nowIso(), user.id)
      .run();
    return withCors(request, json({ ok: true }));
  }

  return withCors(request, json({ error: 'Not found' }, 404));
}

function serializeHashtagPost(row: HashtagPostRow) {
  return {
    id: row.id,
    platform: row.platform,
    postUrl: row.post_url,
    postType: row.post_type,
    authorName: row.author_name,
    caption: row.caption,
    hashtag: row.hashtag,
    dateAdded: row.date_added,
  };
}

function parseSocialPostInput(
  raw: string,
): { platform: HashtagPostPlatform; postUrl: string; postType: HashtagPostType } | null {
  let candidate = raw.trim();
  if (!candidate) return null;

  // Support pasting a full <iframe src="..."> embed snippet directly from Facebook.
  const srcMatch = candidate.match(/src=["'](https:\/\/[^"']+)["']/i);
  if (srcMatch?.[1]) {
    candidate = srcMatch[1].replace(/&amp;/g, '&');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== 'https:') return null;

  const host = parsedUrl.hostname.toLowerCase();
  let finalUrl = parsedUrl.toString();
  let hintedType: HashtagPostType | null = null;

  // Unwrap Facebook plugin URLs (plugins/video.php or plugins/post.php) to their canonical href.
  if (host.includes('facebook.com') && parsedUrl.pathname.startsWith('/plugins/')) {
    const hrefParam = parsedUrl.searchParams.get('href');
    if (hrefParam) {
      try {
        const inner = new URL(hrefParam);
        if (inner.protocol === 'https:') {
          finalUrl = inner.toString();
          parsedUrl = inner;
          if (parsedUrl.pathname.includes('/reel/')) hintedType = 'reel';
          else if (candidate.includes('/plugins/video.php')) hintedType = 'video';
          else if (candidate.includes('/plugins/post.php')) hintedType = 'post';
        }
      } catch {
        // keep original plugin URL if href wasn't a full URL
      }
    }
  }

  const finalHost = parsedUrl.hostname.toLowerCase();
  const finalPath = parsedUrl.pathname.toLowerCase();

  let platform: HashtagPostPlatform = 'other';
  if (finalHost.includes('facebook.com') || finalHost === 'fb.watch' || finalHost.endsWith('.fb.watch')) {
    platform = 'facebook';
  } else if (finalHost.includes('instagram.com')) {
    platform = 'instagram';
  } else if (finalHost.includes('tiktok.com')) {
    platform = 'tiktok';
  }

  let postType: HashtagPostType = hintedType || 'post';
  if (!hintedType) {
    if (finalPath.includes('/reel/') || finalPath.includes('/reels/')) {
      postType = 'reel';
    } else if (
      finalHost === 'fb.watch' ||
      finalPath.includes('/videos/') ||
      finalPath.includes('/video/') ||
      finalPath.includes('/watch')
    ) {
      postType = 'video';
    } else {
      postType = 'post';
    }
  }

  return {
    platform,
    postUrl: finalUrl.slice(0, 1000),
    postType,
  };
}

function serializeGuest(guest: GuestRow, companions: CompanionRow[], updateCount = 0) {
  return {
    id: guest.id,
    name: guest.name,
    joyfullyAccept: guest.joyfully_accept === null ? null : guest.joyfully_accept === 1,
    message: guest.message,
    companionCount: guest.companion_count ?? 0,
    dateResponded: guest.date_responded,
    dateAdded: guest.date_added,
    dateUpdated: guest.date_updated,
    updateCount,
    companions: companions.map((c) => ({
      id: c.id,
      name: c.name,
      dateAdded: c.date_added,
      dateUpdated: c.date_updated,
    })),
  };
}

function groupCompanions(rows: CompanionRow[]): Map<number, CompanionRow[]> {
  const map = new Map<number, CompanionRow[]>();
  for (const row of rows) {
    const list = map.get(row.guest_id);
    if (list) list.push(row);
    else map.set(row.guest_id, [row]);
  }
  return map;
}

async function listCompanions(env: Env, guestId: number): Promise<CompanionRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT * FROM companion WHERE guest_id = ? ORDER BY id ASC`,
  )
    .bind(guestId)
    .all<CompanionRow>();
  return results || [];
}

async function countGuestUpdates(env: Env, guestId: number): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS cnt FROM guest_update_history WHERE guest_id = ? AND action != 'created'`,
  )
    .bind(guestId)
    .first<{ cnt: number }>();
  return Number(row?.cnt) || 0;
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
  // Never pair credentials with "*"; echo the request origin when present.
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function withCors(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  const cors = corsHeaders(request);
  for (const [k, v] of Object.entries(cors)) headers.set(k, v as string);
  return new Response(response.body, { status: response.status, headers });
}
