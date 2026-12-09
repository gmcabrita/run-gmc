import { TEXT_CONTENT_TYPE } from "@platform/responses";
import { Effect, Layer, ManagedRuntime } from "effect";
import { FindMyWay, HttpRouter, HttpServer } from "effect/http";
import { SelfFetch } from "@platform/SelfFetch";
import { ApiLayer } from "./http";
import { makeAppLayer } from "./runtime";
import type { AppServices } from "./runtime";

export interface Worker {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly runtime: ManagedRuntime.ManagedRuntime<AppServices | SelfFetch, never>;
}

// Effect answers unmatched routes and defects with empty bodies; these keep the
// text bodies the Hono app sent.
const FALLBACK_BODIES = new Map([
  [404, "404 Not Found"],
  [500, "Internal Server Error"],
]);

const withFallbackBody = (response: Response): Response => {
  const body = FALLBACK_BODIES.get(response.status);
  if (body === undefined || response.body !== null) {
    return response;
  }
  return new Response(body, {
    headers: {
      ...Object.fromEntries(response.headers),
      "content-type": TEXT_CONTENT_TYPE,
    },
    status: response.status,
  });
};

export const makeWorker = (env: Env): Worker => {
  const selfFetchLayer = Layer.succeed(SelfFetch, (request: Request) =>
    Effect.promise(() => handle(request)),
  );
  const appLayer = Layer.mergeAll(makeAppLayer(env), selfFetchLayer);
  const runtime = ManagedRuntime.make(appLayer);
  const web = HttpRouter.toWebHandler(
    ApiLayer.pipe(Layer.provideMerge(appLayer), Layer.provide(HttpServer.layerServices)),
    {
      disableLogger: true,
      memoMap: runtime.memoMap,
      // Hono matched paths exactly: no case folding and no trailing-slash aliases.
      routerConfig: FindMyWay.strictConfig,
    },
  );
  const handle = async (request: Request): Promise<Response> =>
    withFallbackBody(await web.handler(request));
  return { fetch: handle, runtime };
};

// One Worker per isolate. `withSentry` hands each invocation a new proxy over
// the same bindings, so the first env is kept rather than keyed by identity.
// Layers hold only bindings, never request-scoped I/O.
let worker: Worker | undefined;

export const getWorker = (env: Env): Worker => {
  worker ??= makeWorker(env);
  return worker;
};
