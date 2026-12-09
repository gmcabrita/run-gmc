import { Cause, Effect, Exit, Option, Schedule, Schema } from "effect";
import { HttpClient } from "effect/http";
import type { HttpClientError } from "effect/http";
import { Mailer } from "@email";
import { USERAGENT } from "@rss/common";
import { NOS_CINEMAS_WATCHES } from "./watches";

const NOS_CINEMAS_ORIGIN = "https://www.cinemas.nos.pt";
// Search result paths carry the AEM content root; the public URL drops it.
const NOS_CINEMAS_CONTENT_ROOT = "/content/cinemas/language-masters/pt";
const NOTIFICATION_EMAIL = "goncalo.mendes.cabrita@gmail.com";
// The search endpoint returns at most this many results per resultsOffset page.
const NOS_CINEMAS_SEARCH_PAGE_SIZE = 10;
// Upper bound on search pages per keyword so a broad keyword cannot run away.
const NOS_CINEMAS_SEARCH_MAX_PAGES = 5;
const NOS_CINEMAS_REQUEST_TIMEOUT = "15 seconds";
// cinemas.nos.pt intermittently times out or returns 5xx. Each request is
// retried this many times with exponential backoff before the watch fails.
const NOS_CINEMAS_REQUEST_RETRY_COUNT = 3;
const NOS_CINEMAS_REQUEST_RETRY_BASE_DELAY = "1 second";

export type NosCinemasWatch = {
  // Session dates to keep, formatted as YYYY-MM-DD. Empty or missing keeps all dates.
  date?: ReadonlyArray<string>;
  // Fulltext search term sent to cinemas.nos.pt.
  keyword: string;
  // Case and accent insensitive substrings matched against theater names,
  // e.g. "colombo" matches "Cinemas NOS Colombo". Empty or missing keeps all venues.
  venue?: ReadonlyArray<string>;
};

const NosCinemasSearchResultsSchema = Schema.Array(
  Schema.Struct({
    title: Schema.String,
    url: Schema.String,
  }),
);

const NosCinemasSessionSchema = Schema.Struct({
  description: Schema.String,
  format: Schema.String,
  // Formatted as "YYYY-MM-DDZ".
  operationalDate: Schema.String,
  time: Schema.String,
  type: Schema.String,
  uuid: Schema.String,
  // Some sessions come without a version, for example CascaiShopping
  // "infinity vision" sessions of "Vingadores - Doomsday".
  version: Schema.optional(Schema.String),
});

const NosCinemasMovieSessionsSchema = Schema.Struct({
  days: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        theaters: Schema.Array(
          Schema.Struct({
            name: Schema.String,
            sessions: Schema.Array(NosCinemasSessionSchema),
            theaterId: Schema.String,
          }),
        ),
      }),
    ),
  ),
});

export type NosCinemasSearchResults = typeof NosCinemasSearchResultsSchema.Type;
export type NosCinemasMovieSessions = typeof NosCinemasMovieSessionsSchema.Type;

export type NosCinemasMovie = {
  aggregateFormatNumber: string;
  title: string;
  url: string;
};

export type NosCinemasMatchedSession = {
  date: string;
  format: string;
  room: string;
  theater: string;
  time: string;
  type: string;
  uuid: string;
  version?: string;
};

export type NosCinemasMatch = {
  movie: NosCinemasMovie;
  sessions: Array<NosCinemasMatchedSession>;
};

export function normalizeNosCinemasText(value: string): string {
  return value
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036F]/g, "")
    .toLowerCase()
    .trim();
}

export function getNosCinemasSearchUrl(keyword: string, resultsOffset = 0): string {
  const url = new URL(
    "/content/cinemas/language-masters/pt/cinemas.searchresults.json/_jcr_content/root/header/search",
    NOS_CINEMAS_ORIGIN,
  );
  url.searchParams.set("fulltext", keyword);
  url.searchParams.set("resultsOffset", String(resultsOffset));
  return url.href;
}

export function getNosCinemasMovieSessionsUrl(aggregateFormatNumber: string): string {
  const url = new URL(
    "/bin/cinemas/render/getMovieSessions.getMovieSessionsAggregator.json",
    NOS_CINEMAS_ORIGIN,
  );
  url.searchParams.set("aggregateMovieId", aggregateFormatNumber);
  return url.href;
}

// Converts a search result URL such as
// "/content/cinemas/language-masters/pt/filmes/dune---duna--parte-tres-.html"
// into the public page URL "https://www.cinemas.nos.pt/filmes/dune---duna--parte-tres-".
export function getNosCinemasMoviePageUrl(searchResultUrl: string): string {
  const path = searchResultUrl.replace(NOS_CINEMAS_CONTENT_ROOT, "").replace(/\.html$/, "");
  return new URL(path, NOS_CINEMAS_ORIGIN).href;
}

export function parseNosCinemasSearchResults(
  results: NosCinemasSearchResults,
): Array<{ title: string; url: string }> {
  return results.map((result) => ({
    title: result.title,
    url: getNosCinemasMoviePageUrl(result.url),
  }));
}

export function extractNosCinemasAggregateFormatNumbers(html: string): Array<string> {
  const matches = html.matchAll(/data-aggregateformatnumber="([A-Za-z0-9-]+)"/g);
  return [...new Set([...matches].map((match) => match[1]))];
}

// cinemas.nos.pt declares utf-8 on the sessions endpoint but sends ISO-8859-1
// bytes for theater names such as "Palácio do Gelo". Strict utf-8 decoding
// detects that case so the fallback decoder can recover the accents.
export function decodeNosCinemasBody(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return new TextDecoder("iso-8859-1").decode(bytes);
  }
}

function matchesWatchDate(operationalDate: string, dates: ReadonlyArray<string>): boolean {
  if (dates.length === 0) {
    return true;
  }
  const sessionDate = operationalDate.slice(0, 10);
  return dates.includes(sessionDate);
}

function matchesWatchVenue(theaterName: string, venues: ReadonlyArray<string>): boolean {
  if (venues.length === 0) {
    return true;
  }
  const normalizedTheater = normalizeNosCinemasText(theaterName);
  return venues.some((venue) => normalizedTheater.includes(normalizeNosCinemasText(venue)));
}

export function filterNosCinemasSessions(
  payload: NosCinemasMovieSessions,
  watch: NosCinemasWatch,
): Array<NosCinemasMatchedSession> {
  const dates = watch.date ?? [];
  const venues = watch.venue ?? [];
  const matched: Array<NosCinemasMatchedSession> = [];

  for (const day of payload.days ?? []) {
    for (const theater of day.theaters) {
      if (!matchesWatchVenue(theater.name, venues)) {
        continue;
      }
      for (const session of theater.sessions) {
        if (!matchesWatchDate(session.operationalDate, dates)) {
          continue;
        }
        matched.push({
          date: session.operationalDate.slice(0, 10),
          format: session.format,
          room: session.description,
          theater: theater.name,
          time: session.time,
          type: session.type,
          uuid: session.uuid,
          version: session.version,
        });
      }
    }
  }

  return matched.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.theater.localeCompare(b.theater) ||
      a.time.localeCompare(b.time),
  );
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The key changes whenever the set of matching sessions changes, so a new
// email goes out when sessions are added or removed for a watch.
export async function getNosCinemasIdempotencyKey(
  watch: NosCinemasWatch,
  matches: ReadonlyArray<NosCinemasMatch>,
): Promise<string> {
  const uuids = matches
    .flatMap((match) => match.sessions.map((session) => session.uuid))
    .sort((a, b) => a.localeCompare(b));
  const hash = await sha256Hex(uuids.join(","));
  return `nos-cinemas-${normalizeNosCinemasText(watch.keyword).replaceAll(/\s+/g, "-")}-${hash}`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function describeWatchFilters(watch: NosCinemasWatch): string {
  const parts: Array<string> = [];
  if (watch.date && watch.date.length > 0) {
    parts.push(`dates: ${watch.date.join(", ")}`);
  }
  if (watch.venue && watch.venue.length > 0) {
    parts.push(`venues: ${watch.venue.join(", ")}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "no filters";
}

export function buildNosCinemasEmail(
  watch: NosCinemasWatch,
  matches: ReadonlyArray<NosCinemasMatch>,
) {
  const sessionCount = matches.reduce((total, match) => total + match.sessions.length, 0);
  const subject = `[NOS Cinemas] ${watch.keyword}: ${sessionCount} session${sessionCount === 1 ? "" : "s"} available`;

  const sections = matches.map((match) => {
    const rows = match.sessions
      .map(
        (session) =>
          `<tr><td>${session.date}</td><td>${session.time}</td><td>${escapeHtml(session.theater)}</td><td>${escapeHtml(session.room)}</td><td>${escapeHtml([session.format, session.version, session.type].filter((part) => part !== undefined).join(" "))}</td></tr>`,
      )
      .join("\n");
    return `<h2><a href="${match.movie.url}">${escapeHtml(match.movie.title)}</a></h2>
<table border="1" cellpadding="4" cellspacing="0">
<tr><th>Date</th><th>Time</th><th>Theater</th><th>Room</th><th>Format</th></tr>
${rows}
</table>`;
  });

  const body = `<p>Watch <strong>${escapeHtml(watch.keyword)}</strong> (${escapeHtml(describeWatchFilters(watch))})</p>
${sections.join("\n")}`;

  return { body, subject };
}

export class NosCinemasRequestError extends Schema.TaggedError<
  NosCinemasRequestError,
  { readonly brand: unique symbol }
>()("NosCinemasRequestError", {
  message: Schema.String,
  status: Schema.Int,
  url: Schema.String,
}) {}

export type NosCinemasRequestFailure =
  | Cause.TimeoutError
  | HttpClientError.HttpClientError
  | NosCinemasRequestError;

// Timeouts, network failures, and server side errors are transient.
// Client errors (4xx) and parse failures are not, so they fail immediately.
export function isRetryableNosCinemasFailure(failure: NosCinemasRequestFailure): boolean {
  switch (failure._tag) {
    case "NosCinemasRequestError":
      return failure.status >= 500 || failure.status === 429;
    case "TimeoutError":
      return true;
    case "HttpClientError":
      return failure.reason._tag === "TransportError";
  }
}

export const retryNosCinemasRequest = <A, R>(
  request: Effect.Effect<A, NosCinemasRequestFailure, R>,
  options: { retryCount?: number } = {},
): Effect.Effect<A, NosCinemasRequestFailure, R> =>
  Effect.retry(request, {
    schedule: Schedule.exponential(NOS_CINEMAS_REQUEST_RETRY_BASE_DELAY),
    times: options.retryCount ?? NOS_CINEMAS_REQUEST_RETRY_COUNT,
    while: isRetryableNosCinemasFailure,
  });

const NosCinemasUpstreamServiceErrorSchema = Schema.fromJsonString(
  Schema.Struct({
    errorCode: Schema.String,
    status: Schema.String,
  }),
);

const decodeNosCinemasUpstreamServiceError = Schema.decodeUnknownOption(
  NosCinemasUpstreamServiceErrorSchema,
);

// The sessions endpoint answers 502 with
// {"status":"NOK","errorCode":"NOK-500","errorMessage":"Upstream service error"}
// for movies that have no sessions scheduled yet.
export function isNosCinemasUpstreamServiceError(status: number, body: string): boolean {
  if (status !== 502) {
    return false;
  }
  return Option.match(decodeNosCinemasUpstreamServiceError(body), {
    onNone: () => false,
    onSome: (error) => error.status === "NOK" && error.errorCode === "NOK-500",
  });
}

const isOk = (status: number) => status >= 200 && status < 300;

// Returns the status and body bytes. A failed response is retried or fails,
// unless `isExpectedFailure` accepts it; the caller then handles it itself.
const fetchNosCinemasResponse = Effect.fn("nosCinemas.fetch")(function* (
  url: string,
  accept: string,
  isExpectedFailure: (status: number, body: string) => boolean = () => false,
) {
  return yield* retryNosCinemasRequest(
    Effect.gen(function* () {
      const response = yield* HttpClient.get(url, {
        headers: { accept, "user-agent": USERAGENT },
      });
      const body = yield* response.arrayBuffer;
      const { status } = response;
      if (!isOk(status) && !isExpectedFailure(status, new TextDecoder().decode(body))) {
        return yield* new NosCinemasRequestError({
          message: `NOS Cinemas request failed with ${status}: ${url}`,
          status,
          url,
        });
      }
      return { body, status };
    }).pipe(Effect.timeout(NOS_CINEMAS_REQUEST_TIMEOUT)),
  );
});

const fetchNosCinemasJson = <S extends Schema.Top>(url: string, schema: S) =>
  Effect.flatMap(fetchNosCinemasResponse(url, "application/json"), ({ body }) =>
    Schema.decodeEffect(Schema.fromJsonString(schema))(decodeNosCinemasBody(body)),
  );

const NosCinemasMovieSessionsJson = Schema.fromJsonString(NosCinemasMovieSessionsSchema);

const fetchNosCinemasMovieSessions = Effect.fn("nosCinemas.fetchMovieSessions")(function* (
  aggregateFormatNumber: string,
) {
  const { body, status } = yield* fetchNosCinemasResponse(
    getNosCinemasMovieSessionsUrl(aggregateFormatNumber),
    "application/json",
    isNosCinemasUpstreamServiceError,
  );
  if (!isOk(status)) {
    const noSessions: NosCinemasMovieSessions = { days: [] };
    return noSessions;
  }
  return yield* Schema.decodeEffect(NosCinemasMovieSessionsJson)(decodeNosCinemasBody(body));
});

export function parseNosCinemasMovieSessions(body: string): NosCinemasMovieSessions {
  return Schema.decodeSync(NosCinemasMovieSessionsJson)(body);
}

const fetchNosCinemasHtml = (url: string) =>
  Effect.map(fetchNosCinemasResponse(url, "text/html"), ({ body }) =>
    new TextDecoder().decode(body),
  );

// Several search results (2D, IMAX, 4DX, ...) usually share one aggregate id,
// so the returned list is deduplicated by aggregateFormatNumber and keeps the
// shortest title for each id, which is the plain movie name without a format suffix.
const searchNosCinemas = Effect.fn("nosCinemas.search")(function* (keyword: string) {
  const results: Array<{ title: string; url: string }> = [];

  for (let page = 0; page < NOS_CINEMAS_SEARCH_MAX_PAGES; page++) {
    const pageResults = parseNosCinemasSearchResults(
      yield* fetchNosCinemasJson(
        getNosCinemasSearchUrl(keyword, page * NOS_CINEMAS_SEARCH_PAGE_SIZE),
        NosCinemasSearchResultsSchema,
      ),
    );
    results.push(...pageResults);
    if (pageResults.length < NOS_CINEMAS_SEARCH_PAGE_SIZE) {
      break;
    }
  }

  return results;
});

export const findNosCinemasMovies = Effect.fn("nosCinemas.findMovies")(function* (keyword: string) {
  const results = yield* searchNosCinemas(keyword);
  const movies = new Map<string, NosCinemasMovie>();

  for (const result of results) {
    const html = yield* fetchNosCinemasHtml(result.url);
    for (const aggregateFormatNumber of extractNosCinemasAggregateFormatNumbers(html)) {
      const existing = movies.get(aggregateFormatNumber);
      if (!existing || result.title.length < existing.title.length) {
        movies.set(aggregateFormatNumber, {
          aggregateFormatNumber,
          title: result.title,
          url: result.url,
        });
      }
    }
  }

  return [...movies.values()];
});

export const findNosCinemasMatches = Effect.fn("nosCinemas.findMatches")(function* (
  watch: NosCinemasWatch,
) {
  const movies = yield* findNosCinemasMovies(watch.keyword);
  const matches: Array<NosCinemasMatch> = [];

  for (const movie of movies) {
    const sessions = filterNosCinemasSessions(
      yield* fetchNosCinemasMovieSessions(movie.aggregateFormatNumber),
      watch,
    );
    if (sessions.length > 0) {
      matches.push({ movie, sessions });
    }
  }

  return matches;
});

const notifyNosCinemasWatch = Effect.fn("nosCinemas.notifyWatch")(function* (
  watch: NosCinemasWatch,
) {
  const matches = yield* findNosCinemasMatches(watch);
  if (matches.length === 0) {
    const result: NosCinemasWatchResult = { matches, sent: false, watch };
    return result;
  }

  const { body, subject } = buildNosCinemasEmail(watch, matches);
  const mailer = yield* Mailer;
  const sent = yield* mailer.sendIdempotent({
    body,
    idempotencyKey: yield* Effect.promise(() => getNosCinemasIdempotencyKey(watch, matches)),
    subject,
    to: NOTIFICATION_EMAIL,
  });
  const result: NosCinemasWatchResult = { matches, sent, watch };
  return result;
});

export type NosCinemasWatchResult = {
  matches: Array<NosCinemasMatch>;
  sent: boolean;
  watch: NosCinemasWatch;
};

// Every watch runs even when an earlier one fails. Failures are reported
// together at the end so the run fails and Sentry reports every failure.
export const sendNosCinemasSessionsForWatches = Effect.fn("nosCinemas.sendMovieSessionsByEmail")(
  function* (watches: ReadonlyArray<NosCinemasWatch>) {
    const results: Array<NosCinemasWatchResult> = [];
    const errors: Array<Error> = [];

    for (const watch of watches) {
      const exit = yield* Effect.exit(notifyNosCinemasWatch(watch));
      if (Exit.isSuccess(exit)) {
        results.push(exit.value);
      } else {
        errors.push(
          new Error(`NOS Cinemas watch "${watch.keyword}" failed`, {
            cause: Cause.squash(exit.cause),
          }),
        );
      }
    }

    if (errors.length > 0) {
      return yield* Effect.fail(
        new AggregateError(errors, `${errors.length} NOS Cinemas watch(es) failed`),
      );
    }

    return results;
  },
);

export const sendNosCinemasSessionsByEmail = sendNosCinemasSessionsForWatches(NOS_CINEMAS_WATCHES);
