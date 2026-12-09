import { Effect, Schema } from "effect";
import { FetchHttpClient, Headers, HttpClient, HttpClientResponse } from "effect/http";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.ucicinemas.pt/promocoes/";
const API_URL =
  "https://www.ucicinemas.pt/api/omnia/v1/pageList?friendly=/promocoes/&properties=promotionImage&properties=header&properties=introText";
const IMAGE_BASE_URL = "https://www.ucicinemas.pt";

const UciPromocoesPayloadSchema = Schema.Array(
  Schema.Struct({
    createDate: Schema.String,
    header: Schema.optional(Schema.NullOr(Schema.String)),
    introText: Schema.optional(Schema.NullOr(Schema.String)),
    name: Schema.String,
    nodeId: Schema.Finite,
    promotionImage: Schema.optional(Schema.NullOr(Schema.Struct({ desktop: Schema.String }))),
    url: Schema.String,
  }),
);

type UciPromocoesPayload = typeof UciPromocoesPayloadSchema.Type;

export class UciPromocoesError extends Schema.TaggedError<
  UciPromocoesError,
  { readonly brand: unique symbol }
>()("UciPromocoesError", { message: Schema.String }) {}

export function parse(json: UciPromocoesPayload): RSSData {
  const entries: Array<RSSEntry> = json
    .map((promo) => {
      const link = new URL(promo.url, BASE_URL).href;
      const imageUrl = promo.promotionImage?.desktop
        ? new URL(promo.promotionImage.desktop, IMAGE_BASE_URL).href
        : undefined;

      // Strip HTML tags from introText for the text field
      const text = promo.introText?.replaceAll(/<[^>]*>/g, "").trim();

      return {
        datetime: new Date(promo.createDate),
        id: String(promo.nodeId),
        imageURL: imageUrl,
        link,
        text,
        title: promo.header || promo.name,
      };
    })
    .filter(isValidRSSEntry);

  return {
    description: "Promoções UCI Cinemas Portugal",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "UCI Cinemas - Promoções",
  };
}

export const get = Effect.gen(function* () {
  const baseHeaders = Headers.fromInput({
    accept: "application/json, text/plain, */*",
    "user-agent": USERAGENT,
  });

  let currentUrl = API_URL;
  const cookies: Array<string> = [];
  const maxRedirects = 10;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const headers =
      cookies.length > 0 ? Headers.set(baseHeaders, "cookie", cookies.join("; ")) : baseHeaders;

    const response = yield* HttpClient.get(currentUrl, { headers }).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
    );

    for (const { name, valueEncoded } of response.cookies.cookies) {
      const cookiePart = `${name}=${valueEncoded}`;
      if (!cookies.includes(cookiePart)) {
        cookies.push(cookiePart);
      }
    }

    // Follow redirects that include a destination.
    const isRedirect = response.status >= 300 && response.status < 400;
    const location = isRedirect ? response.headers.location : undefined;
    if (!location) {
      return parse(yield* HttpClientResponse.schemaBodyJson(UciPromocoesPayloadSchema)(response));
    }

    if (redirectCount === maxRedirects) {
      return yield* new UciPromocoesError({
        message: `Too many redirects while fetching ${API_URL}`,
      });
    }

    currentUrl = new URL(location, currentUrl).toString();
  }

  return yield* new UciPromocoesError({ message: `Failed to fetch ${API_URL}` });
}).pipe(Effect.withSpan("uciPromocoes.get"));
