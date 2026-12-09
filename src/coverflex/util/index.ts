import { Clock, Effect, Schema } from "effect";
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientError } from "effect/http";
import { GenericCacheKv } from "@platform/Kv";
import type { KvError } from "@platform/Kv";
import { WorkerEnv } from "@platform/WorkerEnv";
import { CoverflexAuthResponseSchema, CoverflexRenewResponseSchema } from "../schemas";
import type { CoverflexAuthResponse, CoverflexRenewResponse } from "../schemas";

export class CoverflexError extends Schema.TaggedError<
  CoverflexError,
  { readonly brand: unique symbol }
>()("CoverflexError", { message: Schema.String }) {}

// Maps the renew response to the login token shape that callers store.
export function toCoverflexAuthResponse({ data }: CoverflexRenewResponse): CoverflexAuthResponse {
  return { refresh_token: data.refresh_token, token: data.access_token };
}

const JwtPayloadSchema = Schema.Struct({
  exp: Schema.Finite,
});

const KV_TOKEN_KEY = "coverflex:token";
const KV_REFRESH_TOKEN_KEY = "coverflex:refresh_token";
const EXPIRY_BUFFER_SECONDS = 600; // 10 minutes

const SESSION_HEADERS = {
  accept: "application/json, text/plain, */*",
  "accept-language": "en-US,en;q=0.9,pt-PT;q=0.8,pt;q=0.7",
  "content-type": "application/json",
  priority: "u=1, i",
  "sec-ch-ua": '"Not)A;Brand";v="8", "Chromium";v="138", "Google Chrome";v="138"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"macOS"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-site",
};

function parseJwtExpiration(token: string): number {
  const parts = token.split(".");
  const encodedPayload = parts[1];
  if (parts.length !== 3 || !encodedPayload) {
    throw new Error("Invalid JWT format");
  }

  return Schema.decodeUnknownSync(JwtPayloadSchema)(JSON.parse(atob(encodedPayload))).exp;
}

const getExpirationTtl = Effect.fnUntraced(function* (token: string) {
  const exp = yield* Effect.try({
    catch: (cause) =>
      new CoverflexError({ message: cause instanceof Error ? cause.message : String(cause) }),
    try: () => parseJwtExpiration(token),
  });
  const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const ttl = exp - now - EXPIRY_BUFFER_SECONDS;
  return Math.max(ttl, 0);
});

const storeTokens = Effect.fnUntraced(function* (
  token: string,
  refreshToken: string,
): Effect.fn.Return<void, CoverflexError | KvError, GenericCacheKv> {
  const kv = yield* GenericCacheKv;
  const tokenTtl = yield* getExpirationTtl(token);
  const refreshTokenTtl = yield* getExpirationTtl(refreshToken);

  const puts: Array<Effect.Effect<void, KvError>> = [];

  if (tokenTtl > 0) {
    puts.push(kv.put(KV_TOKEN_KEY, token, { expirationTtl: tokenTtl }));
  }

  if (refreshTokenTtl > 0) {
    puts.push(kv.put(KV_REFRESH_TOKEN_KEY, refreshToken, { expirationTtl: refreshTokenTtl }));
  }

  yield* Effect.all(puts, { concurrency: "unbounded", discard: true });
});

const refreshSession = Effect.fn("coverflex.refreshSession")(function* (refreshToken: string) {
  const response = yield* HttpClient.post(
    "https://menhir-api.coverflex.com/api/employee/sessions/renew",
    { headers: { ...SESSION_HEADERS, authorization: `Bearer ${refreshToken}` } },
  );

  if (response.status < 200 || response.status >= 300) {
    return yield* new CoverflexError({ message: `Refresh failed: ${response.status}` });
  }

  return toCoverflexAuthResponse(
    yield* HttpClientResponse.schemaBodyJson(CoverflexRenewResponseSchema)(response),
  );
});

const loginWithCredentials = Effect.fn("coverflex.loginWithCredentials")(function* () {
  const env = yield* WorkerEnv;
  const response = yield* HttpClient.post(
    "https://menhir-api.coverflex.com/api/employee/sessions",
    {
      body: HttpBody.text(
        JSON.stringify({
          email: env.COVERFLEX_EMAIL,
          password: env.COVERFLEX_PASSWORD,
          user_agent_token: env.COVERFLEX_USER_AGENT_TOKEN,
        }),
        "application/json",
      ),
      headers: SESSION_HEADERS,
    },
  );

  if (response.status < 200 || response.status >= 300) {
    return yield* new CoverflexError({ message: `Login failed: ${response.status}` });
  }

  return yield* HttpClientResponse.schemaBodyJson(CoverflexAuthResponseSchema)(response);
});

export const getAuthenticationToken: Effect.Effect<
  string,
  CoverflexError | KvError | HttpClientError.HttpClientError | Schema.SchemaError,
  HttpClient.HttpClient | GenericCacheKv | WorkerEnv
> = Effect.gen(function* () {
  const kv = yield* GenericCacheKv;

  const cachedToken = yield* kv.get(KV_TOKEN_KEY);
  if (cachedToken._tag === "Some" && cachedToken.value) {
    return cachedToken.value;
  }

  const cachedRefreshToken = yield* kv.get(KV_REFRESH_TOKEN_KEY);
  if (cachedRefreshToken._tag === "Some" && cachedRefreshToken.value) {
    const refreshed = yield* Effect.option(
      Effect.gen(function* () {
        const authResponse = yield* refreshSession(cachedRefreshToken.value);
        yield* storeTokens(authResponse.token, authResponse.refresh_token);
        return authResponse.token;
      }),
    );
    if (refreshed._tag === "Some") {
      return refreshed.value;
    }
    // Refresh failed, fall through to full login
  }

  const authResponse = yield* loginWithCredentials();
  yield* storeTokens(authResponse.token, authResponse.refresh_token);
  return authResponse.token;
}).pipe(Effect.withSpan("coverflex.getAuthenticationToken"));
