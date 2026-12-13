import type { EstimatedCall } from './entur/client';

/** A departure, normalized from an Entur estimated call. */
export type Departure = {
  /** Route key: `${lineId}|${frontText}`; identifies a line in one direction. */
  routeKey: string;
  lineId: string;
  lineCode: string;
  destination: string;
  mode: string;
  colour: string;
  textColour: string;
  /** Expected departure time, epoch ms. */
  time: number;
  realtime: boolean;
  cancelled: boolean;
  hasAlert: boolean;
};

/** A selectable line + direction at a stop, for the property inspector. */
export type RouteOption = {
  key: string;
  lineCode: string;
  destination: string;
  mode: string;
  colour: string;
  textColour: string;
};

/** Fallback colours when a line has no presentation colour. */
const MODE_COLOURS: Record<string, string> = {
  bus: '#E60000',
  coach: '#75A300',
  metro: '#EC700C',
  tram: '#0B91EF',
  rail: '#003087',
  water: '#682C88',
  air: '#463B6E',
};

export function routeKey(lineId: string, destination: string): string {
  return `${lineId}|${destination}`;
}

export function lineIdFromRouteKey(key: string): string {
  return key.split('|')[0];
}

function hex(colour: string | null | undefined): string | undefined {
  return colour && /^[0-9a-f]{6}$/i.test(colour) ? `#${colour}` : undefined;
}

export function normalizeCall(call: EstimatedCall): Departure {
  const line = call.serviceJourney.line;
  const mode = line.transportMode ?? 'bus';
  const destination = call.destinationDisplay?.frontText?.trim() || line.name || '';

  return {
    routeKey: routeKey(line.id, destination),
    lineId: line.id,
    lineCode: line.publicCode || line.name || '?',
    destination,
    mode,
    colour: hex(line.presentation?.colour) ?? MODE_COLOURS[mode] ?? '#555555',
    textColour: hex(line.presentation?.textColour) ?? '#FFFFFF',
    time: Date.parse(call.expectedDepartureTime),
    realtime: call.realtime,
    cancelled: call.cancellation,
    hasAlert: call.situations.length > 0,
  };
}

/**
 * Keeps departures on the selected routes. An empty selection means every route.
 */
export function filterDepartures(
  departures: Departure[],
  routes: string[]
): Departure[] {
  if (!routes.length) {
    return departures;
  }
  const selected = new Set(routes);
  return departures.filter((d) => selected.has(d.routeKey));
}

/**
 * Lists the distinct routes (line + direction) found in the departures.
 */
export function routeOptions(departures: Departure[]): RouteOption[] {
  const byKey = new Map<string, RouteOption>();
  for (const d of departures) {
    if (!byKey.has(d.routeKey)) {
      byKey.set(d.routeKey, {
        key: d.routeKey,
        lineCode: d.lineCode,
        destination: d.destination,
        mode: d.mode,
        colour: d.colour,
        textColour: d.textColour,
      });
    }
  }
  return [...byKey.values()].sort(
    (a, b) =>
      a.lineCode.localeCompare(b.lineCode, 'nb', { numeric: true }) ||
      a.destination.localeCompare(b.destination, 'nb')
  );
}

export type Urgency = 'relaxed' | 'leave' | 'run' | 'neutral';

/** Everything the key renderer needs; no time math happens in the renderer. */
export type KeyView =
  | { kind: 'setup' }
  | { kind: 'loading'; stopName?: string }
  | { kind: 'error'; message: string }
  | { kind: 'empty'; stopName?: string }
  | {
      kind: 'departure';
      lineCode: string;
      colour: string;
      textColour: string;
      destination: string;
      /** Main text, e.g. "7", "now" or "14:05". */
      main: string;
      /** Unit printed after main, e.g. "min"; empty for "now"/clock time. */
      unit: string;
      approximate: boolean;
      realtime: boolean;
      cancelled: boolean;
      hasAlert: boolean;
      /** Bottom bar. */
      footer: string;
      urgency: Urgency;
      /** 1-based position when the user has stepped past the first departure. */
      position?: number;
    };

const MINUTE = 60_000;

/** Whole minutes until `time`, rounded down; never negative. */
export function minutesUntil(time: number, now: number): number {
  return Math.max(0, Math.floor((time - now) / MINUTE));
}

function clock(time: number): string {
  return new Date(time).toLocaleTimeString('nb-NO', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Oslo',
  });
}

/** Short relative time used in the footer, e.g. "12" or "14:05". */
function shortTime(time: number, now: number): string {
  const m = minutesUntil(time, now);
  return m < 1 ? 'now' : m >= 60 ? clock(time) : String(m);
}

/**
 * Departures still worth showing, soonest first.
 *
 * With a walk time, departures that can no longer be reached, even running
 * (one minute of slack), are dropped. Without one, those already gone are.
 */
export function upcomingDepartures(
  departures: Departure[],
  now: number,
  walkMinutes: number
): Departure[] {
  const cutoff = walkMinutes > 0 ? now + Math.max(0, walkMinutes - 1) * MINUTE : now;
  return departures.filter((d) => d.time >= cutoff).sort((a, b) => a.time - b.time);
}

/** Minutes until you have to leave for `departure`; negative when late. */
function leaveIn(departure: Departure, now: number, walkMinutes: number): number {
  return Math.floor((departure.time - now) / MINUTE) - walkMinutes;
}

/** How urgent a departure is; `neutral` when no walk time is set. */
export function urgencyFor(departure: Departure, now: number, walkMinutes: number): Urgency {
  if (departure.cancelled) {
    return 'run';
  }
  if (walkMinutes <= 0) {
    return 'neutral';
  }
  const left = leaveIn(departure, now, walkMinutes);
  return left < 0 ? 'run' : left <= 2 ? 'leave' : 'relaxed';
}

/** Countdown text: "now", minutes with unit "min", or a clock time an hour or more away. */
export function countdown(time: number, now: number): { main: string; unit: string } {
  const minutes = minutesUntil(time, now);
  if (minutes < 1) {
    return { main: 'now', unit: '' };
  }
  if (minutes >= 60) {
    return { main: clock(time), unit: '' };
  }
  return { main: String(minutes), unit: 'min' };
}

/**
 * Picks which departure to show on a key and how urgent it is.
 *
 * @param departures Departures on the selected routes, in any order.
 * @param now Current time, epoch ms.
 * @param walkMinutes Time it takes to reach the stop; 0 disables the leave-now hint.
 * @param offset How many departures to skip (key presses step through them).
 */
export function buildKeyView(
  departures: Departure[],
  now: number,
  walkMinutes: number,
  offset = 0
): KeyView {
  const upcoming = upcomingDepartures(departures, now, walkMinutes);
  if (!upcoming.length) {
    return { kind: 'empty' };
  }

  const index = offset % upcoming.length;
  const current = upcoming[index];
  const following = upcoming.slice(index + 1).filter((d) => !d.cancelled);
  const urgency = urgencyFor(current, now, walkMinutes);

  let footer = following.length
    ? `then ${following
        .slice(0, 2)
        .map((d) => shortTime(d.time, now))
        .join(' · ')}`
    : '';

  if (current.cancelled) {
    footer = following.length
      ? `next ${shortTime(following[0].time, now)}${minutesUntil(following[0].time, now) >= 60 ? '' : ' min'}`
      : 'cancelled';
  } else if (urgency === 'run') {
    footer = 'RUN!';
  } else if (urgency === 'leave') {
    footer = 'LEAVE NOW';
  } else if (urgency === 'relaxed') {
    const left = leaveIn(current, now, walkMinutes);
    footer = left >= 60 ? `leave ${clock(current.time - walkMinutes * MINUTE)}` : `leave in ${left} min`;
  }

  return {
    kind: 'departure',
    lineCode: current.lineCode,
    colour: current.colour,
    textColour: current.textColour,
    destination: current.cancelled ? 'Cancelled' : current.destination,
    ...countdown(current.time, now),
    approximate: !current.realtime,
    realtime: current.realtime,
    cancelled: current.cancelled,
    hasAlert: current.hasAlert,
    footer,
    urgency,
    position: index > 0 ? index + 1 : undefined,
  };
}

/** One row on the dial's departure list. */
export type DialRow = {
  lineCode: string;
  colour: string;
  textColour: string;
  destination: string;
  main: string;
  unit: string;
  approximate: boolean;
  cancelled: boolean;
  hasAlert: boolean;
  urgency: Urgency;
};

export type DialView =
  | Exclude<KeyView, { kind: 'departure' }>
  | {
      kind: 'list';
      title: string;
      rows: DialRow[];
      /** 1-based index of the first row, and how many departures there are. */
      first: number;
      total: number;
    };

/** Rows the dial's list shows at once. */
export const DIAL_ROWS = 3;

/**
 * Builds the dial's list of departures, starting `offset` rows down.
 */
export function buildDialList(
  departures: Departure[],
  now: number,
  walkMinutes: number,
  offset: number,
  title: string
): DialView {
  const upcoming = upcomingDepartures(departures, now, walkMinutes);
  if (!upcoming.length) {
    return { kind: 'empty', stopName: title };
  }

  const start = Math.min(Math.max(0, offset), Math.max(0, upcoming.length - DIAL_ROWS));
  const rows = upcoming.slice(start, start + DIAL_ROWS).map((d) => ({
    lineCode: d.lineCode,
    colour: d.colour,
    textColour: d.textColour,
    destination: d.destination,
    ...countdown(d.time, now),
    approximate: !d.realtime,
    cancelled: d.cancelled,
    hasAlert: d.hasAlert,
    urgency: urgencyFor(d, now, walkMinutes),
  }));

  return { kind: 'list', title, rows, first: start + 1, total: upcoming.length };
}

/** Cached departures are shown through an outage until they are this old. */
const STALE_AFTER_MS = 15 * MINUTE;

/** What a key or dial knows about the departures from its stop. */
export type Feed = {
  departures: Departure[];
  /** When the last request finished, whether or not it succeeded; 0 before the first. */
  fetchedAt: number;
  /** When departures were last fetched successfully; 0 if never. */
  updatedAt: number;
  /** Why the last request failed; unset once one succeeds. */
  error?: string;
};

/**
 * Picks what a key or dial shows for a stop.
 *
 * Through a short outage it keeps counting down the cached departures. Once
 * they are more than 15 minutes old, or none are left, it shows the error:
 * an outage must not look like "no trips", which only fresh data can say.
 */
export function buildView(
  feed: Feed,
  now: number,
  options: { stopName?: string; walkMinutes: number; offset: number; dialList: boolean }
): KeyView | DialView {
  const error = feed.error ? { kind: 'error' as const, message: feed.error } : undefined;
  if (error && now - feed.updatedAt > STALE_AFTER_MS) {
    return error;
  }
  if (!feed.fetchedAt) {
    return { kind: 'loading', stopName: options.stopName };
  }

  const { stopName, walkMinutes, offset } = options;
  const view = options.dialList
    ? buildDialList(feed.departures, now, walkMinutes, offset, stopName ?? '')
    : buildKeyView(feed.departures, now, walkMinutes, offset);
  if (view.kind === 'empty') {
    return error ?? { kind: 'empty', stopName };
  }
  return view;
}

/**
 * Whether a key press can step to another departure: the key shows one, and
 * another is coming. Otherwise ("No data", "No trips", one left) it refreshes.
 */
export function canStep(feed: Feed, now: number, walkMinutes: number): boolean {
  const view = buildView(feed, now, { walkMinutes, offset: 0, dialList: false });
  return view.kind === 'departure' && upcomingDepartures(feed.departures, now, walkMinutes).length > 1;
}
