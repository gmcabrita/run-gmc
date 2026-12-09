import { Clock, Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://store.epicgames.com/en-US/free-games";

type Platform = "ios" | "android";

const EpicMobileOfferSchema = Schema.Struct({
  content: Schema.Struct({
    catalogItemId: Schema.String,
    categories: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
    mapping: Schema.Struct({ slug: Schema.String }),
    purchase: Schema.optional(
      Schema.NullOr(
        Schema.Array(
          Schema.Struct({
            price: Schema.Struct({ decimalPrice: Schema.Finite }),
            purchaseType: Schema.String,
          }),
        ),
      ),
    ),
    title: Schema.String,
  }),
});
const EpicMobileOffersSchema = Schema.Array(EpicMobileOfferSchema);
const EpicMobileDiscoverPayloadSchema = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      offers: Schema.Array(Schema.Unknown),
      type: Schema.String,
    }),
  ),
});

type EpicMobileDiscoverPayload = typeof EpicMobileDiscoverPayloadSchema.Encoded;
type EpicMobileOffers = typeof EpicMobileOffersSchema.Type;

// Only the free games section is decoded: other sections hold offers of other shapes.
function findFreeGameOffers(
  payload: typeof EpicMobileDiscoverPayloadSchema.Type,
): ReadonlyArray<unknown> {
  return payload.data.find((item) => item.type === "freeGame")?.offers ?? [];
}

function buildFeed(offers: EpicMobileOffers, platform: Platform, now: Date): RSSData {
  const entries: Array<RSSEntry> = offers
    .filter((game) => {
      return game.content.purchase?.find(
        (purchase) => purchase.purchaseType === "Claim" && purchase.price.decimalPrice === 0,
      );
    })
    .map((game) => {
      const title = game.content.title;
      const pageSlug = game.content.mapping.slug;

      const isBundle = game.content.categories?.includes("bundles");
      const link = isBundle
        ? `https://store.epicgames.com/en-US/bundles/${pageSlug}`
        : `https://store.epicgames.com/en-US/p/${pageSlug}`;

      const id = game.content.catalogItemId;

      return {
        datetime: now,
        id,
        link,
        text: title,
        title,
      };
    })
    .filter(isValidRSSEntry);

  const platformLabel = platform === "ios" ? "iOS" : "Android";

  return {
    description: `Free games from Epic Games Store (${platformLabel})`,
    entries,
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: `Free games: Epic Games Store (${platformLabel})`,
  };
}

export function parse(
  payload: EpicMobileDiscoverPayload,
  platform: Platform,
  now: Date = new Date(),
): RSSData {
  const json = Schema.decodeSync(EpicMobileDiscoverPayloadSchema)(payload);
  const offers = Schema.decodeUnknownSync(EpicMobileOffersSchema)(findFreeGameOffers(json));
  return buildFeed(offers, platform, now);
}

const fetchForPlatform = Effect.fn("epicFreeMobileGames.fetchForPlatform")(function* (
  platform: Platform,
) {
  const apiUrl = `https://http-proxy.val.run/?finalUrl=https%3A%2F%2Fegs-platform-service.store.epicgames.com%2Fapi%2Fv2%2Fpublic%2Fdiscover%2Fhome%3Fcount%3D10%26country%3DPT%26locale%3Den%26platform%3D${platform}%26start%3D0%26store%3DEGS`;

  const response = yield* HttpClient.get(apiUrl, { headers: { "user-agent": USERAGENT } });
  const json = yield* Schema.decodeUnknownEffect(EpicMobileDiscoverPayloadSchema)(
    yield* response.json,
  );
  const offers = yield* Schema.decodeUnknownEffect(EpicMobileOffersSchema)(
    findFreeGameOffers(json),
  );
  const now = yield* Clock.currentTimeMillis;
  return buildFeed(offers, platform, new Date(now));
});

export const getiOS = fetchForPlatform("ios");

export const getAndroid = fetchForPlatform("android");
