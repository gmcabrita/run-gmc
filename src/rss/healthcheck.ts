import { Effect } from "effect";

export const rssHealthcheckExcludedPaths = new Set([
  "/rss.x",
  "/rss.cacheAgendaLx",
  "/rss.sendCinecartazEntriesByEmail",
  "/rss.sendCinemaxRtpPassatemposEntriesByEmail",
]);

export interface RouteLike {
  method: string;
  path: string;
}

export interface RssHealthcheckResult {
  passed: boolean;
  statusCode: number;
  url: string;
}

export interface RssHealthcheckFetchResult {
  body: string;
  ok: boolean;
  statusCode: number;
}

export type FetchRssHealthcheckUrl<R> = (
  url: string,
) => Effect.Effect<RssHealthcheckFetchResult, Error, R>;

export interface RssHealthcheckFailure {
  statusCode: number;
  url: string;
}

export interface RssHealthcheckResponse {
  failures: Array<RssHealthcheckFailure>;
  summary: {
    failed: number;
    passed: number;
  };
}

export interface SidetoneNotificationPayload {
  body: string;
  project: string;
  title: string;
  url?: string;
}

const sidetoneProject = "run-gmc";

export function getRssHealthcheckFailureReason(
  response: RssHealthcheckResponse,
): string | undefined {
  return response.failures.length === 0 ? undefined : JSON.stringify(response.failures);
}

export function getSidetoneHealthcheckFailurePayloads(
  response: RssHealthcheckResponse,
): Array<SidetoneNotificationPayload> {
  return response.failures.map((failure) => ({
    body: `${failure.statusCode} ${getUrlPathname(failure.url)}`,
    project: sidetoneProject,
    title: "run.gmc healthcheck failed",
    url: failure.url,
  }));
}

export function getSidetoneHealthcheckErrorPayload(reason: string): SidetoneNotificationPayload {
  return {
    body: reason,
    project: sidetoneProject,
    title: "run.gmc healthcheck failed",
  };
}

export function getHttpRelayHealthcheckUrl(httpRelayUrl: string): string {
  return `${httpRelayUrl.replace(/\/+$/, "")}/healthz`;
}

function getUrlPathname(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

export function getRssHealthcheckPaths(routes: ReadonlyArray<RouteLike>): Array<string> {
  const paths = new Set(
    routes
      .values()
      .filter((route) => route.method === "GET")
      .map((route) => route.path)
      .filter((path) => path.startsWith("/rss.") && !rssHealthcheckExcludedPaths.has(path)),
  );
  return [...paths].sort((a, b) => (a < b ? -1 : 1));
}

export function rssFeedHasAtLeastOneEntry(body: string): boolean {
  return /<item(?:\s|>)/.test(body);
}

export const runRssHealthcheck = <R>(
  paths: ReadonlyArray<string>,
  origin: string,
  fetchUrl: FetchRssHealthcheckUrl<R>,
  extraUrls: ReadonlyArray<string> = [],
): Effect.Effect<RssHealthcheckResponse, never, R> => {
  const check = (url: string, passed: (response: RssHealthcheckFetchResult) => boolean) =>
    fetchUrl(url).pipe(
      Effect.map((response): RssHealthcheckResult => ({
        passed: passed(response),
        statusCode: response.statusCode,
        url,
      })),
      Effect.catchCause(() => Effect.succeed({ passed: false, statusCode: 500, url })),
    );

  return Effect.all(
    [
      ...paths.map((path) =>
        check(
          new URL(path, origin).toString(),
          (response) => response.ok && rssFeedHasAtLeastOneEntry(response.body),
        ),
      ),
      ...extraUrls.map((url) => check(url, (response) => response.ok)),
    ],
    { concurrency: "unbounded" },
  ).pipe(Effect.map(summarizeRssHealthcheck));
};

export function summarizeRssHealthcheck(
  results: ReadonlyArray<RssHealthcheckResult>,
): RssHealthcheckResponse {
  const failures = results
    .values()
    .filter((result) => !result.passed)
    .map((result) => ({
      url: result.url,
      // Keep the established JSON field order used in healthcheck messages.
      statusCode: result.statusCode,
    }))
    .toArray();

  return {
    failures,
    summary: {
      failed: failures.length,
      passed: results.length - failures.length,
    },
  };
}
