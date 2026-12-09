import { DateTime, Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { Mailer } from "@email";
import { EmailIdempotencyKv } from "@platform/Kv";
import { USERAGENT, decodeHtmlEntities } from "@rss/common";

const NOTIFICATION_EMAIL = "goncalo.mendes.cabrita@gmail.com";
// Keep the daily idempotency keys a bit longer than one UTC day, then let KV drop them.
const DAILY_IDEMPOTENCY_TTL_SECONDS = 2 * 24 * 60 * 60;
// The join page shows one of these texts while nobody can join the beta. Any page
// without them counts as open. Apostrophes are compared in their straight form.
const BETA_CLOSED_TEXTS = [
  // No free tester slots.
  "This beta is full.",
  // The developer stopped new joins.
  "This beta isn't accepting any new testers right now.",
] as const;

// Public TestFlight link ids, from `https://testflight.apple.com/join/<id>`.
export const TESTFLIGHT_BETA_IDS: ReadonlyArray<string> = [];

export type TestflightBetaStatus = {
  closed: boolean;
  title: string;
};

export function getTestflightJoinUrl(id: string): string {
  return `https://testflight.apple.com/join/${id}`;
}

export function parseTestflightBetaPage(html: string): TestflightBetaStatus {
  const title = decodeHtmlEntities(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? "")
    .replace(/\s*-\s*TestFlight\s*-\s*Apple\s*$/, "")
    .trim();
  // Decode entities and straighten curly apostrophes so `isn&rsquo;t`, `isn&#8217;t`
  // and `isn’t` match. `decodeHtmlEntities` does not know `&rsquo;`.
  const text = decodeHtmlEntities(html.replaceAll(/&rsquo;/gi, "'")).replaceAll("\u2019", "'");
  return { closed: BETA_CLOSED_TEXTS.some((closedText) => text.includes(closedText)), title };
}

export function buildTestflightBetaEmail(url: string, title: string) {
  const name = title || url;
  return {
    body: `<p><a href="${url}">${name}</a> no longer says that the beta is full or closed to new testers.</p>`,
    subject: `[TestFlight] ${name} may have open slots`,
  };
}

export class TestflightError extends Schema.TaggedError<
  TestflightError,
  { readonly brand: unique symbol }
>()("TestflightError", { message: Schema.String, status: Schema.Int, url: Schema.String }) {}

export const checkTestflightBeta = Effect.fn("testflight.checkBeta")(function* (id: string) {
  const url = getTestflightJoinUrl(id);
  // Ask for English so the closed texts match.
  const response = yield* HttpClient.get(url, {
    headers: { "accept-language": "en-US,en;q=0.9", "user-agent": USERAGENT },
  });
  if (response.status < 200 || response.status >= 300) {
    return yield* new TestflightError({
      message: `TestFlight page ${url} returned ${response.status}`,
      status: response.status,
      url,
    });
  }
  const { closed, title } = parseTestflightBetaPage(yield* response.text);

  const today = DateTime.formatIsoDateUtc(yield* DateTime.now);
  const idempotencyKey = `testflight-${id}-${today}`;

  if (closed) {
    // Clear today's key so a beta that opens again later the same day emails again.
    // Read first so the every-5-minute check only spends a KV write after an email.
    const kv = yield* EmailIdempotencyKv;
    if ((yield* kv.get(idempotencyKey))._tag === "Some") {
      yield* kv.delete(idempotencyKey);
    }
    return { closed, emailed: false, title, url };
  }

  const mailer = yield* Mailer;
  const emailed = yield* mailer.sendIdempotent({
    ...buildTestflightBetaEmail(url, title),
    expirationTtl: DAILY_IDEMPOTENCY_TTL_SECONDS,
    idempotencyKey,
    to: NOTIFICATION_EMAIL,
  });
  return { closed, emailed, title, url };
});
