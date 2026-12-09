import { Clock, Effect, Option, Schema } from "effect";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { USERAGENT, isValidRSSEntry, lenientOptional } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://adage.com/news/";
const SITE_ORIGIN = "https://adage.com";
const CONTENT_CACHE_PATTERN = /Fusion\.contentCache=(\{[\s\S]*?\});Fusion\./;

const JsonRecordSchema = Schema.Record(Schema.String, Schema.Unknown);
const StoryFeedSectionSchema = Schema.Struct({
  data: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        content_elements: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
      }),
    ),
  ),
});
const OptionalTextSchema = lenientOptional(Schema.NullOr(Schema.String));
const AdAgeEntrySchema = Schema.Struct({
  canonical_url: OptionalTextSchema,
  description: lenientOptional(Schema.NullOr(Schema.Struct({ basic: OptionalTextSchema }))),
  display_date: OptionalTextSchema,
  first_publish_date: OptionalTextSchema,
  headlines: lenientOptional(Schema.NullOr(Schema.Struct({ basic: OptionalTextSchema }))),
  promo_items: lenientOptional(
    Schema.NullOr(
      Schema.Struct({
        basic: lenientOptional(Schema.NullOr(Schema.Struct({ url: OptionalTextSchema }))),
      }),
    ),
  ),
  publish_date: OptionalTextSchema,
  website_url: OptionalTextSchema,
  websites: lenientOptional(
    Schema.NullOr(
      Schema.Struct({
        adage: lenientOptional(Schema.NullOr(Schema.Struct({ website_url: OptionalTextSchema }))),
      }),
    ),
  ),
});

const decodeJsonRecord = Schema.decodeUnknownOption(JsonRecordSchema);
const decodeStoryFeedSection = Schema.decodeUnknownOption(StoryFeedSectionSchema);
const decodeAdAgeEntry = Schema.decodeUnknownOption(AdAgeEntrySchema);
const decodeContentCache = Schema.decodeUnknownOption(Schema.fromJsonString(JsonRecordSchema));

type AdAgeContentCache = typeof JsonRecordSchema.Type;
type AdAgeEntry = typeof AdAgeEntrySchema.Type;

export class AdAgeNewsError extends Schema.TaggedError<
  AdAgeNewsError,
  { readonly brand: unique symbol }
>()("AdAgeNewsError", { message: Schema.String }) {}

function getEntries(cache: AdAgeContentCache): Array<AdAgeEntry> {
  const sections = decodeJsonRecord(cache["story-feed-sections"]);
  if (Option.isNone(sections)) {
    return [];
  }

  return Object.values(sections.value).flatMap((section) =>
    Option.match(decodeStoryFeedSection(section), {
      onNone: () => [],
      onSome: ({ data }) =>
        (data?.content_elements ?? []).flatMap((entry) => Option.toArray(decodeAdAgeEntry(entry))),
    }),
  );
}

function getEntryLink(entry: AdAgeEntry): string | undefined {
  const path = entry.website_url ?? entry.websites?.adage?.website_url ?? entry.canonical_url;

  if (!path || path.trim() === "") {
    return undefined;
  }

  return new URL(path, SITE_ORIGIN).toString();
}

function getEntryTitle(entry: AdAgeEntry): string | undefined {
  return entry.headlines?.basic?.trim() || undefined;
}

function getEntryText(entry: AdAgeEntry, title: string): string {
  const description = entry.description?.basic?.trim();
  return description && description !== "" ? description : title;
}

function getEntryImageURL(entry: AdAgeEntry): string | undefined {
  return entry.promo_items?.basic?.url?.trim() || undefined;
}

function parseEntryDate(entry: AdAgeEntry): Date | undefined {
  const rawDate = entry.display_date ?? entry.publish_date ?? entry.first_publish_date;
  if (!rawDate) {
    return undefined;
  }

  const parsed = new Date(rawDate);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function parseContentCache(html: string): AdAgeContentCache {
  const match = html.match(CONTENT_CACHE_PATTERN);
  const contentCache = match?.[1];
  if (!contentCache) {
    throw new AdAgeNewsError({ message: "Missing Fusion.contentCache payload" });
  }

  return Option.getOrThrowWith(
    decodeContentCache(contentCache),
    () => new AdAgeNewsError({ message: "Invalid Fusion.contentCache payload" }),
  );
}

// Throws `AdAgeNewsError` when the page has no readable content cache.
export function parse(html: string, now: Date): RSSData {
  const contentCache = parseContentCache(html);

  const entries: Array<RSSEntry> = getEntries(contentCache)
    .flatMap((entry) => {
      const link = getEntryLink(entry);
      const title = getEntryTitle(entry);
      const datetime = parseEntryDate(entry);

      if (!link || !title || (datetime && datetime > now)) {
        return [];
      }

      return [
        {
          datetime,
          id: link,
          imageURL: getEntryImageURL(entry),
          link,
          text: getEntryText(entry, title),
          title,
        },
      ];
    })
    .filter(isValidRSSEntry);

  return {
    description: "Latest News",
    entries,
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "Latest News - Ad Age",
  };
}

export const get = Effect.gen(function* () {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(BASE_URL, {
    headers: {
      accept: "text/html",
      "user-agent": USERAGENT,
    },
  });
  const html = yield* response.text;
  const now = new Date(yield* Clock.currentTimeMillis);

  return yield* Effect.try({
    catch: (error) =>
      error instanceof AdAgeNewsError ? error : new AdAgeNewsError({ message: String(error) }),
    try: () => parse(html, now),
  });
}).pipe(Effect.withSpan("adAgeNews.get"));
