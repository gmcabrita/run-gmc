import { captureException } from "@sentry/cloudflare";
import { layerTracer as SentryTracerLayer } from "@sentry/effect/client";
import { ErrorReporter, Layer, Logger, Predicate } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Mailer } from "@email";
import { EmailIdempotencyKv, GenericCacheKv, XCacheKv } from "@platform/Kv";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { WorkerEnv } from "@platform/WorkerEnv";

// Sentry is initialized by `withSentry` in src/index.ts, so only the Effect
// integrations are added here: Effect spans become children of the active
// Sentry span, and failures at Effect's HTTP boundary are captured.
const reportedToSentry = new WeakSet<object>();

// ErrorReporter.make hands its callback a prettified copy of each error, which
// drops AggregateError.errors, so the original failure is read from the cause.
const sentryErrorReporter: ErrorReporter.ErrorReporter = {
  [ErrorReporter.TypeId]: ErrorReporter.TypeId,
  report({ cause }) {
    for (const reason of cause.reasons) {
      if (reason._tag === "Interrupt") {
        continue;
      }
      const error: unknown = reason._tag === "Fail" ? reason.error : reason.defect;
      if (ErrorReporter.isIgnored(error)) {
        continue;
      }
      if (Predicate.isObject(error)) {
        if (reportedToSentry.has(error)) {
          continue;
        }
        reportedToSentry.add(error);
      }
      // Workers Logs only shows failures that reach the console.
      console.error(error);
      captureException(error, { mechanism: { handled: false, type: "auto.function.effect" } });
    }
  },
};

export const SentryErrorReporterLayer = ErrorReporter.layer([sentryErrorReporter], {
  mergeWithExisting: true,
});

// Outgoing requests go to third-party sites, some behind bot protection, so
// trace headers are not added to them.
const HttpClientLayer = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.succeed(HttpClient.TracerPropagationEnabled, false),
);

// Each level goes to the matching console method, so Workers Logs and
// Sentry's console integration keep the level.
const LoggerLayer = Logger.layer([Logger.withLeveledConsole(Logger.formatStructured)]);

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
    Layer.provideMerge(Layer.mergeAll(SentryTracerLayer, SentryErrorReporterLayer, LoggerLayer)),
  );

export type AppServices = Layer.Success<ReturnType<typeof makeAppLayer>>;
