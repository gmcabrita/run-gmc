import { captureException } from "@sentry/cloudflare";
import { Clock, Effect, Option, Schema } from "effect";
import { GenericCacheKv } from "@platform/Kv";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { WorkerEnv } from "@platform/WorkerEnv";
import { USERAGENT } from "@rss/common";
import type { LetterboxdUsername } from "./accounts";

const LETTERBOXD_EXPORT_URL = "https://letterboxd.com/data/export/";
const LETTERBOXD_REQUEST_TIMEOUT = "30 seconds";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_DAY_SECONDS = ONE_DAY_MS / 1000;

const LetterboxdExportMetadata = Schema.Struct({ downloadedAt: Schema.Finite });

const decodeLetterboxdExportMetadata = Schema.decodeUnknownOption(LetterboxdExportMetadata);

// Value of each account's `letterboxd.user` session cookie.
const LETTERBOXD_COOKIES: Record<LetterboxdUsername, (env: Env) => string> = {
  gmcabrita: (env) => env.LETTERBOXD_GMCABRITA_COOKIE,
  rafaider: (env) => env.LETTERBOXD_RAFAIDER_COOKIE,
};

export function getLetterboxdExportKvKey(username: LetterboxdUsername): string {
  return `letterboxd:${username}:export`;
}

// Holds a hash of the cookie Letterboxd last rejected. Changing the secret
// retries at once; otherwise the next attempt waits until the key expires.
export function getLetterboxdRejectedCookieKvKey(username: LetterboxdUsername): string {
  return `letterboxd:${username}:rejected-cookie`;
}

export class LetterboxdAuthError extends Schema.TaggedError<
  LetterboxdAuthError,
  { readonly brand: unique symbol }
>()("LetterboxdAuthError", { message: Schema.String }) {}

export class LetterboxdExportError extends Schema.TaggedError<
  LetterboxdExportError,
  { readonly brand: unique symbol }
>()("LetterboxdExportError", { message: Schema.String }) {}

// Letterboxd answers an invalid session cookie with a 200 HTML page instead of
// the zip, so the content type is the auth signal.
const downloadLetterboxdExport = Effect.fn("letterboxd.downloadExport")(function* (
  username: LetterboxdUsername,
  cookie: string,
) {
  const relay = yield* RelayHttpClient;
  return yield* Effect.gen(function* () {
    const response = yield* relay.get(LETTERBOXD_EXPORT_URL, {
      headers: { cookie: `letterboxd.user=${cookie}`, "user-agent": USERAGENT },
    });
    const { status } = response;
    const ok = status >= 200 && status < 300;
    const contentType = response.headers["content-type"] ?? "";

    if (status === 401 || (ok && !contentType.startsWith("application/zip"))) {
      return yield* new LetterboxdAuthError({
        message: `Letterboxd export for ${username} rejected the session cookie (${status}, ${contentType})`,
      });
    }
    if (!ok) {
      return yield* new LetterboxdExportError({
        message: `Letterboxd export for ${username} failed with ${status}`,
      });
    }

    return yield* response.arrayBuffer;
  }).pipe(Effect.timeout(LETTERBOXD_REQUEST_TIMEOUT));
});

// The Kv service reads values with metadata as text only, which would corrupt the zip.
const getCachedExport = Effect.fn("letterboxd.getCachedExport")(function* (key: string) {
  const kv = yield* GenericCacheKv;
  const { metadata, value } = yield* kv.getArrayBufferWithMetadata(key);
  return {
    downloadedAt: Option.map(decodeLetterboxdExportMetadata(metadata), (m) => m.downloadedAt),
    zip: value,
  };
});

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Downloads at most once per day after a successful download. Failures are
// reported to Sentry and the last good export is served. Other failures retry
// on the next request; a rejected cookie is not retried for a day.
export const getLetterboxdExport = Effect.fn("letterboxd.getExport")(function* (
  username: LetterboxdUsername,
) {
  const env = yield* WorkerEnv;
  const kv = yield* GenericCacheKv;
  const now = yield* Clock.currentTimeMillis;
  const exportKey = getLetterboxdExportKvKey(username);
  const rejectedCookieKey = getLetterboxdRejectedCookieKvKey(username);
  const cookie = LETTERBOXD_COOKIES[username](env);
  const cached = yield* getCachedExport(exportKey);
  if (
    Option.isSome(cached.zip) &&
    Option.isSome(cached.downloadedAt) &&
    now - cached.downloadedAt.value < ONE_DAY_MS
  ) {
    return cached.zip;
  }

  const cookieHash = yield* Effect.promise(() => sha256Hex(cookie));
  const rejectedCookie = yield* kv.get(rejectedCookieKey);
  if (Option.contains(rejectedCookie, cookieHash)) {
    return cached.zip;
  }

  return yield* downloadLetterboxdExport(username, cookie).pipe(
    Effect.tap((zip) => kv.put(exportKey, zip, { metadata: { downloadedAt: now } })),
    Effect.asSome,
    Effect.catch((error) =>
      Effect.gen(function* () {
        yield* Effect.sync(() => captureException(error));
        if (error._tag === "LetterboxdAuthError") {
          yield* kv.put(rejectedCookieKey, cookieHash, { expirationTtl: ONE_DAY_SECONDS });
        }
        return cached.zip;
      }),
    ),
  );
});
