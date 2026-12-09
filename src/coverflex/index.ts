import { Effect } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { getAppleCatalogueFile, sendAppleCatalogueByEmail } from "./catalogue";
import { sendNewCoverflexDiscountsByEmail } from "./discounts";
import { CoverflexPocketsResponseSchema } from "./schemas";
import { CoverflexError, getAuthenticationToken } from "./util";

export { getAppleCatalogueFile, sendAppleCatalogueByEmail, sendNewCoverflexDiscountsByEmail };

export const getCoverflexBudget = Effect.gen(function* () {
  const response = yield* HttpClient.get("https://menhir-api.coverflex.com/api/employee/pockets", {
    headers: {
      accept: "application/json, text/plain, */*",
      "accept-language": "en-US,en;q=0.9,pt-PT;q=0.8,pt;q=0.7",
      authorization: `Bearer ${yield* getAuthenticationToken}`,
      "cache-control": "no-cache",
      pragma: "no-cache",
      priority: "u=1, i",
      "sec-ch-ua": '"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="140"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"macOS"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-site",
      "x-coverflex-channel": "web",
      "x-coverflex-language": "en-GB",
      "x-coverflex-version": "1.218.3",
    },
  });

  if (response.status !== 200) {
    return yield* new CoverflexError({ message: `Error:  ${response.status}` });
  }

  const json = yield* HttpClientResponse.schemaBodyJson(CoverflexPocketsResponseSchema)(response);
  const pocket = json.pockets.find((pocket) => pocket.type === "meals");

  if (!pocket) {
    return yield* new CoverflexError({ message: "Meals pocket not found" });
  }

  const currentBudget = pocket.balance.amount / 100;

  return { budget: `${currentBudget}€` };
}).pipe(Effect.withSpan("coverflex.getBudget"));
