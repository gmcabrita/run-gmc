import { Effect, Layer, ManagedRuntime } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { ApiLayer } from "./http";
import { SelfFetch } from "@platform/SelfFetch";
import { makeAppLayer } from "./runtime";
import type { AppServices } from "./runtime";

export interface Worker {
  readonly fetch: (request: Request) => Promise<Response>;
  readonly runtime: ManagedRuntime.ManagedRuntime<AppServices | SelfFetch, never>;
}

export const makeWorker = (env: Env): Worker => {
  // SelfFetch calls the HTTP handler, which is built from the same layer below.
  const handlerReady = Promise.withResolvers<(request: Request) => Promise<Response>>();
  const selfFetchLayer = Layer.succeed(SelfFetch, (request: Request) =>
    Effect.promise(async () => (await handlerReady.promise)(request)),
  );
  const appLayer = Layer.mergeAll(makeAppLayer(env), selfFetchLayer);
  const runtime = ManagedRuntime.make(appLayer);
  const web = HttpRouter.toWebHandler(
    ApiLayer.pipe(Layer.provideMerge(appLayer), Layer.provide(HttpServer.layerServices)),
    { disableLogger: true, memoMap: runtime.memoMap },
  );
  const fetch = (request: Request) => web.handler(request);
  handlerReady.resolve(fetch);
  return { fetch, runtime };
};

// Env is the same object for every invocation of an isolate. Layers hold only
// bindings, never request-scoped I/O, so one runtime serves every invocation.
const workers = new WeakMap<Env, Worker>();

export const getWorker = (env: Env): Worker => {
  let worker = workers.get(env);
  if (worker === undefined) {
    worker = makeWorker(env);
    workers.set(env, worker);
  }
  return worker;
};
