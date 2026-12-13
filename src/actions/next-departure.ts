import streamDeck, {
  type DialAction,
  type DialDownEvent,
  type DialRotateEvent,
  type DidReceiveSettingsEvent,
  type KeyAction,
  type KeyDownEvent,
  type SendToPluginEvent,
  SingletonAction,
  type TouchTapEvent,
  type WillAppearEvent,
  type WillDisappearEvent,
} from '@elgato/streamdeck';

import {
  buildDialList,
  buildKeyView,
  type Departure,
  type DialView,
  filterDepartures,
  type KeyView,
  lineIdFromRouteKey,
  normalizeCall,
  routeOptions,
} from '../departures';
import { getDepartures, searchStops } from '../entur/client';
import { renderDial, renderKey } from '../render';

/**
 * Settings for {@link NextDeparture}, written by the property inspector.
 */
export type NextDepartureSettings = {
  stopId?: string;
  stopName?: string;
  /** Selected route keys (`lineId|destination`); empty means all. */
  routes?: string[];
  /** Minutes it takes to walk to the stop; 0 disables the leave-now hint. */
  walkMinutes?: number;
  /** How often to fetch new data. */
  refreshSeconds?: number;
  /** What pressing the key does. */
  keyPress?: 'next' | 'refresh';
};

/** Messages from the property inspector. */
type InspectorRequest =
  | { type: 'searchStops'; text: string }
  | { type: 'getRoutes'; stopId: string };

/**
 * How a refresh ended. `skipped` means nothing was fetched, but not because
 * of an error: a request was already running, or the settings changed mid-request.
 */
type RefreshResult = 'ok' | 'failed' | 'skipped';

type ControlState = {
  action: KeyAction<NextDepartureSettings> | DialAction<NextDepartureSettings>;
  /** Dial only: a list of departures, or one big countdown. */
  dialMode: 'list' | 'single';
  settings: NextDepartureSettings;
  departures: Departure[];
  fetchedAt: number;
  fetching: boolean;
  error?: string;
  offset: number;
  offsetResetAt: number;
  lastImage: string;
};

const DEFAULT_REFRESH_SECONDS = 30;
const MIN_REFRESH_SECONDS = 15;
/** Show the error instead of the countdown when data is older than this. */
const STALE_AFTER_MS = 15 * 60_000;
/** Return to the first departure this long after the last key press / dial turn. */
const OFFSET_RESET_MS = 10_000;
const DIAL_OFFSET_RESET_MS = 20_000;

const logger = streamDeck.logger.createScope('NextDeparture');

// Same effect as the SDK's @action decorator, without decorator syntax:
// rolldown doesn't lower TC39 decorators and Node 24 can't run them.
export class NextDeparture extends SingletonAction<NextDepartureSettings> {
  override readonly manifestId = 'com.petter.entur.journey';
  readonly #controls = new Map<string, ControlState>();
  #ticker?: ReturnType<typeof setInterval>;

  override onWillAppear(ev: WillAppearEvent<NextDepartureSettings>): void {
    if (!ev.action.isKey() && !ev.action.isDial()) {
      return;
    }

    this.#controls.set(ev.action.id, {
      action: ev.action,
      dialMode: 'list',
      settings: ev.payload.settings,
      departures: [],
      fetchedAt: 0,
      fetching: false,
      offset: 0,
      offsetResetAt: 0,
      lastImage: '',
    });
    // The image shows everything; clear any title left on the key (e.g. by the
    // old version, which wrote the minutes as the title) so it isn't drawn on top.
    if (ev.action.isKey()) {
      void ev.action.setTitle('');
    }
    this.#startTicker();
    void this.#refresh(ev.action.id);
  }

  override onWillDisappear(ev: WillDisappearEvent<NextDepartureSettings>): void {
    this.#controls.delete(ev.action.id);
    if (this.#controls.size === 0 && this.#ticker) {
      clearInterval(this.#ticker);
      this.#ticker = undefined;
    }
  }

  override onDidReceiveSettings(
    ev: DidReceiveSettingsEvent<NextDepartureSettings>
  ): void {
    const state = this.#controls.get(ev.action.id);
    if (!state) {
      return;
    }

    const previous = state.settings;
    state.settings = ev.payload.settings;

    const sourceChanged =
      previous.stopId !== state.settings.stopId ||
      JSON.stringify(previous.routes ?? []) !==
        JSON.stringify(state.settings.routes ?? []);
    if (sourceChanged) {
      state.departures = [];
      state.fetchedAt = 0;
      state.error = undefined;
      state.offset = 0;
      void this.#refresh(ev.action.id);
    } else {
      this.#render(state);
    }
  }

  override async onKeyDown(ev: KeyDownEvent<NextDepartureSettings>): Promise<void> {
    const state = this.#controls.get(ev.action.id);
    if (!state) {
      return;
    }

    if ((state.settings.keyPress ?? 'next') === 'next' && state.departures.length) {
      state.offset += 1;
      state.offsetResetAt = Date.now() + OFFSET_RESET_MS;
      this.#render(state);
      return;
    }

    const imageBefore = state.lastImage;
    const result = await this.#refresh(ev.action.id);
    if (result === 'failed') {
      await ev.action.showAlert();
    } else if (result === 'ok' && state.lastImage === imageBefore) {
      // Nothing on the key changed, so confirm that the refresh happened.
      await ev.action.showOk();
    }
  }

  override onDialRotate(ev: DialRotateEvent<NextDepartureSettings>): void {
    const state = this.#controls.get(ev.action.id);
    if (!state || !state.departures.length) {
      return;
    }

    state.offset = Math.min(
      state.departures.length - 1,
      Math.max(0, state.offset + ev.payload.ticks)
    );
    state.offsetResetAt = Date.now() + DIAL_OFFSET_RESET_MS;
    this.#render(state);
  }

  override async onDialDown(ev: DialDownEvent<NextDepartureSettings>): Promise<void> {
    // Dials have no showOk(); a successful refresh just redraws the screen.
    if ((await this.#refresh(ev.action.id)) === 'failed') {
      await ev.action.showAlert();
    }
  }

  override onTouchTap(ev: TouchTapEvent<NextDepartureSettings>): void {
    const state = this.#controls.get(ev.action.id);
    if (!state) {
      return;
    }

    state.dialMode = state.dialMode === 'list' ? 'single' : 'list';
    state.offset = 0;
    this.#render(state);
  }

  override async onSendToPlugin(
    ev: SendToPluginEvent<InspectorRequest, NextDepartureSettings>
  ): Promise<void> {
    const request: InspectorRequest | null = ev.payload;
    if (!request || typeof request !== 'object' || !('type' in request)) {
      return;
    }

    try {
      if (request.type === 'searchStops') {
        const stops = await searchStops(request.text);
        await streamDeck.ui.sendToPropertyInspector({
          type: 'stops',
          text: request.text,
          stops,
        });
      } else if (request.type === 'getRoutes') {
        const stop = await getDepartures(request.stopId, { count: 150 });
        const routes = routeOptions(
          (stop?.estimatedCalls ?? []).map(normalizeCall)
        );
        await streamDeck.ui.sendToPropertyInspector({
          type: 'routes',
          stopId: request.stopId,
          routes,
        });
      }
    } catch (error) {
      logger.error(`Inspector request ${request.type} failed`, error);
      await streamDeck.ui.sendToPropertyInspector({
        type: 'error',
        request: request.type,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  #startTicker(): void {
    this.#ticker ??= setInterval(() => this.#tick(), 1000);
  }

  #tick(): void {
    const now = Date.now();
    for (const [id, state] of this.#controls) {
      if (state.offset && now >= state.offsetResetAt) {
        state.offset = 0;
      }

      const refreshMs =
        Math.max(
          MIN_REFRESH_SECONDS,
          state.settings.refreshSeconds ?? DEFAULT_REFRESH_SECONDS
        ) * 1000;
      if (state.settings.stopId && !state.fetching && now - state.fetchedAt >= refreshMs) {
        void this.#refresh(id);
      }

      this.#render(state);
    }
  }

  /**
   * Fetches departures for a control and redraws it.
   * @returns `failed` when no stop is set or the request failed.
   */
  async #refresh(id: string): Promise<RefreshResult> {
    const state = this.#controls.get(id);
    if (!state) {
      return 'skipped';
    }

    const { stopId, routes = [] } = state.settings;
    if (!stopId) {
      this.#render(state);
      return 'failed';
    }

    if (state.fetching) {
      return 'skipped';
    }
    state.fetching = true;
    this.#render(state);

    let ok = false;
    try {
      const lineIds = [...new Set(routes.map(lineIdFromRouteKey))];
      const stop = await getDepartures(stopId, { count: 40, lineIds });
      // Settings may have changed while the request was in flight.
      if (state.settings.stopId !== stopId) {
        return 'skipped';
      }
      if (!stop) {
        throw new Error('Stop not found');
      }
      state.departures = filterDepartures(
        stop.estimatedCalls.map(normalizeCall),
        routes
      );
      state.error = undefined;
      ok = true;
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      logger.warn(`Fetching departures for ${stopId} failed: ${state.error}`);
    } finally {
      // Also set on failure, so a failing API is retried at the normal interval.
      state.fetchedAt = Date.now();
      state.fetching = false;
    }

    this.#render(state);
    return ok ? 'ok' : 'failed';
  }

  #render(state: ControlState): void {
    const { action } = state;
    const view = this.#view(state);
    const image = action.isDial() ? renderDial(view) : renderKey(view as KeyView);
    if (image === state.lastImage) {
      return;
    }

    state.lastImage = image;
    if (action.isDial()) {
      void action.setFeedback({ canvas: image });
    } else {
      void action.setImage(image);
    }
  }

  #view(state: ControlState): KeyView | DialView {
    const { stopId, stopName } = state.settings;
    if (!stopId) {
      return { kind: 'setup' };
    }

    const now = Date.now();
    const stale = now - state.fetchedAt > STALE_AFTER_MS;
    if (state.error && (stale || !state.departures.length)) {
      return { kind: 'error', message: state.error };
    }
    if (!state.fetchedAt) {
      return { kind: 'loading', stopName };
    }

    const walkMinutes = state.settings.walkMinutes ?? 0;
    if (state.action.isDial() && state.dialMode === 'list') {
      return buildDialList(
        state.departures,
        now,
        walkMinutes,
        state.offset,
        stopName ?? ''
      );
    }

    const view = buildKeyView(state.departures, now, walkMinutes, state.offset);
    return view.kind === 'empty' ? { kind: 'empty', stopName } : view;
  }
}
