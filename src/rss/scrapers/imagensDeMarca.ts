import { Clock, Effect, Schema } from "effect";
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.imagensdemarca.pt/";
const API_URL = "https://repeater.bondlayer.com/fetch";

const ImageValueSchema = Schema.Struct({ all: Schema.String });
const OptionalImageValueSchema = Schema.optional(Schema.NullOr(ImageValueSchema));
const ImagensDeMarcaPayloadSchema = Schema.Struct({
  items: Schema.Array(
    Schema.Struct({
      _slug: Schema.Struct({ all: Schema.String }),
      _title: Schema.Struct({ all: Schema.String }),
      datetime_cB1vB7YcXz: Schema.optional(Schema.NullOr(Schema.String)),
      id: Schema.String,
      image_cHyPyUtO1f: OptionalImageValueSchema,
      image_crJeRfSWfz: OptionalImageValueSchema,
      image_cSyfYQnEab: OptionalImageValueSchema,
    }),
  ),
});

type ImagensDeMarcaPayload = typeof ImagensDeMarcaPayloadSchema.Type;

export function parse(json: ImagensDeMarcaPayload, now: Date = new Date()): RSSData {
  const entries: Array<RSSEntry> = json.items
    .flatMap((post) => {
      const publishedAt = post.datetime_cB1vB7YcXz;
      if (!publishedAt) {
        return [];
      }

      const publishedDate = new Date(publishedAt);
      if (Number.isNaN(publishedDate.getTime()) || publishedDate >= now) {
        return [];
      }

      const link = new URL(`artigo/${post._slug.all}`, BASE_URL).href;
      const imageUrl = (post.image_cHyPyUtO1f || post.image_cSyfYQnEab || post.image_crJeRfSWfz)
        ?.all;

      return [
        {
          datetime: publishedDate,
          id: post.id,
          imageURL: imageUrl && imageUrl !== "" ? imageUrl : undefined,
          link,
          text: post._title.all,
          title: post._title.all,
        },
      ];
    })
    .filter(isValidRSSEntry);

  return {
    description: "Imagens de Marca News",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Imagens de Marca",
  };
}

const REQUEST_BODY = {
  locale: "pt",
  projectId: "nb1nraet4m",
  repeater: {
    collection: "cS1WZNnN6W",
    filters: [],
    limit: { enabled: false, end: "", start: "0" },
    page: 1,
    pagination: {
      enabled: true,
      marginPagesDisplayed: 0,
      pageRangeDisplayed: 6,
      perPage: "100",
    },
    userSorts: {
      attr: "datetime_cB1vB7YcXz",
      direction: "desc",
      origin: "filters",
    },
  },
  target: "production",
};

export const get = Effect.gen(function* () {
  const response = yield* HttpClient.post(API_URL, {
    body: HttpBody.jsonUnsafe(REQUEST_BODY),
    headers: { "user-agent": USERAGENT },
  });
  const json = yield* HttpClientResponse.schemaBodyJson(ImagensDeMarcaPayloadSchema)(response);
  const now = yield* Clock.currentTimeMillis;
  return parse(json, new Date(now));
});
