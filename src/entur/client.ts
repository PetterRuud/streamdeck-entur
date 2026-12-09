/**
 * Thin client for the public Entur APIs (geocoder + journey planner v3).
 * See https://developer.entur.org — all requests must identify the client.
 */

const CLIENT_NAME = 'petter-streamdeck-entur';
const JOURNEY_PLANNER_URL = 'https://api.entur.io/journey-planner/v3/graphql';
const GEOCODER_URL = 'https://api.entur.io/geocoder/v1/autocomplete';

const HEADERS = {
  'Content-Type': 'application/json',
  'ET-Client-Name': CLIENT_NAME,
};

export type StopSearchResult = {
  id: string;
  label: string;
  categories: string[];
};

/** A raw estimated call, as returned by the journey planner. */
export type EstimatedCall = {
  realtime: boolean;
  cancellation: boolean;
  expectedDepartureTime: string;
  aimedDepartureTime: string;
  destinationDisplay: { frontText: string | null } | null;
  serviceJourney: {
    line: {
      id: string;
      publicCode: string | null;
      name: string | null;
      transportMode: string | null;
      presentation: { colour: string | null; textColour: string | null } | null;
    };
  };
  situations: { summary: { value: string; language: string | null }[] }[];
};

export type StopDepartures = {
  id: string;
  name: string;
  estimatedCalls: EstimatedCall[];
};

const DEPARTURES_QUERY = `query departures($id: String!, $n: Int!, $lines: [ID]) {
  stopPlace(id: $id) {
    id
    name
    estimatedCalls(numberOfDepartures: $n, timeRange: 86400, whiteListed: { lines: $lines }) {
      realtime
      cancellation
      expectedDepartureTime
      aimedDepartureTime
      destinationDisplay { frontText }
      serviceJourney {
        line {
          id
          publicCode
          name
          transportMode
          presentation { colour textColour }
        }
      }
      situations { summary { value language } }
    }
  }
}`;

/**
 * Searches for stop places by name.
 */
export async function searchStops(text: string): Promise<StopSearchResult[]> {
  const params = new URLSearchParams({
    text,
    layers: 'venue',
    size: '10',
    lang: 'no',
  });
  const response = await fetch(`${GEOCODER_URL}?${params}`, {
    headers: HEADERS,
  });
  if (!response.ok) {
    throw new Error(`Geocoder returned ${response.status}`);
  }

  const body = (await response.json()) as {
    features: {
      properties: { id: string; label: string; category?: string[] };
    }[];
  };

  return body.features
    .filter((f) => f.properties.id?.startsWith('NSR:StopPlace:'))
    .map((f) => ({
      id: f.properties.id,
      label: f.properties.label,
      categories: f.properties.category ?? [],
    }));
}

/**
 * Gets upcoming departures from a stop place, optionally limited to some lines.
 */
export async function getDepartures(
  stopId: string,
  options: { count?: number; lineIds?: string[] } = {}
): Promise<StopDepartures | null> {
  const lines = options.lineIds?.length ? options.lineIds : null;
  const response = await fetch(JOURNEY_PLANNER_URL, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({
      query: DEPARTURES_QUERY,
      variables: { id: stopId, n: options.count ?? 30, lines },
    }),
  });
  if (!response.ok) {
    throw new Error(`Journey planner returned ${response.status}`);
  }

  const body = (await response.json()) as {
    data?: { stopPlace: StopDepartures | null };
    errors?: { message: string }[];
  };
  if (body.errors?.length) {
    throw new Error(body.errors[0].message);
  }

  return body.data?.stopPlace ?? null;
}
