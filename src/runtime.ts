import { captureException } from "@sentry/cloudflare";
import { layerTracer as SentryTracerLayer } from "@sentry/effect/client";
import { ErrorReporter, Layer } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Mailer } from "@email";
import { EmailIdempotencyKv, GenericCacheKv, XCacheKv } from "@platform/Kv";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { WorkerEnv } from "@platform/WorkerEnv";

// Sentry is initialized by `withSentry` in src/index.ts, so only the Effect
// integrations are added here: Effect spans become children of the active
// Sentry span, and failures at Effect's HTTP boundary are captured.
const SentryErrorReporterLayer = ErrorReporter.layer(
  [
    ErrorReporter.make(({ error }) => {
      // Workers Logs only shows failures that reach the console.
      console.error(error);
      captureException(error, { mechanism: { handled: false, type: "auto.function.effect" } });
    }),
  ],
  { mergeWithExisting: true },
);

// Outgoing requests go to third-party sites, some behind bot protection, so
// trace headers are not added to them.
const HttpClientLayer = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.succeed(HttpClient.TracerPropagationEnabled, false),
);

const KvLayer = Layer.mergeAll(EmailIdempotencyKv.layer, GenericCacheKv.layer, XCacheKv.layer);

export const makeAppLayer = (env: Env) =>
  Layer.mergeAll(
    Mailer.layer.pipe(Layer.provide(EmailIdempotencyKv.layer)),
    RelayHttpClient.layer,
    PrivateBasicAuth.layer,
    KvLayer,
  ).pipe(
    Layer.provideMerge(HttpClientLayer),
    Layer.provideMerge(WorkerEnv.layer(env)),
    Layer.provideMerge(Layer.mergeAll(SentryTracerLayer, SentryErrorReporterLayer)),
  );

export type AppServices = Layer.Success<ReturnType<typeof makeAppLayer>>;
