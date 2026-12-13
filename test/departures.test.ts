import { describe, expect, it } from 'vitest';

import {
  buildDialList,
  buildKeyView,
  buildView,
  canStep,
  type Departure,
  type Feed,
  filterDepartures,
  minutesUntil,
  normalizeCall,
  routeOptions,
} from '../src/departures';
import type { EstimatedCall } from '../src/entur/client';

const NOW = Date.parse('2026-11-16T12:00:00+01:00');
const MIN = 60_000;

function dep(minutes: number, overrides: Partial<Departure> = {}): Departure {
  return {
    routeKey: 'RUT:Line:31|Snarøya',
    lineId: 'RUT:Line:31',
    lineCode: '31',
    destination: 'Snarøya',
    mode: 'bus',
    colour: '#E60000',
    textColour: '#FFFFFF',
    time: NOW + minutes * MIN,
    realtime: true,
    cancelled: false,
    hasAlert: false,
    ...overrides,
  };
}

function call(overrides: Partial<EstimatedCall> = {}): EstimatedCall {
  return {
    realtime: true,
    cancellation: false,
    expectedDepartureTime: '2026-11-16T12:07:30+01:00',
    aimedDepartureTime: '2026-11-16T12:05:00+01:00',
    destinationDisplay: { frontText: 'Oslo bussterminal' },
    serviceJourney: {
      line: {
        id: 'RUT:Line:515',
        publicCode: '515',
        name: 'Ski - Oslo',
        transportMode: 'bus',
        presentation: { colour: '76A300', textColour: 'FFFFFF' },
      },
    },
    situations: [],
    ...overrides,
  };
}

describe('normalizeCall', () => {
  it('maps an Entur call to a departure', () => {
    expect(normalizeCall(call())).toEqual({
      routeKey: 'RUT:Line:515|Oslo bussterminal',
      lineId: 'RUT:Line:515',
      lineCode: '515',
      destination: 'Oslo bussterminal',
      mode: 'bus',
      colour: '#76A300',
      textColour: '#FFFFFF',
      time: Date.parse('2026-11-16T12:07:30+01:00'),
      realtime: true,
      cancelled: false,
      hasAlert: false,
    });
  });

  it('falls back to a mode colour when the line has none', () => {
    const tram = call({
      serviceJourney: {
        line: {
          id: 'RUT:Line:12',
          publicCode: '12',
          name: null,
          transportMode: 'tram',
          presentation: null,
        },
      },
    });
    expect(normalizeCall(tram).colour).toBe('#0B91EF');
  });

  it('flags alerts and cancellations', () => {
    const d = normalizeCall(
      call({ cancellation: true, situations: [{ summary: [{ value: 'Delays', language: 'en' }] }] })
    );
    expect(d.cancelled).toBe(true);
    expect(d.hasAlert).toBe(true);
  });
});

describe('filterDepartures / routeOptions', () => {
  const all = [
    dep(3),
    dep(5, { routeKey: 'RUT:Line:31|Fornebu', destination: 'Fornebu' }),
    dep(8, { routeKey: 'RUT:Line:3|Kolsås', lineId: 'RUT:Line:3', lineCode: '3', destination: 'Kolsås' }),
  ];

  it('keeps everything when no route is selected', () => {
    expect(filterDepartures(all, [])).toHaveLength(3);
  });

  it('keeps only the selected line + direction', () => {
    const kept = filterDepartures(all, ['RUT:Line:31|Fornebu']);
    expect(kept.map((d) => d.destination)).toEqual(['Fornebu']);
  });

  it('lists distinct routes, sorted by line number then destination', () => {
    const options = routeOptions([...all, dep(20)]);
    expect(options.map((o) => `${o.lineCode} ${o.destination}`)).toEqual([
      '3 Kolsås',
      '31 Fornebu',
      '31 Snarøya',
    ]);
  });
});

describe('minutesUntil', () => {
  it('rounds down and never goes negative', () => {
    expect(minutesUntil(NOW + 7.9 * MIN, NOW)).toBe(7);
    expect(minutesUntil(NOW - 2 * MIN, NOW)).toBe(0);
  });
});

describe('buildKeyView', () => {
  it('shows minutes to the next departure and the two after it', () => {
    const view = buildKeyView([dep(23), dep(7), dep(15)], NOW, 0);
    expect(view).toMatchObject({
      kind: 'departure',
      main: '7',
      unit: 'min',
      footer: 'then 15 · 23',
      urgency: 'neutral',
    });
  });

  it('says "now" in the footer for departures under a minute away', () => {
    expect(buildKeyView([dep(0.2), dep(0.6), dep(3)], NOW, 0)).toMatchObject({ footer: 'then now · 3' });
  });

  it('skips departures that have already left', () => {
    const view = buildKeyView([dep(-1), dep(4)], NOW, 0);
    expect(view).toMatchObject({ main: '4' });
  });

  it('says "now" under one minute', () => {
    expect(buildKeyView([dep(0.5)], NOW, 0)).toMatchObject({ main: 'now', unit: '' });
  });

  it('shows clock time an hour or more away', () => {
    expect(buildKeyView([dep(90)], NOW, 0)).toMatchObject({ main: '13:30', unit: '' });
  });

  it('marks timetable-only data as approximate', () => {
    expect(buildKeyView([dep(9, { realtime: false })], NOW, 0)).toMatchObject({
      approximate: true,
      realtime: false,
    });
  });

  it('returns empty when nothing is left', () => {
    expect(buildKeyView([], NOW, 0)).toEqual({ kind: 'empty' });
    expect(buildKeyView([dep(-5)], NOW, 0)).toEqual({ kind: 'empty' });
  });

  describe('with a walk time of 5 minutes', () => {
    it('is relaxed with time to spare', () => {
      expect(buildKeyView([dep(12)], NOW, 5)).toMatchObject({
        urgency: 'relaxed',
        footer: 'leave in 7 min',
      });
    });

    it('says leave now within two minutes of leaving', () => {
      expect(buildKeyView([dep(7)], NOW, 5)).toMatchObject({ urgency: 'leave', footer: 'LEAVE NOW' });
      expect(buildKeyView([dep(5)], NOW, 5)).toMatchObject({ urgency: 'leave' });
    });

    it('says run when you are a minute late', () => {
      expect(buildKeyView([dep(4.5)], NOW, 5)).toMatchObject({ urgency: 'run', footer: 'RUN!' });
    });

    it('skips departures you cannot reach', () => {
      expect(buildKeyView([dep(2), dep(14)], NOW, 5)).toMatchObject({ main: '14' });
    });
  });

  it('shows a cancelled departure with the next one in the footer', () => {
    const view = buildKeyView([dep(6, { cancelled: true }), dep(15)], NOW, 0);
    expect(view).toMatchObject({
      destination: 'Cancelled',
      cancelled: true,
      urgency: 'run',
      footer: 'next 15 min',
    });
  });

  it('steps through departures with an offset and wraps around', () => {
    const list = [dep(3), dep(10), dep(20)];
    expect(buildKeyView(list, NOW, 0, 1)).toMatchObject({ main: '10', position: 2, footer: 'then 20' });
    expect(buildKeyView(list, NOW, 0, 3)).toMatchObject({ main: '3', position: undefined });
  });
});

describe('buildDialList', () => {
  const list = [dep(2), dep(9), dep(16), dep(30), dep(45)];

  it('shows the first three departures with countdowns', () => {
    const view = buildDialList(list, NOW, 0, 0, 'Jar');
    expect(view).toMatchObject({ kind: 'list', title: 'Jar', first: 1, total: 5 });
    if (view.kind !== 'list') throw new Error('expected list');
    expect(view.rows.map((r) => r.main)).toEqual(['2', '9', '16']);
  });

  it('scrolls with the offset but never past the last full page', () => {
    const scrolled = buildDialList(list, NOW, 0, 1, 'Jar');
    const clamped = buildDialList(list, NOW, 0, 99, 'Jar');
    expect(scrolled).toMatchObject({ first: 2 });
    expect(clamped).toMatchObject({ first: 3 });
    if (clamped.kind !== 'list') throw new Error('expected list');
    expect(clamped.rows.map((r) => r.main)).toEqual(['16', '30', '45']);
  });

  it('colours each row by urgency when a walk time is set', () => {
    const view = buildDialList([dep(4.5), dep(7), dep(20)], NOW, 5, 0, 'Jar');
    if (view.kind !== 'list') throw new Error('expected list');
    expect(view.rows.map((r) => r.urgency)).toEqual(['run', 'leave', 'relaxed']);
  });

  it('returns empty with the stop name when nothing is left', () => {
    expect(buildDialList([], NOW, 0, 0, 'Jar')).toEqual({ kind: 'empty', stopName: 'Jar' });
  });
});

describe('buildView', () => {
  const key = { stopName: 'Jar', walkMinutes: 0, offset: 0, dialList: false };
  const dial = { ...key, dialList: true };
  const fresh: Feed = { departures: [dep(5), dep(12)], fetchedAt: NOW, updatedAt: NOW };

  it('is loading until the first request finishes', () => {
    expect(buildView({ departures: [], fetchedAt: 0, updatedAt: 0 }, NOW, key)).toEqual({
      kind: 'loading',
      stopName: 'Jar',
    });
  });

  it('shows the next departure on a key and the list on a dial', () => {
    expect(buildView(fresh, NOW, key)).toMatchObject({ kind: 'departure', main: '5' });
    expect(buildView(fresh, NOW, dial)).toMatchObject({ kind: 'list', title: 'Jar' });
  });

  it('says "no trips" when fresh data has none', () => {
    expect(buildView({ ...fresh, departures: [] }, NOW, key)).toEqual({ kind: 'empty', stopName: 'Jar' });
  });

  it('shows the error when the first request fails', () => {
    const feed: Feed = { departures: [], fetchedAt: NOW, updatedAt: 0, error: 'fetch failed' };
    expect(buildView(feed, NOW, key)).toEqual({ kind: 'error', message: 'fetch failed' });
  });

  describe('during an outage', () => {
    // Data fetched at NOW; every request since has failed, the last one just now.
    const at = (minutes: number) => NOW + minutes * MIN;
    const outage = (minutes: number, departures = fresh.departures): Feed => ({
      departures,
      fetchedAt: at(minutes),
      updatedAt: NOW,
      error: 'fetch failed',
    });
    const error = { kind: 'error', message: 'fetch failed' };

    it('keeps counting down the cached departures', () => {
      expect(buildView(outage(2), at(2), key)).toMatchObject({ kind: 'departure', main: '3' });
    });

    it('shows the error, not "no trips", once the cached departures have left', () => {
      expect(buildView(outage(13), at(13), key)).toEqual(error);
      expect(buildView(outage(13), at(13), dial)).toEqual(error);
    });

    it('shows the error once the data is over 15 minutes old', () => {
      expect(buildView(outage(16, [dep(5), dep(40)]), at(16), key)).toEqual(error);
    });
  });
});

describe('canStep', () => {
  const feed: Feed = { departures: [dep(5), dep(12)], fetchedAt: NOW, updatedAt: NOW };

  it('steps when the key shows a departure and another is coming', () => {
    expect(canStep(feed, NOW, 0)).toBe(true);
  });

  it('does not step with only one departure left', () => {
    expect(canStep(feed, NOW + 6 * MIN, 0)).toBe(false);
  });

  it('does not step while loading', () => {
    expect(canStep({ departures: [], fetchedAt: 0, updatedAt: 0 }, NOW, 0)).toBe(false);
  });

  it('does not step when an outage shows "No data", though departures are cached', () => {
    const outage: Feed = { ...feed, fetchedAt: NOW + 13 * MIN, error: 'fetch failed' };
    expect(canStep(outage, NOW + 13 * MIN, 0)).toBe(false);
  });
});
