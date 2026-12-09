import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { jsonResponse, textResponse } from "@platform/responses";
import {
  getAppleCatalogueFile,
  getCoverflexBudget,
  sendAppleCatalogueByEmail,
  sendNewCoverflexDiscountsByEmail,
} from "./index";

export const CoverflexHandlers = HttpApiBuilder.group(Api, "coverflex", (handlers) =>
  Effect.succeed(
    handlers
      .handle("getBudget", () =>
        getCoverflexBudget.pipe(
          Effect.map((budget) =>
            jsonResponse(budget, {
              headers: { "cache-control": "no-cache, no-store, must-revalidate" },
            }),
          ),
          Effect.orDie,
        ),
      )
      .handle("getAppleCatalogue", () =>
        getAppleCatalogueFile.pipe(Effect.map(jsonResponse), Effect.orDie),
      )
      .handle("sendAppleCatalogueByEmail", () =>
        sendAppleCatalogueByEmail.pipe(Effect.as(textResponse("")), Effect.orDie),
      )
      .handle("sendNewDiscountsByEmail", () =>
        sendNewCoverflexDiscountsByEmail.pipe(Effect.map(jsonResponse), Effect.orDie),
      ),
  ),
);
