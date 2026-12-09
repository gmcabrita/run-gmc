import { Effect, Option, Schema } from "effect";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { isValidRSSEntry, WHATSAPP_USER_AGENT } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const SITE_URL = "https://www.reuters.com";
const SECTION_PATH = "/business/media-telecom/";
const BASE_URL = new URL(SECTION_PATH, SITE_URL).href;
const API_URL =
  "https://www.reuters.com/pf/api/v3/content/fetch/articles-by-section-alias-or-id-v1";
// Reuters sits behind DataDome bot protection. DataDome blocks Cloudflare IPs,
// and blocks browser User-Agents from the relay IP. It lets the WhatsApp link
// preview client through from the relay IP, but only with `Accept` and
// `Accept-Language`, and only without a browser TLS fingerprint or browser
// headers. `X-Relay-Client: plain` makes the relay skip its browser fingerprint.
const REQUEST_HEADERS = {
  Accept: "*/*",
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent": WHATSAPP_USER_AGENT,
  "X-Relay-Client": "plain",
};
const API_QUERY = {
  "arc-site": "reuters",
  fetch_type: "collection",
  offset: 0,
  requestId: 1,
  section_id: SECTION_PATH,
  size: "20",
  uri: SECTION_PATH,
  website: "reuters",
};

const OptionalTextSchema = Schema.optional(
  Schema.NullishOr(Schema.String).pipe(Schema.catchDecoding(() => Effect.succeedSome(undefined))),
);
const ReutersThumbnailSchema = Schema.Struct({
  url: Schema.String,
});
const ReutersArticlePayloadSchema = Schema.Struct({
  basic_headline: OptionalTextSchema,
  canonical_url: OptionalTextSchema,
  description: OptionalTextSchema,
  id: Schema.String,
  native: OptionalTextSchema,
  published_time: OptionalTextSchema,
  thumbnail: Schema.optional(Schema.Unknown),
  title: OptionalTextSchema,
  updated_time: OptionalTextSchema,
  web: OptionalTextSchema,
});
const ReutersApiPayloadSchema = Schema.Struct({
  result: Schema.Struct({
    articles: Schema.Array(Schema.Unknown),
  }),
});

const decodeThumbnail = Schema.decodeUnknownOption(ReutersThumbnailSchema);
const decodeArticlePayload = Schema.decodeUnknownOption(ReutersArticlePayloadSchema);
const decodeApiPayload = Schema.decodeUnknownOption(ReutersApiPayloadSchema);

export type ReutersApiPayload = typeof ReutersApiPayloadSchema.Type;
type ReutersArticlePayload = typeof ReutersArticlePayloadSchema.Type;

interface ReutersArticle {
  canonicalUrl?: string;
  description?: string;
  id: string;
  imageUrl?: string;
  publishedAt?: string;
  title?: string;
}

interface ReutersSectionResponse {
  articles: Array<ReutersArticle>;
}

const EMPTY_REUTERS_PAYLOAD = { result: { articles: [] } } satisfies ReutersApiPayload;

function normalizeOptionalText(value: string | null | undefined): string | undefined {
  return value && value.length > 0 ? value : undefined;
}

function normalizeText(value: string | undefined): string | undefined {
  return value?.replaceAll("\u00A0", " ").replaceAll(/\s+/g, " ").trim() || undefined;
}

function parseReutersArticle(payload: ReutersArticlePayload): ReutersArticle | undefined {
  const id = normalizeOptionalText(payload.id);
  if (!id) {
    return undefined;
  }

  const thumbnail = decodeThumbnail(payload.thumbnail);
  const title = normalizeText(
    normalizeOptionalText(payload.title) ??
      normalizeOptionalText(payload.basic_headline) ??
      normalizeOptionalText(payload.web) ??
      normalizeOptionalText(payload.native),
  );

  return {
    canonicalUrl: normalizeOptionalText(payload.canonical_url),
    description: normalizeText(normalizeOptionalText(payload.description)),
    id,
    imageUrl: Option.match(thumbnail, {
      onNone: () => undefined,
      onSome: ({ url }) => normalizeOptionalText(url),
    }),
    publishedAt:
      normalizeOptionalText(payload.published_time) ?? normalizeOptionalText(payload.updated_time),
    title,
  };
}

function readReutersResponse(payload: ReutersApiPayload): ReutersSectionResponse {
  const payloadResult = decodeApiPayload(payload);
  if (Option.isNone(payloadResult)) {
    return { articles: [] };
  }

  return {
    articles: payloadResult.value.result.articles.flatMap((article) => {
      const articleResult = decodeArticlePayload(article);
      if (Option.isNone(articleResult)) {
        return [];
      }

      const parsedArticle = parseReutersArticle(articleResult.value);
      return parsedArticle ? [parsedArticle] : [];
    }),
  };
}

function buildApiUrl() {
  const url = new URL(API_URL);
  url.searchParams.set("query", JSON.stringify(API_QUERY));
  url.searchParams.set("mxId", "00000000");
  url.searchParams.set("_website", "reuters");
  return url.toString();
}

export function parse(payload: ReutersApiPayload): RSSData {
  const response = readReutersResponse(payload);
  const entries: Array<RSSEntry> = response.articles
    .map((article) => {
      const link = article.canonicalUrl ? new URL(article.canonicalUrl, SITE_URL).href : "";
      const title = article.title ?? "";

      return {
        datetime: article.publishedAt ? new Date(article.publishedAt) : undefined,
        id: article.id,
        imageURL: article.imageUrl,
        link,
        text: article.description ?? title,
        title,
      };
    })
    .filter(isValidRSSEntry);

  return {
    description: "Reuters Media & Telecom news",
    entries,
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "Reuters - Media & Telecom",
  };
}

export class ReutersMediaTelecomError extends Schema.TaggedError<
  ReutersMediaTelecomError,
  { readonly brand: unique symbol }
>()("ReutersMediaTelecomError", { message: Schema.String }) {}

export const get = Effect.gen(function* () {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(buildApiUrl(), { headers: REQUEST_HEADERS });

  if (response.status < 200 || response.status >= 300) {
    return yield* new ReutersMediaTelecomError({
      message: `Reuters request failed: ${response.status}`,
    });
  }

  const payload = decodeApiPayload(yield* response.json);
  return parse(Option.getOrElse(payload, () => EMPTY_REUTERS_PAYLOAD));
}).pipe(Effect.withSpan("reutersMediaTelecom.get"));
