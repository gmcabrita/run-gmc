import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";

export class SystemApi extends HttpApiGroup.make("system")
  .add(
    HttpApiEndpoint.get("index", "/", {
      success: Schema.String.pipe(
        HttpApiSchema.asText({ contentType: "text/html; charset=UTF-8" }),
      ),
    }),
    HttpApiEndpoint.get("healthcheck", "/healthcheck", { success: Schema.Unknown }),
  )
  .middleware(PrivateBasicAuth) {}
