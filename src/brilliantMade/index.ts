import { DateTime, Effect } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { Mailer } from "@email";
import { cancelBody } from "@platform/http";
import { EmailIdempotencyKv } from "@platform/Kv";
import { USERAGENT } from "@rss/common";

const NOTIFICATION_EMAIL = "goncalo.mendes.cabrita@gmail.com";
// Keep the daily idempotency keys a bit longer than one UTC day, then let KV drop them.
const DAILY_IDEMPOTENCY_TTL_SECONDS = 2 * 24 * 60 * 60;

// Brilliant Made redemption pages. While a store is closed, the page answers
// with a 302 to `<url>/sorry`. Any other response can mean the store is open.
export const BRILLIANT_MADE_STORES = [
  { name: "claudeCodePlushies", url: "https://app.brilliantmade.com/r/claude-code-plushies" },
  { name: "claudeCodeStickers", url: "https://app.brilliantmade.com/r/claude-code-stickers" },
] as const;

export type BrilliantMadeStore = (typeof BRILLIANT_MADE_STORES)[number];

export function isBrilliantMadeStoreClosed(status: number, location: string | null): boolean {
  return status === 302 && location !== null && location.includes("/sorry");
}

export function buildBrilliantMadeEmail(url: string, status: number, location: string | null) {
  const locationLine = location === null ? "" : `<p>Location: ${location}</p>`;
  return {
    body: `<p><a href="${url}">${url}</a> returned HTTP ${status}.</p>${locationLine}`,
    subject: `[Brilliant Made] ${url} may be open (HTTP ${status})`,
  };
}

export const checkBrilliantMadeStore = Effect.fn("brilliantMade.checkStore")(function* ({
  name,
  url,
}: BrilliantMadeStore) {
  // Read the redirect itself so the `/sorry` location stays visible.
  const response = yield* HttpClient.get(url, { headers: { "user-agent": USERAGENT } }).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
  );
  const location = response.headers.location ?? null;
  const { status } = response;
  yield* cancelBody(response);

  const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
  const idempotencyKey = `brilliant-made-${name}-${today}`;

  // Rate limited: the store state is unknown, so neither email nor clear the key.
  if (status === 429) {
    return { emailed: false, location, status, url };
  }

  if (isBrilliantMadeStoreClosed(status, location)) {
    // Clear today's key so a reopening later the same day emails again.
    // Read first so the every-5-minute check only spends a KV write after an email.
    const kv = yield* EmailIdempotencyKv;
    if ((yield* kv.get(idempotencyKey))._tag === "Some") {
      yield* kv.delete(idempotencyKey);
    }
    return { emailed: false, location, status, url };
  }

  const mailer = yield* Mailer;
  const emailed = yield* mailer.sendIdempotent({
    ...buildBrilliantMadeEmail(url, status, location),
    expirationTtl: DAILY_IDEMPOTENCY_TTL_SECONDS,
    idempotencyKey,
    to: NOTIFICATION_EMAIL,
  });
  return { emailed, location, status, url };
});
