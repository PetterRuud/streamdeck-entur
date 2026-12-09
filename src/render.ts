import type { DialRow, DialView, KeyView, Urgency } from './departures';

/**
 * Draws a 144×144 key image as an SVG data URL.
 */

const SIZE = 144;
const FONT = 'Arial, Helvetica, sans-serif';
const BACKGROUND = '#111418';

const FOOTER_COLOURS: Record<Urgency, { bg: string; fg: string }> = {
  relaxed: { bg: '#1F7A3F', fg: '#FFFFFF' },
  leave: { bg: '#E09A00', fg: '#111111' },
  run: { bg: '#B3261E', fg: '#FFFFFF' },
  neutral: { bg: '#2A2F36', fg: '#E6E6E6' },
};

function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Truncates to `max` characters with an ellipsis. */
export function fit(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function svg(body: string): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${BACKGROUND}"/>${body}</svg>`;
  return `data:image/svg+xml;charset=utf8,${encodeURIComponent(doc)}`;
}

/** Dial touch-screen canvas, as a base64 SVG data URL (what layout pixmaps accept). */
function dialSvg(body: string): string {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${DIAL_W}" height="${DIAL_H}" viewBox="0 0 ${DIAL_W} ${DIAL_H}"><rect width="${DIAL_W}" height="${DIAL_H}" fill="${BACKGROUND}"/>${body}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(doc, 'utf8').toString('base64')}`;
}

const DIAL_W = 200;
const DIAL_H = 100;

/** Countdown colour on the dial list, by urgency. */
const TIME_COLOURS: Record<Urgency, string> = {
  relaxed: '#3DDC84',
  leave: '#FFB020',
  run: '#FF5A4F',
  neutral: '#FFFFFF',
};

function text(
  x: number,
  y: number,
  content: string,
  size: number,
  options: { fill?: string; weight?: string; anchor?: string; opacity?: number } = {}
): string {
  const { fill = '#FFFFFF', weight = 'bold', anchor = 'middle', opacity } = options;
  const op = opacity === undefined ? '' : ` fill-opacity="${opacity}"`;
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}"${op} text-anchor="${anchor}">${escape(content)}</text>`;
}

function message(title: string, subtitle?: string): string {
  return svg(
    text(72, subtitle ? 68 : 80, title, 22) +
      (subtitle ? text(72, 96, fit(subtitle, 16), 14, { weight: 'normal', opacity: 0.75 }) : '')
  );
}

function badge(code: string, colour: string, textColour: string): string {
  const label = fit(code, 6);
  const width = Math.max(34, label.length * 13 + 14);
  return (
    `<rect x="10" y="10" rx="7" width="${width}" height="28" fill="${colour}"/>` +
    text(10 + width / 2, 31, label, 20, { fill: textColour })
  );
}

function warningTriangle(x: number, y: number): string {
  return (
    `<path d="M${x} ${y - 8} L${x + 9} ${y + 8} L${x - 9} ${y + 8} Z" fill="#E09A00"/>` +
    text(x, y + 6, '!', 12, { fill: '#111111' })
  );
}

export function renderKey(view: KeyView): string {
  switch (view.kind) {
    case 'setup':
      return message('Set stop', 'in key settings');
    case 'loading':
      return message('…', view.stopName);
    case 'error':
      return message('No data', view.message);
    case 'empty':
      return message('No trips', view.stopName);
  }

  const footer = FOOTER_COLOURS[view.urgency];
  const parts: string[] = [badge(view.lineCode, view.colour, view.textColour)];

  // Realtime indicator, top right; alert triangle to its left.
  parts.push(
    `<circle cx="128" cy="24" r="6" fill="${view.realtime ? '#3DDC84' : '#7A7F87'}"/>`
  );
  if (view.hasAlert || view.cancelled) {
    parts.push(warningTriangle(108, 24));
  }

  // Main countdown. Clock times and "now" have no unit.
  if (view.unit) {
    const prefix = view.approximate ? 'ca ' : '';
    const mainSize = view.main.length > 1 ? 50 : 54;
    parts.push(
      `<text x="72" y="88" font-family="${FONT}" font-weight="bold" fill="#FFFFFF" text-anchor="middle">` +
        (prefix ? `<tspan font-size="18">${prefix}</tspan>` : '') +
        `<tspan font-size="${mainSize}">${escape(view.main)}</tspan>` +
        `<tspan font-size="18" dx="2">${escape(view.unit)}</tspan></text>`
    );
  } else {
    const size = view.main.length > 3 ? 38 : 46;
    parts.push(text(72, 86, view.main, size));
  }

  parts.push(
    text(72, 109, fit(view.destination, 17), 14, {
      weight: 'normal',
      opacity: 0.85,
    })
  );

  if (view.position) {
    parts.push(text(134, 50, `#${view.position}`, 12, { opacity: 0.6, anchor: 'end' }));
  }

  if (view.footer) {
    parts.push(
      `<rect x="0" y="118" width="${SIZE}" height="26" fill="${footer.bg}"/>` +
        text(72, 136, fit(view.footer, 18), 15, { fill: footer.fg })
    );
  }

  return svg(parts.join(''));
}

function dialMessage(title: string, subtitle?: string): string {
  return dialSvg(
    text(100, subtitle ? 46 : 56, title, 20) +
      (subtitle ? text(100, 72, fit(subtitle, 24), 13, { weight: 'normal', opacity: 0.75 }) : '')
  );
}

function dialRow(row: DialRow, y: number): string {
  const code = fit(row.lineCode, 4);
  const badgeWidth = Math.max(30, code.length * 9 + 10);
  const parts = [
    `<rect x="6" y="${y}" rx="5" width="${badgeWidth}" height="22" fill="${row.colour}"/>`,
    text(6 + badgeWidth / 2, y + 16, code, 14, { fill: row.textColour }),
  ];

  const alert = row.hasAlert && !row.cancelled;
  if (alert) {
    parts.push(warningTriangle(16 + badgeWidth, y + 11));
  }
  const destX = (alert ? 26 : 12) + badgeWidth;
  const destination = row.cancelled ? 'Cancelled' : row.destination;
  parts.push(
    text(destX, y + 16, fit(destination, Math.floor((150 - destX) / 7.5)), 13, {
      anchor: 'start',
      weight: 'normal',
      fill: row.cancelled ? '#FF5A4F' : '#FFFFFF',
    })
  );

  const colour = TIME_COLOURS[row.urgency];
  const time =
    `<text x="194" y="${y + 17}" font-family="${FONT}" font-weight="bold" fill="${colour}" text-anchor="end"` +
    (row.cancelled ? ' text-decoration="line-through" fill-opacity="0.6"' : '') +
    '>' +
    (row.approximate ? '<tspan font-size="11">ca </tspan>' : '') +
    `<tspan font-size="17">${escape(row.main)}</tspan>` +
    (row.unit ? `<tspan font-size="11" dx="1">${escape(row.unit)}</tspan>` : '') +
    '</text>';
  parts.push(time);

  return parts.join('');
}

/**
 * Draws the dial touch screen (200×100) as a base64 SVG data URL.
 */
export function renderDial(view: DialView | KeyView): string {
  switch (view.kind) {
    case 'setup':
      return dialMessage('Set stop', 'in dial settings');
    case 'loading':
      return dialMessage('…', view.stopName);
    case 'error':
      return dialMessage('No data', view.message);
    case 'empty':
      return dialMessage('No trips', view.stopName);
    case 'list': {
      const parts = [
        text(6, 14, fit(view.title, 22), 12, { anchor: 'start', weight: 'normal', opacity: 0.7 }),
      ];
      if (view.total > view.rows.length) {
        const last = view.first + view.rows.length - 1;
        parts.push(text(194, 14, `${view.first}–${last}/${view.total}`, 11, { anchor: 'end', weight: 'normal', opacity: 0.6 }));
      }
      view.rows.forEach((row, i) => parts.push(dialRow(row, 21 + i * 26)));
      return dialSvg(parts.join(''));
    }
    case 'departure': {
      const footer = FOOTER_COLOURS[view.urgency];
      const code = fit(view.lineCode, 5);
      const badgeWidth = Math.max(36, code.length * 12 + 12);
      const parts = [
        `<rect x="8" y="8" rx="6" width="${badgeWidth}" height="26" fill="${view.colour}"/>`,
        text(8 + badgeWidth / 2, 28, code, 18, { fill: view.textColour }),
        `<circle cx="188" cy="16" r="5" fill="${view.realtime ? '#3DDC84' : '#7A7F87'}"/>`,
        text(8, 56, fit(view.destination, 11), 13,{ anchor: 'start', weight: 'normal', opacity: 0.85 }),
      ];
      if (view.hasAlert || view.cancelled) {
        parts.push(warningTriangle(170, 16));
      }
      parts.push(
        `<text x="192" y="62" font-family="${FONT}" font-weight="bold" fill="#FFFFFF" text-anchor="end">` +
          (view.approximate && view.unit ? '<tspan font-size="16">ca </tspan>' : '') +
          `<tspan font-size="${view.unit ? 44 : 34}">${escape(view.main)}</tspan>` +
          (view.unit ? `<tspan font-size="16" dx="2">${escape(view.unit)}</tspan>` : '') +
          '</text>'
      );
      if (view.footer) {
        parts.push(
          `<rect x="0" y="76" width="${DIAL_W}" height="24" fill="${footer.bg}"/>` +
            text(100, 93, fit(view.footer, 26), 14, { fill: footer.fg })
        );
      }
      return dialSvg(parts.join(''));
    }
  }
}
