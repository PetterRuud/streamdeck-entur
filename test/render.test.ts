import { describe, expect, it } from 'vitest';

import type { KeyView } from '../src/departures';
import { fit, renderDial, renderKey } from '../src/render';

function decode(url: string): string {
  const prefix = 'data:image/svg+xml;charset=utf8,';
  expect(url.startsWith(prefix)).toBe(true);
  return decodeURIComponent(url.slice(prefix.length));
}

const base: Extract<KeyView, { kind: 'departure' }> = {
  kind: 'departure',
  lineCode: '31',
  colour: '#E60000',
  textColour: '#FFFFFF',
  destination: 'Snarøya',
  main: '7',
  unit: 'min',
  approximate: false,
  realtime: true,
  cancelled: false,
  hasAlert: false,
  footer: 'then 15 · 23',
  urgency: 'neutral',
};

describe('renderKey', () => {
  it('renders a 144px SVG with line, countdown, destination and footer', () => {
    const svg = decode(renderKey(base));
    expect(svg).toContain('width="144" height="144"');
    expect(svg).toContain('>31<');
    expect(svg).toContain('>7<');
    expect(svg).toContain('>min<');
    expect(svg).toContain('>Snarøya<');
    expect(svg).toContain('>then 15 · 23<');
  });

  it('colours the footer by urgency', () => {
    expect(decode(renderKey({ ...base, urgency: 'leave', footer: 'LEAVE NOW' }))).toContain('#E09A00');
    expect(decode(renderKey({ ...base, urgency: 'run', footer: 'RUN!' }))).toContain('#B3261E');
  });

  it('prefixes timetable-only times with "ca"', () => {
    expect(decode(renderKey({ ...base, approximate: true, realtime: false }))).toContain('ca ');
  });

  it('escapes text from the API', () => {
    const svg = decode(renderKey({ ...base, destination: 'A & <B>' }));
    expect(svg).toContain('A &amp; &lt;B&gt;');
    expect(svg).not.toContain('<B>');
  });

  it('renders the non-departure states', () => {
    expect(decode(renderKey({ kind: 'setup' }))).toContain('Set stop');
    expect(decode(renderKey({ kind: 'error', message: 'offline' }))).toContain('No data');
    expect(decode(renderKey({ kind: 'empty', stopName: 'Jar' }))).toContain('No trips');
  });
});

describe('fit', () => {
  it('truncates long text with an ellipsis', () => {
    expect(fit('Oslo bussterminal', 10)).toBe('Oslo buss…');
    expect(fit('Jar', 10)).toBe('Jar');
  });
});

describe('renderDial', () => {
  function decodeDial(url: string): string {
    const prefix = 'data:image/svg+xml;base64,';
    expect(url.startsWith(prefix)).toBe(true);
    return Buffer.from(url.slice(prefix.length), 'base64').toString('utf8');
  }

  const row = {
    lineCode: '31',
    colour: '#E60000',
    textColour: '#FFFFFF',
    destination: 'Snarøya',
    main: '7',
    unit: 'min',
    approximate: false,
    cancelled: false,
    hasAlert: false,
    urgency: 'neutral' as const,
  };

  it('renders a 200×100 list with a row per departure and a scroll position', () => {
    const svg = decodeDial(
      renderDial({
        kind: 'list',
        title: 'Jar, Bærum',
        rows: [row, { ...row, main: '15' }, { ...row, main: '23', urgency: 'leave' }],
        first: 1,
        total: 8,
      })
    );
    expect(svg).toContain('width="200" height="100"');
    expect(svg).toContain('>Jar, Bærum<');
    expect(svg).toContain('1–3/8');
    expect(svg.match(/>Snarøya</g)).toHaveLength(3);
    expect(svg).toContain('#FFB020');
  });

  it('marks cancelled rows', () => {
    const svg = decodeDial(
      renderDial({ kind: 'list', title: 'Jar', rows: [{ ...row, cancelled: true }], first: 1, total: 1 })
    );
    expect(svg).toContain('>Cancelled<');
    expect(svg).toContain('line-through');
  });

  it('renders the single-countdown view from a key view', () => {
    const svg = decodeDial(renderDial(base));
    expect(svg).toContain('width="200" height="100"');
    expect(svg).toContain('>7<');
    expect(svg).toContain('>then 15 · 23<');
  });

  it('renders the message states', () => {
    expect(decodeDial(renderDial({ kind: 'setup' }))).toContain('Set stop');
  });
});
