import { Clock, Effect, Schema, SchemaTransformation } from "effect";
import { HttpClientResponse } from "effect/http";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";
import { ensureOk } from "@platform/http";

const BASE_URL = "https://lbbonline.com/news?edition=international";
// `limit=48` is the page size that the lbbonline.com news page uses.
const API_URL = "https://lbbonline.com/api/news?edition=international&limit=48&sort=latest";
const IMAGE_BASE_URL = "https://d3q27bh1u24u2o.cloudfront.net";

const LbbOnlinePayloadSchema = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      date: Schema.String,
      id: Schema.Union([Schema.String, Schema.Finite]).pipe(
        Schema.decodeTo(
          Schema.String,
          SchemaTransformation.transform<string, string | number>({
            decode: String,
            encode: (id) => id,
          }),
        ),
      ),
      image: Schema.optional(Schema.NullOr(Schema.String)),
      slug: Schema.String,
      title: Schema.String,
    }),
  ),
});

type LbbOnlinePayload = typeof LbbOnlinePayloadSchema.Encoded;

export function parse(payload: LbbOnlinePayload, now: Date = new Date()): RSSData {
  return buildFeed(Schema.decodeSync(LbbOnlinePayloadSchema)(payload), now);
}

function buildFeed(json: typeof LbbOnlinePayloadSchema.Type, now: Date): RSSData {
  const entries: Array<RSSEntry> = json.items
    .filter((post) => new Date(post.date) < now)
    .map((post) => {
      const link = new URL(`news/${post.slug}`, BASE_URL).href;
      const imageUrl = post.image ? new URL(post.image, IMAGE_BASE_URL).href : undefined;

      return {
        datetime: new Date(post.date),
        id: post.id,
        imageURL: imageUrl,
        link,
        title: post.title,
      };
    })
    .filter(isValidRSSEntry);

  return {
    description: "Little Black Book",
    entries,
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "Little Black Book",
  };
}

// lbbonline.com sits behind a Cloudflare challenge. Direct requests get a 403.
// The relay passes the challenge when the request has a browser User-Agent.
export const get = Effect.gen(function* () {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(API_URL, {
    headers: { accept: "application/json", "user-agent": USERAGENT },
  });

  yield* ensureOk(response, () => `LBB request failed: ${response.status}`);

  const json = yield* HttpClientResponse.schemaBodyJson(LbbOnlinePayloadSchema)(response);
  const now = yield* Clock.currentTimeMillis;
  return buildFeed(json, new Date(now));
});
