import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";

export class CinecartazQuestionApi extends HttpApiGroup.make("cinecartazQuestion")
  .add(
    HttpApiEndpoint.get(
      "sendPassatempoQuestionsByEmail",
      "/cinecartaz.sendPassatempoQuestionsByEmail",
      { success: Schema.Unknown },
    ),
  )
  .middleware(PrivateBasicAuth) {}
