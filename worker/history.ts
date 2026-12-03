import type {
  Env,
  GuestUpdateHistoryRow,
  HistoryAction,
  HistoryActorType,
  HistoryChange,
} from './types';

export interface GuestSnapshot {
  name: string;
  companionCount: number;
  joyfullyAccept: number | null;
  message: string | null;
  companions: Array<{ name: string | null }>;
}

export interface HistoryEntryInput {
  guestId: number | null;
  guestName: string;
  action: HistoryAction;
  actorType: HistoryActorType;
  actorName: string;
  changes: HistoryChange[];
  summary?: string;
  dateAdded: string;
}

export function formatRsvpStatus(value: number | null): string {
  if (value === 1) return 'Accepting';
  if (value === 0) return 'Declining';
  return 'Awaiting';
}

export function formatCompanionAllowance(count: number): string {
  const safe = Math.max(0, count);
  if (safe === 0) return '0 (1 guest total)';
  return `${safe} (${safe + 1} guests total)`;
}

export function formatCompanionNames(companions: Array<{ name: string | null }>): string | null {
  if (!companions.length) return null;
  const cleaned = companions.map((c) => (c.name || '').trim());
  const namedCount = cleaned.filter(Boolean).length;
  if (namedCount === 0) {
    return companions.length === 1 ? '1 unnamed companion' : `${companions.length} unnamed companions`;
  }
  return cleaned.map((name) => name || 'Unnamed companion').join(', ');
}

function normalizeMessage(value: string | null | undefined): string | null {
  const trimmed = (value || '').trim();
  return trimmed ? trimmed : null;
}

export function diffGuestSnapshots(before: GuestSnapshot, after: GuestSnapshot): HistoryChange[] {
  const changes: HistoryChange[] = [];

  if (before.name !== after.name) {
    changes.push({
      field: 'name',
      label: 'Guest Name',
      oldValue: before.name,
      newValue: after.name,
    });
  }

  if (Math.max(0, before.companionCount) !== Math.max(0, after.companionCount)) {
    changes.push({
      field: 'companionCount',
      label: 'Companions Allowed',
      oldValue: formatCompanionAllowance(before.companionCount),
      newValue: formatCompanionAllowance(after.companionCount),
    });
  }

  if (before.joyfullyAccept !== after.joyfullyAccept) {
    changes.push({
      field: 'joyfullyAccept',
      label: 'RSVP Status',
      oldValue: formatRsvpStatus(before.joyfullyAccept),
      newValue: formatRsvpStatus(after.joyfullyAccept),
    });
  }

  const oldCompanions = formatCompanionNames(before.companions);
  const newCompanions = formatCompanionNames(after.companions);
  if (oldCompanions !== newCompanions) {
    changes.push({
      field: 'companions',
      label: 'Companion Names',
      oldValue: oldCompanions,
      newValue: newCompanions,
    });
  }

  const oldMessage = normalizeMessage(before.message);
  const newMessage = normalizeMessage(after.message);
  if (oldMessage !== newMessage) {
    changes.push({
      field: 'message',
      label: 'Message',
      oldValue: oldMessage,
      newValue: newMessage,
    });
  }

  return changes;
}

export function buildCreatedChanges(snapshot: GuestSnapshot): HistoryChange[] {
  return [
    {
      field: 'name',
      label: 'Guest Name',
      oldValue: null,
      newValue: snapshot.name,
    },
    {
      field: 'companionCount',
      label: 'Companions Allowed',
      oldValue: null,
      newValue: formatCompanionAllowance(snapshot.companionCount),
    },
    {
      field: 'joyfullyAccept',
      label: 'RSVP Status',
      oldValue: null,
      newValue: formatRsvpStatus(snapshot.joyfullyAccept),
    },
  ];
}

export function buildDeletedChanges(snapshot: GuestSnapshot): HistoryChange[] {
  const changes: HistoryChange[] = [
    {
      field: 'name',
      label: 'Guest Name',
      oldValue: snapshot.name,
      newValue: null,
    },
    {
      field: 'companionCount',
      label: 'Companions Allowed',
      oldValue: formatCompanionAllowance(snapshot.companionCount),
      newValue: null,
    },
    {
      field: 'joyfullyAccept',
      label: 'RSVP Status',
      oldValue: formatRsvpStatus(snapshot.joyfullyAccept),
      newValue: null,
    },
  ];

  const companions = formatCompanionNames(snapshot.companions);
  if (companions) {
    changes.push({
      field: 'companions',
      label: 'Companion Names',
      oldValue: companions,
      newValue: null,
    });
  }

  const message = normalizeMessage(snapshot.message);
  if (message) {
    changes.push({
      field: 'message',
      label: 'Message',
      oldValue: message,
      newValue: null,
    });
  }

  return changes;
}

export function summarizeHistoryAction(
  action: HistoryAction,
  changes: HistoryChange[],
  statusAfter?: number | null,
): string {
  switch (action) {
    case 'created':
      return 'Added guest to invite list';
    case 'deleted':
      return 'Removed guest from invite list';
    case 'rsvp_cleared':
      return 'Cleared RSVP response back to Awaiting';
    case 'rsvp_submitted':
      return `Submitted RSVP (${formatRsvpStatus(statusAfter ?? null)})`;
    case 'rsvp_updated': {
      if (!changes.length) return 'Re-confirmed RSVP with no changes';
      return `Updated RSVP: ${changes.map((c) => c.label).join(', ')}`;
    }
    case 'updated': {
      if (!changes.length) return 'Updated guest record';
      return `Updated ${changes.map((c) => c.label).join(', ')}`;
    }
  }
}

export function prepareHistoryInsert(env: Env, entry: HistoryEntryInput): D1PreparedStatement {
  const summary = entry.summary ?? summarizeHistoryAction(entry.action, entry.changes);
  return env.DB.prepare(
    `INSERT INTO guest_update_history
      (guest_id, guest_name, action, actor_type, actor_name, changes_json, summary, date_added)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    entry.guestId,
    entry.guestName,
    entry.action,
    entry.actorType,
    entry.actorName,
    JSON.stringify(entry.changes),
    summary,
    entry.dateAdded,
  );
}

export function serializeHistoryRow(row: GuestUpdateHistoryRow) {
  let changes: HistoryChange[] = [];
  try {
    const parsed = JSON.parse(row.changes_json);
    if (Array.isArray(parsed)) {
      changes = parsed.filter(
        (item): item is HistoryChange =>
          item && typeof item === 'object' && typeof item.label === 'string',
      );
    }
  } catch {
    changes = [];
  }

  return {
    id: row.id,
    guestId: row.guest_id,
    guestName: row.guest_name,
    action: row.action,
    actorType: row.actor_type,
    actorName: row.actor_name,
    summary: row.summary,
    changes,
    dateAdded: row.date_added,
  };
}
