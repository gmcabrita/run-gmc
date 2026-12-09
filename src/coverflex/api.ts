import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";

export class CoverflexApi extends HttpApiGroup.make("coverflex")
  .add(
    HttpApiEndpoint.get("getBudget", "/coverflex.getBudget", { success: Schema.Unknown }),
    HttpApiEndpoint.get("getAppleCatalogue", "/coverflex.getAppleCatalogue", {
      success: Schema.Unknown,
    }),
    HttpApiEndpoint.get("sendAppleCatalogueByEmail", "/coverflex.sendAppleCatalogueByEmail", {
      success: Schema.Unknown,
    }),
    HttpApiEndpoint.get("sendNewDiscountsByEmail", "/coverflex.sendNewDiscountsByEmail", {
      success: Schema.Unknown,
    }),
  )
  .middleware(PrivateBasicAuth) {}
