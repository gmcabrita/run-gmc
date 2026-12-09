import { TEXT_CONTENT_TYPE } from "@platform/responses";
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
    HttpApiEndpoint.get("sentryDebugThrowError", "/sentry.debug.throwError", {
      success: Schema.String.pipe(HttpApiSchema.asText({ contentType: TEXT_CONTENT_TYPE })),
    }),
    HttpApiEndpoint.get("sentryDebugLog", "/sentry.debug.log", {
      success: Schema.String.pipe(HttpApiSchema.asText({ contentType: TEXT_CONTENT_TYPE })),
    }),
    HttpApiEndpoint.get("sentryDebugTracing", "/sentry.debug.tracing", {
      success: Schema.String.pipe(HttpApiSchema.asText({ contentType: TEXT_CONTENT_TYPE })),
    }),
  )
  .middleware(PrivateBasicAuth) {}
