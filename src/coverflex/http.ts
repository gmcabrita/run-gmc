import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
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
            HttpServerResponse.jsonUnsafe(budget, {
              headers: { "cache-control": "no-cache, no-store, must-revalidate" },
            }),
          ),
          Effect.orDie,
        ),
      )
      .handle("getAppleCatalogue", () =>
        getAppleCatalogueFile.pipe(Effect.map(HttpServerResponse.jsonUnsafe), Effect.orDie),
      )
      .handle("sendAppleCatalogueByEmail", () =>
        sendAppleCatalogueByEmail.pipe(Effect.as(HttpServerResponse.text("")), Effect.orDie),
      )
      .handle("sendNewDiscountsByEmail", () =>
        sendNewCoverflexDiscountsByEmail.pipe(
          Effect.map(HttpServerResponse.jsonUnsafe),
          Effect.orDie,
        ),
      ),
  ),
);
