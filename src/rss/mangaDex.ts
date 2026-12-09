import { Effect, Option, Schema } from "effect";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { isValidRSSEntry, lenientOptional } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const MANGADEX_API_URL = "https://api.mangadex.org";
const MANGADEX_SITE_URL = "https://mangadex.org";
const DEFAULT_CONTENT_RATINGS: ReadonlyArray<MangaDexContentRating> = [
  "safe",
  "suggestive",
  "erotica",
  "pornographic",
];

export type MangaDexContentRating = "safe" | "suggestive" | "erotica" | "pornographic";

export interface MangaDexFeedConfig {
  contentRatings?: ReadonlyArray<MangaDexContentRating>;
  description?: string;
  excludedGroupIds?: ReadonlyArray<string>;
  feedTitle?: string;
  includeUnavailable?: boolean;
  language: string;
  limit?: number;
  mangaId: string;
  mangaSlug?: string;
  mangaTitle: string;
}

const OptionalTextSchema = lenientOptional(Schema.NullOr(Schema.String));
const MangaDexRelationshipSchema = Schema.Struct({
  attributes: Schema.Struct({
    name: Schema.String,
  }),
  type: Schema.String,
});
const MangaDexChapterPayloadSchema = Schema.Struct({
  attributes: Schema.Struct({
    chapter: OptionalTextSchema,
    publishAt: OptionalTextSchema,
    title: OptionalTextSchema,
    volume: OptionalTextSchema,
  }),
  id: Schema.String,
  relationships: Schema.Array(Schema.Unknown),
});
const MangaDexFeedPayloadSchema = Schema.Struct({
  data: Schema.Unknown,
});
const MangaDexFeedDataSchema = Schema.Struct({
  data: Schema.Array(Schema.Unknown),
});

const decodeRelationship = Schema.decodeUnknownOption(MangaDexRelationshipSchema);
const decodeChapterPayload = Schema.decodeUnknownOption(MangaDexChapterPayloadSchema);
const decodeFeedPayload = Schema.decodeUnknownOption(MangaDexFeedPayloadSchema);
const decodeFeedData = Schema.decodeUnknownOption(MangaDexFeedDataSchema);

export type MangaDexFeedPayload = typeof MangaDexFeedPayloadSchema.Type;
type MangaDexChapterPayload = typeof MangaDexChapterPayloadSchema.Type;

export class MangaDexError extends Schema.TaggedError<
  MangaDexError,
  { readonly brand: unique symbol }
>()("MangaDexError", { message: Schema.String }) {}

interface MangaDexChapter {
  chapter?: string;
  id: string;
  publishedAt?: Date;
  scanlationGroups: Array<string>;
  title?: string;
  volume?: string;
}

const EMPTY_MANGADEX_PAYLOAD = { data: [] } satisfies MangaDexFeedPayload;

function normalizeOptionalText(value: string | null | undefined): string | undefined {
  return value && value.length > 0 ? value : undefined;
}

function parseOptionalDate(value: string | null | undefined): Date | undefined {
  const rawDate = normalizeOptionalText(value);
  if (!rawDate) {
    return undefined;
  }

  const date = new Date(rawDate);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function readChapter(payload: MangaDexChapterPayload): MangaDexChapter | undefined {
  const id = normalizeOptionalText(payload.id);
  if (!id) {
    return undefined;
  }

  return {
    chapter: normalizeOptionalText(payload.attributes.chapter),
    id,
    publishedAt: parseOptionalDate(payload.attributes.publishAt),
    scanlationGroups: payload.relationships.flatMap((relationship) => {
      const result = decodeRelationship(relationship);
      if (Option.isNone(result) || result.value.type !== "scanlation_group") {
        return [];
      }

      const name = normalizeOptionalText(result.value.attributes.name);
      return name ? [name] : [];
    }),
    title: normalizeOptionalText(payload.attributes.title),
    volume: normalizeOptionalText(payload.attributes.volume),
  };
}

function readChapters(payload: MangaDexFeedPayload): Array<MangaDexChapter> {
  const feed = decodeFeedData(payload);
  if (Option.isNone(feed)) {
    return [];
  }

  return feed.value.data.flatMap((chapter) => {
    const chapterPayload = decodeChapterPayload(chapter);
    if (Option.isNone(chapterPayload)) {
      return [];
    }

    const parsedChapter = readChapter(chapterPayload.value);
    return parsedChapter ? [parsedChapter] : [];
  });
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getMangaUrl(config: MangaDexFeedConfig): string {
  const slug = config.mangaSlug ? `/${encodeURIComponent(config.mangaSlug)}` : "";
  return `${MANGADEX_SITE_URL}/title/${encodeURIComponent(config.mangaId)}${slug}`;
}

export function buildMangaDexFeedUrl(config: MangaDexFeedConfig): string {
  const url = new URL(`/manga/${encodeURIComponent(config.mangaId)}/feed`, MANGADEX_API_URL);
  url.searchParams.append("translatedLanguage[]", config.language);

  for (const groupId of config.excludedGroupIds ?? []) {
    url.searchParams.append("excludedGroups[]", groupId);
  }

  url.searchParams.set("limit", String(config.limit ?? 10));
  url.searchParams.append("includes[]", "scanlation_group");
  url.searchParams.append("includes[]", "manga");
  url.searchParams.set("order[volume]", "desc");
  url.searchParams.set("order[chapter]", "desc");
  url.searchParams.set("offset", "0");

  for (const contentRating of config.contentRatings ?? DEFAULT_CONTENT_RATINGS) {
    url.searchParams.append("contentRating[]", contentRating);
  }

  url.searchParams.set("includeUnavailable", config.includeUnavailable ? "1" : "0");
  return url.toString();
}

export function parseMangaDexFeed(
  payload: MangaDexFeedPayload,
  config: MangaDexFeedConfig,
): RSSData {
  const entries: Array<RSSEntry> = readChapters(payload)
    .map((chapter) => {
      const groupNames = chapter.scanlationGroups.join(", ") || "Unknown scanlation group";
      const chapterLabel = chapter.chapter ? `Chapter ${chapter.chapter}` : "Chapter";
      const title = `${config.mangaTitle} — ${chapterLabel}${chapter.title ? `: ${chapter.title}` : ""} — ${groupNames}`;
      const details = [
        `<strong>Scanlation group:</strong> ${escapeHtml(groupNames)}`,
        chapter.volume ? `<strong>Volume:</strong> ${escapeHtml(chapter.volume)}` : undefined,
        chapter.chapter ? `<strong>Chapter:</strong> ${escapeHtml(chapter.chapter)}` : undefined,
        chapter.title ? escapeHtml(chapter.title) : undefined,
      ].filter((detail): detail is string => detail !== undefined);

      return {
        datetime: chapter.publishedAt,
        id: chapter.id,
        link: `${MANGADEX_SITE_URL}/chapter/${chapter.id}`,
        text: details.join("<br>"),
        title,
      };
    })
    .filter(isValidRSSEntry);
  const mangaUrl = getMangaUrl(config);

  return {
    description: config.description ?? `${config.mangaTitle} chapter releases from MangaDex`,
    entries,
    id: mangaUrl,
    language: config.language,
    link: mangaUrl,
    title: config.feedTitle ?? `${config.mangaTitle} chapters`,
  };
}

export const getMangaDexFeed = Effect.fn("mangaDex.getFeed")(function* (
  config: MangaDexFeedConfig,
) {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(buildMangaDexFeedUrl(config), {
    headers: {
      accept: "application/json",
      "accept-language": config.language,
      // MangaDex returns 403 "Bot challenge not passed" to the relay's
      // browser fingerprint when no User-Agent is set. Plain mode passes.
      "x-relay-client": "plain",
    },
  });

  if (response.status < 200 || response.status >= 300) {
    return yield* new MangaDexError({ message: `MangaDex request failed: ${response.status}` });
  }

  const payload = decodeFeedPayload(yield* response.json);
  return parseMangaDexFeed(
    Option.getOrElse(payload, () => EMPTY_MANGADEX_PAYLOAD),
    config,
  );
});
