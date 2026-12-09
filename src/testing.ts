import { env } from "cloudflare:workers";
import { Effect } from "effect";
import type { Layer } from "effect";
import { makeAppLayer } from "./runtime";
import type { AppServices } from "./runtime";

// The app layer over the Miniflare bindings from vitest.config.ts. `overrides`
// replaces individual bindings, for example secrets that tests do not load.
export const makeTestLayer = (overrides: Partial<Env> = {}) =>
  makeAppLayer({ ...env, ...overrides });

export const TestLayer = makeTestLayer();

export const runTest = <A, E>(
  effect: Effect.Effect<A, E, AppServices>,
  layer: Layer.Layer<AppServices> = TestLayer,
): Promise<A> => Effect.runPromise(Effect.provide(effect, layer));
