import { Effect, Schema } from "effect";
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http";
import { USERAGENT, isValidRSSEntry, consume } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://gaming.amazon.com/home";
const GRAPHQL_URL = "https://gaming.amazon.com/graphql";

const GRAPHQL_QUERY = `query OffersContext_Offers_And_Items($dateOverride: Time, $pageSize: Int) {
  inGameLoot: items(collectionType: LOOT, dateOverride: $dateOverride, pageSize: $pageSize) {
    items {
      ...Item
      __typename
    }
    __typename
  }
  expiring: items(collectionType: EXPIRING, dateOverride: $dateOverride) {
    items {
      ...Item
      __typename
    }
    __typename
  }
  popular: items(collectionType: FEATURED, dateOverride: $dateOverride) {
    items {
      ...Item
      __typename
    }
    __typename
  }
  games: items(collectionType: FREE_GAMES, dateOverride: $dateOverride, pageSize: $pageSize) {
    items {
      ...Item
      __typename
    }
    __typename
  }
  eventRow1: items(collectionType: EVENT_ROW_1, dateOverride: $dateOverride, pageSize: $pageSize) {
    items {
      ...Item
      __typename
    }
    __typename
  }
  eventRow2: items(collectionType: EVENT_ROW_2, dateOverride: $dateOverride, pageSize: $pageSize) {
    items {
      ...Item
      __typename
    }
    __typename
  }
  featuredContent: items(collectionType: FEATURED_CONTENT, dateOverride: $dateOverride, pageSize: $pageSize) {
    items {
      id
      __typename
    }
    __typename
  }
}

fragment Item on Item {
  id
  isFGWP
  isDirectEntitlement
  isRetailLinkItem
  grantsCode
  priority
  category
  ctaButtonText
  isTeaserCard
  showCountdownInHours
  assets {
    id
    title
    externalClaimLink
    shortformDescription
    cardMedia {
      defaultMedia {
        src1x
        src2x
        type
        __typename
      }
      __typename
    }
    __typename
  }
  product {
    id
    __typename
  }
  offers {
    id
    startTime
    endTime
    offerSelfConnection {
      eligibility {
        canClaim
        isClaimed
        isPrimeGaming
        __typename
      }
      __typename
    }
    __typename
  }
  __typename
}`;

const PrimeGamingPayloadSchema = Schema.Struct({
  data: Schema.Struct({
    games: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          assets: Schema.Struct({
            externalClaimLink: Schema.optional(Schema.NullOr(Schema.String)),
            id: Schema.String,
            title: Schema.optional(Schema.NullOr(Schema.String)),
          }),
          offers: Schema.Array(Schema.Struct({ startTime: Schema.String })),
        }),
      ),
    }),
  }),
});

type PrimeGamingPayload = typeof PrimeGamingPayloadSchema.Type;

export function parse(json: PrimeGamingPayload): RSSData {
  const entries: Array<RSSEntry> = json.data.games.items
    .flatMap((game) => {
      const { externalClaimLink, id, title } = game.assets;
      const offer = game.offers[0];
      if (
        title === null ||
        title === undefined ||
        externalClaimLink === null ||
        externalClaimLink === undefined ||
        !offer
      ) {
        return [];
      }

      return [
        {
          datetime: new Date(offer.startTime),
          id,
          link: externalClaimLink,
          text: title,
          title,
        },
      ];
    })
    .filter(isValidRSSEntry);

  return {
    description: "Free games from Prime Gaming",
    entries,
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "Free games: Prime Gaming",
  };
}

async function parseCsrfToken(html: string): Promise<string> {
  let csrfToken = "";

  const rewriter = new HTMLRewriter().on('input[name*="csrf-key"]', {
    element(element) {
      csrfToken = element.getAttribute("value") || "";
    },
  });

  await consume(rewriter.transform(new Response(html)).body);

  return csrfToken;
}

const fetchCsrfTokenAndCookie = Effect.gen(function* () {
  const initialResponse = yield* HttpClient.get(BASE_URL);
  const cookie = (initialResponse.headers["set-cookie"] ?? "")
    .split("Secure, ")
    .map((item: string) => item.split(";")[0])
    .join("; ");

  const html = yield* initialResponse.text;
  const csrfToken = yield* Effect.promise(() => parseCsrfToken(html));

  return { cookie, csrfToken };
});

export const get = Effect.gen(function* () {
  const { cookie, csrfToken } = yield* fetchCsrfTokenAndCookie;

  const response = yield* HttpClient.post(GRAPHQL_URL, {
    body: HttpBody.text(
      JSON.stringify({
        extensions: {},
        operationName: "OffersContext_Offers_And_Items",
        query: GRAPHQL_QUERY,
        variables: { pageSize: 999 },
      }),
      "application/json",
    ),
    headers: {
      accept: "*/*",
      "accept-language": "en-US,en;q=0.9",
      "cache-control": "no-cache",
      "client-id": "CarboniteApp",
      "content-type": "application/json",
      cookie,
      "csrf-token": csrfToken,
      pragma: "no-cache",
      "prime-gaming-language": "en-US",
      referer: BASE_URL,
      "sec-ch-ua": '"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="140"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"macOS"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      "user-agent": USERAGENT,
    },
  });

  return parse(yield* HttpClientResponse.schemaBodyJson(PrimeGamingPayloadSchema)(response));
}).pipe(Effect.withSpan("primeFreeGames.get"));
