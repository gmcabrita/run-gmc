import { Effect, References } from "effect";
import { HttpClient, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { WorkerEnv } from "@platform/WorkerEnv";
import { Api } from "../api";
import { runRssHealthcheckAndReport } from "./healthcheck";
import { listRoutes, renderRouteIndex } from "./routes";

export const SystemHandlers = HttpApiBuilder.group(Api, "system", (handlers) =>
  Effect.succeed(
    handlers
      .handle("index", () => Effect.succeed(renderRouteIndex(listRoutes())))
      .handle("healthcheck", () =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest;
          // originalUrl is the full URL of the Worker request.
          const summary = yield* runRssHealthcheckAndReport(new URL(request.originalUrl).origin);
          return yield* HttpServerResponse.json(summary, {
            status: summary.summary.failed === 0 ? 200 : 503,
          });
        }).pipe(Effect.orDie),
      )
      .handle("sentryDebugThrowError", () =>
        Effect.gen(function* () {
          const env = yield* WorkerEnv;
          return yield* Effect.die(new Error(`😵‍💫 im an error on ${env.ENVIRONMENT}`));
        }),
      )
      .handle("sentryDebugLog", () =>
        Effect.gen(function* () {
          yield* Effect.logDebug("Debug log!");
          yield* Effect.log("Normal log!");
          yield* Effect.logError("Error log!");
          return "Logged something!";
        }).pipe(Effect.provideService(References.MinimumLogLevel, "Debug")),
      )
      .handle("sentryDebugTracing", () =>
        HttpClient.get("https://goncalo.mendescabrita.com").pipe(
          Effect.as("Fetched something!"),
          Effect.orDie,
        ),
      ),
  ),
);
