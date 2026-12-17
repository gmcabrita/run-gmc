import { Effect } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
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
      ),
  ),
);
