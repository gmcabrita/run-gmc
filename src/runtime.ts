import { Effect, ErrorReporter, Layer, Logger, Predicate } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Mailer } from "@email";
import { EmailIdempotencyKv, GenericCacheKv, XCacheKv } from "@platform/Kv";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { WorkerEnv } from "@platform/WorkerEnv";

// Workers Issues records a handled failure, with its stack, when the console
// receives the Error object. Effect.logError would pass the structured logger's
// JSON copy instead.
export const reportError = (error: unknown) => Effect.sync(() => console.error(error));

const reportedErrors = new WeakSet<object>();

// Uncaught failures of the scheduled and email handlers reach Workers Issues
// as failed invocations. This reporter covers failures at Effect's HTTP
// boundary, which become 5xx responses without reaching the console.
// ErrorReporter.make hands its callback a prettified copy of each error, which
// drops AggregateError.errors, so the original failure is read from the cause.
const consoleErrorReporter: ErrorReporter.ErrorReporter = {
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
        if (reportedErrors.has(error)) {
          continue;
        }
        reportedErrors.add(error);
      }
      console.error(error);
    }
  },
};

export const ConsoleErrorReporterLayer = ErrorReporter.layer([consoleErrorReporter], {
  mergeWithExisting: true,
});

// Outgoing requests go to third-party sites, some behind bot protection, so
// trace headers are not added to them.
const HttpClientLayer = Layer.mergeAll(
  FetchHttpClient.layer,
  Layer.succeed(HttpClient.TracerPropagationEnabled, false),
);

// Each level goes to the matching console method, so Workers Logs keeps the level.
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
    Layer.provideMerge(Layer.mergeAll(ConsoleErrorReporterLayer, LoggerLayer)),
  );

export type AppServices = Layer.Success<ReturnType<typeof makeAppLayer>>;
