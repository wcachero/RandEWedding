export type CountdownPhase =
  | 'upcoming'
  | 'tomorrow'
  | 'wedding_day'
  | 'seating'
  | 'ceremony'
  | 'reception'
  | 'married';

export interface WeddingCountdown {
  readonly phase: CountdownPhase;
  readonly statusBadge: string;
  readonly heading: string;
  readonly subtitle: string;
  readonly showTimer: boolean;
  readonly showDays: boolean;
  readonly isLive: boolean;
  readonly days: number;
  readonly hours: number;
  readonly minutes: number;
  readonly seconds: number;
  readonly afterTitle?: string;
  readonly afterLead?: string;
  readonly afterCtaLabel?: string;
  readonly afterCtaSection?: string;
  readonly passed: boolean;
}

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** Returns true once the current instant is past the RSVP deadline ISO cutoff. */
export function isRsvpDeadlinePassed(nowMs: number, deadlineIso: string): boolean {
  const cutoff = Date.parse(deadlineIso);
  return Number.isFinite(cutoff) && nowMs > cutoff;
}

/**
 * Computes the live countdown and editorial status for the wedding invitation.
 * All phase boundaries are anchored to the ISO timestamp's date & timezone offset
 * (e.g. `2026-12-05T10:00:00+08:00`) so guests worldwide see accurate Philippine Time phases.
 */
export function computeWeddingCountdown(nowMs: number, dateIso: string): WeddingCountdown {
  const ceremonyStartMs = Date.parse(dateIso);
  const match = /^(\d{4}-\d{2}-\d{2})T.*([+-]\d{2}:\d{2}|Z)$/.exec(dateIso);
  const weddingDayStartMs = match
    ? Date.parse(`${match[1]}T00:00:00${match[2]}`)
    : ceremonyStartMs - 10 * HOUR_MS;

  const tomorrowStartMs = weddingDayStartMs - DAY_MS;
  const seatingStartMs = ceremonyStartMs - 30 * MINUTE_MS; // 9:30 AM
  const receptionStartMs = ceremonyStartMs + 90 * MINUTE_MS; // 11:30 AM
  const marriedStartMs = ceremonyStartMs + 7 * HOUR_MS; // 5:00 PM

  const diff = ceremonyStartMs - nowMs;

  if (diff > 0) {
    const totalSeconds = Math.floor(diff / 1000);
    const days = Math.floor(totalSeconds / 86_400);
    const hours = Math.floor((totalSeconds % 86_400) / 3_600);
    const minutes = Math.floor((totalSeconds % 3_600) / 60);
    const seconds = totalSeconds % 60;

    if (nowMs >= seatingStartMs) {
      return {
        phase: 'seating',
        statusBadge: 'This Is the Day · Now Seating',
        heading: 'Almost Time',
        subtitle: 'Guests are now being seated · Holy Mass begins at 10:00 AM',
        showTimer: true,
        showDays: false,
        isLive: true,
        days: 0,
        hours,
        minutes,
        seconds,
        passed: false,
      };
    }

    if (nowMs >= weddingDayStartMs) {
      return {
        phase: 'wedding_day',
        statusBadge: 'This Is the Day',
        heading: 'Until we say I do',
        subtitle: 'Ceremony begins at 10:00 AM · Guests seated by 9:30 AM',
        showTimer: true,
        showDays: false,
        isLive: true,
        days: 0,
        hours,
        minutes,
        seconds,
        passed: false,
      };
    }

    if (nowMs >= tomorrowStartMs) {
      return {
        phase: 'tomorrow',
        statusBadge: 'Tomorrow Is the Day',
        heading: 'Until we say I do',
        subtitle: 'Ceremony begins tomorrow at 10:00 AM',
        showTimer: true,
        showDays: days > 0,
        isLive: false,
        days,
        hours,
        minutes,
        seconds,
        passed: false,
      };
    }

    return {
      phase: 'upcoming',
      statusBadge: 'Counting Down',
      heading: 'Until we say I do',
      subtitle: 'Saturday, December 5, 2026 · Ceremony at 10:00 AM',
      showTimer: true,
      showDays: true,
      isLive: false,
      days,
      hours,
      minutes,
      seconds,
      passed: false,
    };
  }

  if (nowMs < receptionStartMs) {
    return {
      phase: 'ceremony',
      statusBadge: 'This Is the Day · Ceremony in Progress',
      heading: 'This Is the Day',
      subtitle: 'Nuestra Señora delos Remedios Parish · San Pablo City',
      showTimer: false,
      showDays: false,
      isLive: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      afterTitle: 'The Ceremony Has Begun',
      afterLead:
        "Edward & Rowie are exchanging their vows. Reception lunch will follow at Don Alberto's Pavilion.",
      afterCtaLabel: 'View day schedule',
      afterCtaSection: 'day',
      passed: true,
    };
  }

  if (nowMs < marriedStartMs) {
    return {
      phase: 'reception',
      statusBadge: 'This Is the Day · Reception',
      heading: 'Just Married',
      subtitle: "Don Alberto's Pavilion · San Pablo City",
      showTimer: false,
      showDays: false,
      isLive: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      afterTitle: 'Celebrating Together',
      afterLead:
        "Thank you for witnessing our vows. Join us as we celebrate over lunch at Don Alberto's Pavilion.",
      afterCtaLabel: 'View reception venue',
      afterCtaSection: 'venue',
      passed: true,
    };
  }

  return {
    phase: 'married',
    statusBadge: 'Forever Begins',
    heading: 'Happily Married',
    subtitle: 'December 5, 2026',
    showTimer: false,
    showDays: false,
    isLive: false,
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    afterTitle: 'Thank You for Celebrating With Us',
    afterLead: 'Your love, prayers, and presence made our wedding day truly unforgettable.',
    afterCtaLabel: 'See our moments',
    afterCtaSection: 'moments',
    passed: true,
  };
}
