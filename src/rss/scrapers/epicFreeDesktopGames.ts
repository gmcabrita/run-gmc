import { Clock, Effect, Schema } from "effect";
import { getJson } from "@platform/http";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://store.epicgames.com/en-US/free-games";
const API_URL =
  "https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=PT&allowCountries=PT";

const CatalogMappingSchema = Schema.Struct({
  pageSlug: Schema.String,
  pageType: Schema.String,
});
const PromotionalOfferSchema = Schema.Struct({
  discountSetting: Schema.Struct({ discountPercentage: Schema.Finite }),
  endDate: Schema.String,
  startDate: Schema.String,
});
const EpicDesktopFreeGamesPayloadSchema = Schema.Struct({
  data: Schema.Struct({
    Catalog: Schema.Struct({
      searchStore: Schema.Struct({
        elements: Schema.Array(
          Schema.Struct({
            catalogNs: Schema.optional(
              Schema.NullOr(
                Schema.Struct({
                  mappings: Schema.optional(Schema.NullOr(Schema.Array(CatalogMappingSchema))),
                  offerMappings: Schema.optional(Schema.NullOr(Schema.Array(CatalogMappingSchema))),
                }),
              ),
            ),
            categories: Schema.optional(
              Schema.NullOr(Schema.Array(Schema.Struct({ path: Schema.String }))),
            ),
            id: Schema.String,
            productSlug: Schema.optional(Schema.NullOr(Schema.String)),
            promotions: Schema.optional(
              Schema.NullOr(
                Schema.Struct({
                  promotionalOffers: Schema.Array(
                    Schema.Struct({
                      promotionalOffers: Schema.Array(PromotionalOfferSchema),
                    }),
                  ),
                }),
              ),
            ),
            title: Schema.String,
          }),
        ),
      }),
    }),
  }),
});

type EpicDesktopFreeGamesPayload = typeof EpicDesktopFreeGamesPayloadSchema.Type;
type EpicDesktopGame =
  EpicDesktopFreeGamesPayload["data"]["Catalog"]["searchStore"]["elements"][number];
type PromotionalOffer = typeof PromotionalOfferSchema.Type;

function getActivePromotionalOffer(
  game: EpicDesktopGame,
  nowDate: Date,
): PromotionalOffer | undefined {
  return game.promotions?.promotionalOffers
    .flatMap((offers) => offers.promotionalOffers)
    .find((offer) => {
      const startDate = new Date(offer.startDate);
      const endDate = new Date(offer.endDate);
      return (
        startDate <= nowDate && nowDate <= endDate && offer.discountSetting.discountPercentage === 0
      );
    });
}

export function parse(json: EpicDesktopFreeGamesPayload, nowDate: Date = new Date()): RSSData {
  const entries: Array<RSSEntry> = json.data.Catalog.searchStore.elements
    .flatMap((game) => {
      const promotionalOffer = getActivePromotionalOffer(game, nowDate);
      if (!promotionalOffer) {
        return [];
      }

      const pageSlug =
        game.catalogNs?.mappings?.find((mapping) => mapping.pageType === "productHome")?.pageSlug ??
        game.catalogNs?.offerMappings?.find((mapping) => mapping.pageType === "productHome")
          ?.pageSlug ??
        game.productSlug;
      const isBundle = game.categories?.some((category) => category.path === "bundles");
      const link = isBundle
        ? `https://store.epicgames.com/en-US/bundles/${pageSlug}`
        : `https://store.epicgames.com/en-US/p/${pageSlug}`;

      return [
        {
          datetime: new Date(promotionalOffer.startDate),
          id: game.id,
          link,
          text: game.title,
          title: game.title,
        },
      ];
    })
    .filter(isValidRSSEntry);

  return {
    description: "Free games from Epic Games Store",
    entries,
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "Free games: Epic Games Store",
  };
}

export const get = Effect.gen(function* () {
  const json = yield* getJson(EpicDesktopFreeGamesPayloadSchema)(API_URL, {
    headers: { "user-agent": USERAGENT },
  });
  const now = yield* Clock.currentTimeMillis;
  return parse(json, new Date(now));
});
