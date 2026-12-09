import { Context, Effect, Layer, Option, Schema } from "effect";
import { WorkerEnv } from "./WorkerEnv";

export class KvError extends Schema.TaggedError<KvError, { readonly brand: unique symbol }>()(
  "KvError",
  {
    cause: Schema.Defect(),
    key: Schema.String,
    operation: Schema.Literals(["get", "put", "delete", "list"]),
  },
) {}

export interface KvPutOptions {
  // Seconds until the key expires. Omit to keep the key forever.
  readonly expirationTtl?: number;
  readonly metadata?: unknown;
}

export interface Kv {
  delete(key: string): Effect.Effect<void, KvError>;
  get(key: string): Effect.Effect<Option.Option<string>, KvError>;
  getArrayBuffer(key: string): Effect.Effect<Option.Option<ArrayBuffer>, KvError>;
  getArrayBufferWithMetadata(
    key: string,
  ): Effect.Effect<{ metadata: unknown; value: Option.Option<ArrayBuffer> }, KvError>;
  getWithMetadata(
    key: string,
  ): Effect.Effect<Option.Option<{ metadata: unknown; value: string }>, KvError>;
  listKeys(prefix: string): Effect.Effect<ReadonlyArray<string>, KvError>;
  put(
    key: string,
    value: string | ArrayBuffer | ArrayBufferView,
    options?: KvPutOptions,
  ): Effect.Effect<void, KvError>;
}

const attempt = <A>(operation: KvError["operation"], key: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    catch: (cause) => new KvError({ cause, key, operation }),
    try: run,
  });

const toPutOptions = (options: KvPutOptions | undefined): KVNamespacePutOptions => {
  const putOptions: KVNamespacePutOptions = {};
  if (options?.expirationTtl !== undefined) {
    putOptions.expirationTtl = options.expirationTtl;
  }
  if (options?.metadata !== undefined) {
    putOptions.metadata = options.metadata;
  }
  return putOptions;
};

export const makeKv = (namespace: KVNamespace): Kv => ({
  delete: (key) => attempt("delete", key, () => namespace.delete(key)),
  get: (key) =>
    attempt("get", key, () => namespace.get(key)).pipe(Effect.map(Option.fromNullishOr)),
  getArrayBuffer: (key) =>
    attempt("get", key, () => namespace.get(key, "arrayBuffer")).pipe(
      Effect.map(Option.fromNullishOr),
    ),
  getArrayBufferWithMetadata: (key) =>
    attempt("get", key, () => namespace.getWithMetadata(key, "arrayBuffer")).pipe(
      Effect.map(({ metadata, value }) => ({ metadata, value: Option.fromNullishOr(value) })),
    ),
  getWithMetadata: (key) =>
    attempt("get", key, () => namespace.getWithMetadata(key)).pipe(
      Effect.map(({ metadata, value }) =>
        value === null ? Option.none() : Option.some({ metadata, value }),
      ),
    ),
  listKeys: (prefix) =>
    attempt("list", prefix, async () => {
      const names: Array<string> = [];
      let cursor: string | undefined;
      do {
        const page = await namespace.list({ cursor, prefix });
        names.push(...page.keys.map(({ name }) => name));
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor !== undefined);
      return names;
    }),
  put: (key, value, options) =>
    attempt("put", key, () => namespace.put(key, value, toPutOptions(options))),
});

const layerFor = <Self>(
  service: Context.Key<Self, Kv>,
  select: (env: Env) => KVNamespace,
): Layer.Layer<Self, never, WorkerEnv> =>
  Layer.effect(
    service,
    Effect.map(WorkerEnv, (env) => makeKv(select(env))),
  );

export class EmailIdempotencyKv extends Context.Service<EmailIdempotencyKv, Kv>()(
  "run-gmc/platform/Kv/EmailIdempotencyKv",
) {
  static readonly layer = layerFor(EmailIdempotencyKv, (env) => env.RUN_GMC_EMAIL_IDEMPOTENCY_KV);
}

export class GenericCacheKv extends Context.Service<GenericCacheKv, Kv>()(
  "run-gmc/platform/Kv/GenericCacheKv",
) {
  static readonly layer = layerFor(GenericCacheKv, (env) => env.RUN_GMC_GENERIC_CACHE_KV);
}

export class XCacheKv extends Context.Service<XCacheKv, Kv>()("run-gmc/platform/Kv/XCacheKv") {
  static readonly layer = layerFor(XCacheKv, (env) => env.RUN_GMC_X_CACHE_KV);
}
