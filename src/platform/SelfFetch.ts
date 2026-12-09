import { Context } from "effect";
import type { Effect } from "effect";

// Sends a request through this Worker's own HTTP handler without a network
// round trip, as the RSS healthcheck does for every feed route.
export class SelfFetch extends Context.Service<
  SelfFetch,
  (request: Request) => Effect.Effect<Response>
>()("run-gmc/platform/SelfFetch") {}
