# Entur for Stream Deck

[![Latest release](https://img.shields.io/github/v/release/PetterRuud/streamdeck-entur)](https://github.com/PetterRuud/streamdeck-entur/releases/latest)

A Stream Deck key that counts down to the next departure from a stop, using realtime data from [Entur](https://developer.entur.org).

## The key

- Line badge in the line's colour, minutes to departure, destination.
- Green dot: realtime. Grey dot and "ca": timetable only.
- ⚠ when the departure has a service alert or is cancelled.
- If Entur can't be reached, it keeps counting down from the last data for up to 15 minutes, then shows "No data".
- Bottom bar: the next two departures, or, with a walk time set, when to leave (green → `LEAVE NOW` → `RUN!`).
- Press the key to step through upcoming departures (or refresh, if configured). It returns to the first after 10 seconds. With nothing to step to, a press refreshes.
- A press that refreshes shows a warning if it fails (or no stop is set), and a tick if it succeeds without changing the key.

## The dial (Stream Deck +)

- The touch screen lists the next three departures, each with its countdown coloured by when to leave.
- Turn to scroll through later departures (back to the top after 20 seconds), press to refresh, tap to switch to a single large countdown.
- The screen is a custom layout (`layouts/departures.json`) with one full-size pixmap that the plugin draws as an SVG.

## Settings

Search for a stop by name, tick the lines and directions you care about (none ticked = all), set walk time, refresh interval and key-press behaviour.

## Data

Data made available by [Entur](https://developer.entur.org) under the [Norwegian Licence for Open Government Data (NLOD)](https://data.norge.no/nlod/en).

## Support

Questions, bugs and ideas: [open an issue](https://github.com/PetterRuud/streamdeck-entur/issues). The "Help and support" link in the key settings opens this page.

## Development

Requires Node.js 24 and Stream Deck 7.1+.

```sh
pnpm install
pnpm test        # unit tests (vitest)
pnpm typecheck
pnpm build       # bundles to com.petter.entur.sdPlugin/bin
pnpm validate    # validates the manifest
pnpm watch       # rebuild and restart the plugin on change
```

Code layout:

- `src/entur/client.ts` – geocoder and journey planner requests
- `src/departures.ts` – pure logic: filtering, which departure to show, urgency
- `src/render.ts` – draws the key (144×144) and dial screen (200×100) as SVGs
- `src/actions/next-departure.ts` – the Stream Deck action: per-key state, polling, property inspector messages
- `com.petter.entur.sdPlugin/ui/next-departure.html` – the settings panel
- `assets/marketplace.svg` – source of the plugin icon; export it to `imgs/plugin/marketplace.png` (256×256) and `marketplace@2x.png` (512×512), which Elgato requires as PNG

## License

[MIT](LICENSE). The build writes the licenses of the npm packages bundled into `bin/plugin.js` to `bin/THIRD_PARTY_NOTICES.txt`, which ships in the plugin package.
