import { Effect, Option, Schema } from "effect";
import { HttpBody, HttpClient } from "effect/http";
import { isValidRSSEntry, USERAGENT } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const SITE_ORIGIN = "https://www.popmart.com";
const IMAGE_HOST = "prod-server-r2.popmart.com";
const IMAGE_WIDTH = 640;
const PAGE_URL = `${SITE_ORIGIN}/pt/new-arrivals`;
const API_URL = "https://prod-uk-online-api.popmart.com/rpc/ec/spu/findNewProductCalendar";
const AREA = "PT";
const LOCALE = "en-us";

// A missing or malformed optional field decodes to undefined instead of
// rejecting the whole product.
const optionalOrUndefined = <S extends Schema.Top>(schema: S) =>
  Schema.optional(
    Schema.NullishOr(schema).pipe(Schema.catchDecoding(() => Effect.succeedSome(undefined))),
  );

const OptionalTextSchema = optionalOrUndefined(Schema.String);
const OptionalNumberSchema = optionalOrUndefined(Schema.Finite);
const TranslationsSchema = optionalOrUndefined(
  Schema.Record(Schema.String, Schema.NullishOr(Schema.String)),
);
const BannerImageSchema = Schema.Struct({
  link_trans: TranslationsSchema,
  type: OptionalTextSchema,
});
const PopMartSpuSchema = Schema.Struct({
  bannerImages: optionalOrUndefined(Schema.Array(BannerImageSchema)),
  businessType: OptionalTextSchema,
  currency: OptionalTextSchema,
  id: Schema.String,
  name_trans: TranslationsSchema,
  npcImages_trans: TranslationsSchema,
  price: OptionalNumberSchema,
  saleStartAt: OptionalTextSchema,
  slugTitle: OptionalTextSchema,
  subTitle_trans: TranslationsSchema,
  tags: optionalOrUndefined(Schema.Array(Schema.String)),
  type: OptionalTextSchema,
});
const PopMartPayloadSchema = Schema.Struct({
  json: Schema.Struct({ items: Schema.Array(Schema.Unknown) }),
});

const decodeSpu = Schema.decodeUnknownOption(PopMartSpuSchema);
const decodePayload = Schema.decodeUnknownOption(PopMartPayloadSchema);

type PopMartSpu = typeof PopMartSpuSchema.Type;
type Translations = PopMartSpu["name_trans"];

export class PopMartNewArrivalsError extends Schema.TaggedError<
  PopMartNewArrivalsError,
  { readonly brand: unique symbol }
>()("PopMartNewArrivalsError", { message: Schema.String }) {}

function translate(translations: Translations): string | undefined {
  const value = translations?.[LOCALE] ?? Object.values(translations ?? {}).find(Boolean);
  return value?.trim() || undefined;
}

function parseDate(value: string | null | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

// Mirrors buildNewArrivalsProductHref in the site bundle: draws live under
// /pop-now/box-set, everything else under /products.
function productLink(spu: PopMartSpu): string {
  const isDraw =
    spu.type !== "extra" && (spu.businessType === "draw" || spu.type?.toLowerCase() === "draw");
  const section = isDraw ? "pop-now/box-set" : "products";
  const slug = spu.slugTitle ? `${encodeURIComponent(spu.slugTitle)}/` : "";

  return `${SITE_ORIGIN}/pt/${section}/${slug}${encodeURIComponent(spu.id)}`;
}

// The new arrivals page shows the first banner image. The npc image is a
// different, larger shot, so it is only a fallback.
function productImage(spu: PopMartSpu): string | undefined {
  const banner = spu.bannerImages?.find((image) => image.type === "image");
  return translate(banner?.link_trans) ?? translate(spu.npcImages_trans);
}

// Original images are around 2700px wide and 500 KB. The image host runs
// Cloudflare Image Resizing, which the site also uses for its own thumbnails.
// Some product images are opaque PNGs that stay around 350 KB when resized,
// so everything is converted to JPEG.
function resizeImageUrl(value: string | undefined): string | undefined {
  if (!value || !URL.canParse(value)) {
    return undefined;
  }

  const url = new URL(value);
  if (url.hostname !== IMAGE_HOST) {
    return url.href;
  }

  return `${url.origin}/cdn-cgi/image/width=${IMAGE_WIDTH},format=jpeg${url.pathname}`;
}

// Prices are in minor units (1500 EUR is €15.00).
function formatPrice(spu: PopMartSpu): string | undefined {
  if (spu.price === undefined || spu.price === null || !spu.currency) {
    return undefined;
  }

  return new Intl.NumberFormat("pt-PT", { currency: spu.currency, style: "currency" })
    .format(spu.price / 100)
    .replaceAll("\u00A0", " ");
}

function parseSpu(spu: PopMartSpu): RSSEntry | undefined {
  const title = translate(spu.name_trans);
  if (!title) {
    return undefined;
  }

  const outOfStock = spu.tags?.includes("OUT_OF_STOCK") ? "Out of stock" : undefined;
  const text = [translate(spu.subTitle_trans), formatPrice(spu), outOfStock]
    .filter(Boolean)
    .join(" · ");

  return {
    datetime: parseDate(spu.saleStartAt),
    id: spu.id,
    imageURL: resizeImageUrl(productImage(spu)),
    link: productLink(spu),
    text: text || undefined,
    title,
  };
}

export function parse(payload: unknown): RSSData {
  const items = Option.match(decodePayload(payload), {
    onNone: () => [],
    onSome: ({ json }) => json.items,
  });
  const entries = items
    .flatMap((item) => {
      const entry = Option.match(decodeSpu(item), {
        onNone: () => undefined,
        onSome: parseSpu,
      });
      return entry ? [entry] : [];
    })
    .filter(isValidRSSEntry);

  return {
    description: "POP MART Portugal new arrivals",
    entries,
    id: PAGE_URL,
    language: "en",
    link: PAGE_URL,
    title: "POP MART - New Arrivals (PT)",
  };
}

export const get = Effect.gen(function* () {
  const response = yield* HttpClient.post(API_URL, {
    body: HttpBody.text(
      JSON.stringify({ json: { businessTypes: ["shop", "draw"] } }),
      "application/json",
    ),
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      origin: SITE_ORIGIN,
      referer: `${SITE_ORIGIN}/`,
      "user-agent": USERAGENT,
      // The API rejects requests without a region with `global.unrecognized_region`.
      "x-area": AREA,
      "x-device-type": "web-pc",
    },
  });

  if (response.status < 200 || response.status >= 300) {
    return yield* new PopMartNewArrivalsError({
      message: `POP MART new arrivals request failed: ${response.status}`,
    });
  }

  return parse(yield* response.json);
}).pipe(Effect.withSpan("popMartNewArrivals.get"));
