import { Effect, Option, Schema } from "effect";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { decodeHtmlEntities, isValidRSSEntry, USERAGENT } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const SITE_ORIGIN = "https://expresso.pt";
const BASE_URL = `${SITE_ORIGIN}/media-comunicacao`;
const API_URL =
  "https://expresso.pt/api/gs/expresso/v1/molecule/feed?categories=%2Fmedia-comunicacao&category=media-comunicacao&contentTypes=ARTICLE%2CSTREAM%2CNEWSLETTER%2CVIDEO&limit=20";

class ExpressoMediaError extends Schema.TaggedError<
  ExpressoMediaError,
  { readonly brand: unique symbol }
>()("ExpressoMediaError", { message: Schema.String }) {}

const ignoreInvalid = <S extends Schema.Top>(schema: S) =>
  Schema.optional(Schema.NullOr(schema)).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(undefined)),
  );

const OptionalTextSchema = ignoreInvalid(Schema.String);
const ExpressoPictureSchema = Schema.Struct({
  urlLandscape: OptionalTextSchema,
  urlOriginal: OptionalTextSchema,
  urlThumbnail: OptionalTextSchema,
});
const OptionalExpressoPictureSchema = ignoreInvalid(ExpressoPictureSchema);
const ExpressoContentSchema = Schema.Struct({
  code: OptionalTextSchema,
  headlineTitle: OptionalTextSchema,
  lastModifiedDate: OptionalTextSchema,
  lead: OptionalTextSchema,
  link: OptionalTextSchema,
  picture: OptionalExpressoPictureSchema,
  publishedDate: OptionalTextSchema,
  tickerDescription: OptionalTextSchema,
  title: OptionalTextSchema,
  type: Schema.Literals(["ARTICLE", "STREAM", "NEWSLETTER", "VIDEO"]),
  uuid: OptionalTextSchema,
});
const ExpressoApiPayloadSchema = Schema.Struct({
  contents: Schema.Array(Schema.Unknown),
});

const decodeExpressoContent = Schema.decodeUnknownOption(ExpressoContentSchema);
const decodeExpressoApiPayload = Schema.decodeUnknownOption(ExpressoApiPayloadSchema);

export type ExpressoApiPayload = typeof ExpressoApiPayloadSchema.Type;
type ExpressoContent = typeof ExpressoContentSchema.Type;
type ExpressoPicture = typeof ExpressoPictureSchema.Type;

interface ExpressoEntry {
  datetime?: Date;
  id: string;
  imageURL?: string;
  link: string;
  text: string;
  title: string;
}

const EMPTY_EXPRESSO_PAYLOAD = { contents: [] } satisfies ExpressoApiPayload;

function normalizeText(value: string | null | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  return (
    decodeHtmlEntities(value.replaceAll(/<[^>]*>/g, " "))
      .replaceAll("\u00A0", " ")
      .replaceAll(/\s+/g, " ")
      .trim() || undefined
  );
}

function resolveUrl(value: string | null | undefined): string | undefined {
  const normalizedValue = normalizeText(value);
  if (!normalizedValue || !URL.canParse(normalizedValue, SITE_ORIGIN)) {
    return undefined;
  }

  return new URL(normalizedValue, SITE_ORIGIN).href;
}

function parseDate(value: string | null | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function readImageUrl(picture: ExpressoPicture | null | undefined): string | undefined {
  return (
    resolveUrl(picture?.urlLandscape) ??
    resolveUrl(picture?.urlOriginal) ??
    resolveUrl(picture?.urlThumbnail)
  );
}

function parseContent(content: ExpressoContent): ExpressoEntry | undefined {
  const link = resolveUrl(content.link);
  const title = normalizeText(content.title) ?? normalizeText(content.headlineTitle);
  if (!link || !title) {
    return undefined;
  }

  return {
    datetime: parseDate(content.publishedDate) ?? parseDate(content.lastModifiedDate),
    id: normalizeText(content.uuid) ?? normalizeText(content.code) ?? link,
    imageURL: readImageUrl(content.picture),
    link,
    text: normalizeText(content.lead) ?? normalizeText(content.tickerDescription) ?? title,
    title,
  };
}

export function parse(payload: ExpressoApiPayload): RSSData {
  const contents = Option.match(decodeExpressoApiPayload(payload), {
    onNone: () => [],
    onSome: (decoded) => decoded.contents,
  });
  const entries: Array<RSSEntry> = contents
    .flatMap((content) =>
      Option.toArray(decodeExpressoContent(content).pipe(Option.flatMapNullishOr(parseContent))),
    )
    .filter(isValidRSSEntry);

  return {
    description: "Expresso Media e Comunicação",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Expresso - Media e Comunicação",
  };
}

export const get = Effect.gen(function* () {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(API_URL, {
    headers: {
      accept: "application/json, text/plain, */*",
      referer: `${BASE_URL}/`,
      "user-agent": USERAGENT,
    },
  });

  if (response.status < 200 || response.status >= 300) {
    return yield* new ExpressoMediaError({
      message: `Expresso media request failed: ${response.status}`,
    });
  }

  const payload = decodeExpressoApiPayload(yield* response.json);
  return parse(Option.getOrElse(payload, () => EMPTY_EXPRESSO_PAYLOAD));
});
