import { Context, Duration, Effect, Layer, Random, Schedule } from "effect";
import { Headers, HttpClient, HttpClientRequest, HttpMethod, UrlParams } from "effect/http";
import type { HttpClientResponse } from "effect/http";
import { WorkerEnv } from "./WorkerEnv";

// Only these target headers reach the relay. `X-Relay-Client: plain` asks the
// relay to send the request without the browser fingerprint; the relay removes
// it before it forwards the request.
const RELAY_FORWARDED_HEADERS = [
  "user-agent",
  "accept",
  "accept-language",
  "referer",
  "cookie",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
  "upgrade-insecure-requests",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-user",
  "sec-fetch-dest",
  "priority",
  "x-relay-client",
] as const;

const RETRYABLE_RELAY_STATUSES = new Set([502, 525]);
const RELAY_RETRY_TIMES = 3;

const RELAY_RETRY_JITTER_MILLIS = 250;

// 250 ms × 2^attempt plus up to 250 ms of random jitter, so concurrent
// retries against the relay spread out.
export const relayRetrySchedule = Schedule.exponential("250 millis").pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.map(Random.nextIntBetween(0, RELAY_RETRY_JITTER_MILLIS, { halfOpen: true }), (jitter) =>
      Duration.sum(duration, Duration.millis(jitter)),
    ),
  ),
);

const getTargetUrl = (request: HttpClientRequest.HttpClientRequest): string => {
  const query = UrlParams.toString(request.urlParams);
  if (query.length === 0) {
    return request.url;
  }
  return `${request.url}${request.url.includes("?") ? "&" : "?"}${query}`;
};

export const toRelayRequest =
  (relay: { readonly token: string; readonly url: string }) =>
  (request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest => {
    const separator = relay.url.endsWith("/") ? "" : "/";
    const forwarded: Record<string, string> = {};
    for (const header of RELAY_FORWARDED_HEADERS) {
      const value = request.headers[header];
      if (value !== undefined) {
        forwarded[header] = value;
      }
    }

    return HttpClientRequest.make(HttpMethod.isHttpMethod(request.method) ? request.method : "GET")(
      `${relay.url}${separator}${getTargetUrl(request)}`,
      { headers: Headers.fromInput({ ...forwarded, authorization: `Bearer ${relay.token}` }) },
    ).pipe(HttpClientRequest.setBody(request.body));
  };

// A relay 502/525 is retried; when retries run out the last response is returned as is.
const retryRelayStatuses = <E, R>(
  response: Effect.Effect<HttpClientResponse.HttpClientResponse, E, R>,
) =>
  Effect.repeat(response, {
    schedule: relayRetrySchedule,
    times: RELAY_RETRY_TIMES,
    while: (res) => RETRYABLE_RELAY_STATUSES.has(res.status),
  });

// An HttpClient that sends every request through the HTTP relay, for sites
// that block requests from Cloudflare.
export class RelayHttpClient extends Context.Service<RelayHttpClient, HttpClient.HttpClient>()(
  "run-gmc/platform/RelayHttpClient",
) {
  static readonly layer = Layer.effect(
    RelayHttpClient,
    Effect.gen(function* () {
      const env = yield* WorkerEnv;
      const client = yield* HttpClient.HttpClient;
      return client.pipe(
        HttpClient.mapRequest(
          toRelayRequest({ token: env.HTTP_RELAY_TOKEN, url: env.HTTP_RELAY_URL }),
        ),
        HttpClient.transformResponse(retryRelayStatuses),
      );
    }),
  );
}
