import { isValidRSSEntry, USERAGENT } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";
import {
  array,
  fallback,
  looseObject,
  nullish,
  number,
  record,
  safeParse,
  string,
  unknown,
} from "valibot";
import type { InferOutput } from "valibot";

const SITE_ORIGIN = "https://www.popmart.com";
const IMAGE_HOST = "prod-server-r2.popmart.com";
const IMAGE_WIDTH = 640;
const PAGE_URL = `${SITE_ORIGIN}/pt/new-arrivals`;
const API_URL = "https://prod-uk-online-api.popmart.com/rpc/ec/spu/findNewProductCalendar";
const AREA = "PT";
const LOCALE = "en-us";

const OptionalTextSchema = fallback(nullish(string()), undefined);
const OptionalNumberSchema = fallback(nullish(number()), undefined);
const TranslationsSchema = fallback(nullish(record(string(), nullish(string()))), undefined);
const BannerImageSchema = looseObject({
  link_trans: TranslationsSchema,
  type: OptionalTextSchema,
});
const PopMartSpuSchema = looseObject({
  bannerImages: fallback(nullish(array(BannerImageSchema)), undefined),
  businessType: OptionalTextSchema,
  currency: OptionalTextSchema,
  id: string(),
  name_trans: TranslationsSchema,
  npcImages_trans: TranslationsSchema,
  price: OptionalNumberSchema,
  saleStartAt: OptionalTextSchema,
  slugTitle: OptionalTextSchema,
  subTitle_trans: TranslationsSchema,
  tags: fallback(nullish(array(string())), undefined),
  type: OptionalTextSchema,
});
const PopMartPayloadSchema = looseObject({
  json: looseObject({ items: array(unknown()) }),
});

type PopMartSpu = InferOutput<typeof PopMartSpuSchema>;
type Translations = InferOutput<typeof TranslationsSchema>;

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
  const payloadResult = safeParse(PopMartPayloadSchema, payload);
  const items = payloadResult.success ? payloadResult.output.json.items : [];
  const entries = items
    .flatMap((item) => {
      const spuResult = safeParse(PopMartSpuSchema, item);
      const entry = spuResult.success ? parseSpu(spuResult.output) : undefined;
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

export async function get(): Promise<RSSData> {
  const response = await fetch(API_URL, {
    body: JSON.stringify({ json: { businessTypes: ["shop", "draw"] } }),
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
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(`POP MART new arrivals request failed: ${response.status}`);
  }

  return parse(await response.json());
}
