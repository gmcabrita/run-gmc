export const rssHealthcheckExcludedPaths = new Set([
  "/rss.x",
  "/rss.cacheAgendaLx",
  "/rss.sendCinecartazEntriesByEmail",
  "/rss.sendCinemaxRtpPassatemposEntriesByEmail",
  "/rss.discordQuests",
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

export type FetchRssHealthcheckUrl = (url: string) => Promise<RssHealthcheckFetchResult>;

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

export interface HarkNotificationPayload {
  body: string;
  project: string;
  title: string;
  url?: string;
}

const harkProject = "run-gmc";

export function getRssHealthcheckFailureReason(
  response: RssHealthcheckResponse,
): string | undefined {
  return response.failures.length === 0 ? undefined : JSON.stringify(response.failures);
}

export function getHarkHealthcheckFailurePayloads(
  response: RssHealthcheckResponse,
): Array<HarkNotificationPayload> {
  return response.failures.map((failure) => ({
    body: `${failure.statusCode} ${getUrlPathname(failure.url)}`,
    project: harkProject,
    title: "run.gmc healthcheck failed",
    url: failure.url,
  }));
}

export function getHarkHealthcheckErrorPayload(reason: string): HarkNotificationPayload {
  return {
    body: reason,
    project: harkProject,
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

export async function runRssHealthcheck(
  paths: ReadonlyArray<string>,
  origin: string,
  fetchUrl: FetchRssHealthcheckUrl,
  extraUrls: ReadonlyArray<string> = [],
): Promise<RssHealthcheckResponse> {
  const checks: Array<Promise<RssHealthcheckResult>> = [
    ...paths.map(async (path) => {
      const url = new URL(path, origin).toString();

      try {
        const response = await fetchUrl(url);

        return {
          passed: response.ok && rssFeedHasAtLeastOneEntry(response.body),
          statusCode: response.statusCode,
          url,
        };
      } catch {
        return {
          passed: false,
          statusCode: 500,
          url,
        };
      }
    }),
    ...extraUrls.map(async (url) => {
      try {
        const response = await fetchUrl(url);

        return {
          passed: response.ok,
          statusCode: response.statusCode,
          url,
        };
      } catch {
        return {
          passed: false,
          statusCode: 500,
          url,
        };
      }
    }),
  ];

  const results = await Promise.all(checks);

  return summarizeRssHealthcheck(results);
}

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
