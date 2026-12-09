import { Cause, Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { SelfFetch } from "@platform/SelfFetch";
import { WorkerEnv } from "@platform/WorkerEnv";
import {
  getSidetoneHealthcheckErrorPayload,
  getSidetoneHealthcheckFailurePayloads,
  getHttpRelayHealthcheckUrl,
  getRssHealthcheckPaths,
  runRssHealthcheck,
} from "@rss/healthcheck";
import type { SidetoneNotificationPayload, RssHealthcheckFetchResult } from "@rss/healthcheck";
import { listRoutes } from "./routes";

export const RSS_HEALTHCHECK_ORIGIN = "https://run.gmcabrita.com";

class SidetoneWebhookError extends Schema.TaggedError<
  SidetoneWebhookError,
  { readonly brand: unique symbol }
>()("SidetoneWebhookError", {
  message: Schema.String,
}) {}

const sendSidetonePayload = Effect.fn("healthcheck.sendSidetonePayload")(function* (
  payload: SidetoneNotificationPayload,
) {
  const { HEALTHCHECK_SIDETONE_WEBHOOK_URL: webhookUrl } = yield* WorkerEnv;
  if (webhookUrl.length === 0) {
    return yield* new SidetoneWebhookError({
      message: "Healthcheck Sidetone webhook URL is empty",
    });
  }
  const client = yield* HttpClient.HttpClient;
  // The webhook secret is part of the URL, which a client span would record.
  const response = yield* client
    .execute(HttpClientRequest.post(webhookUrl).pipe(HttpClientRequest.bodyJsonUnsafe(payload)))
    .pipe(Effect.provideService(HttpClient.TracerDisabledWhen, () => true));
  if (response.status < 200 || response.status >= 300) {
    return yield* new SidetoneWebhookError({
      message: `Sidetone webhook failed with ${response.status}`,
    });
  }
});

// A failed notification must not fail the healthcheck, so it is only logged.
const reportSidetonePayload = (payload: SidetoneNotificationPayload) =>
  sendSidetonePayload(payload).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("Failed to send Sidetone healthcheck notification", cause),
    ),
  );

const fetchInternal = (url: string) =>
  Effect.gen(function* () {
    const selfFetch = yield* SelfFetch;
    const response = yield* selfFetch(new Request(url));
    const body = yield* Effect.promise(() => response.text());
    return {
      body,
      ok: response.ok,
      statusCode: response.status,
    } satisfies RssHealthcheckFetchResult;
  });

const fetchExternal = (url: string) =>
  Effect.gen(function* () {
    const response = yield* HttpClient.get(url);
    const body = yield* response.text;
    return {
      body,
      ok: response.status >= 200 && response.status < 300,
      statusCode: response.status,
    } satisfies RssHealthcheckFetchResult;
  });

export const runRssHealthcheckAndReport = Effect.fn("healthcheck.run")(
  function* (origin: string) {
    const env = yield* WorkerEnv;
    const externalUrls = [getHttpRelayHealthcheckUrl(env.HTTP_RELAY_URL)];
    const summary = yield* runRssHealthcheck(
      getRssHealthcheckPaths(listRoutes()),
      origin,
      (url): Effect.Effect<RssHealthcheckFetchResult, Error, SelfFetch | HttpClient.HttpClient> =>
        externalUrls.includes(url) ? fetchExternal(url) : fetchInternal(url),
      externalUrls,
    );

    yield* Effect.forEach(getSidetoneHealthcheckFailurePayloads(summary), reportSidetonePayload, {
      concurrency: "unbounded",
      discard: true,
    });

    return summary;
  },
  Effect.tapCause((cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.void
      : reportSidetonePayload(getSidetoneHealthcheckErrorPayload("Internal Server Error")),
  ),
);
