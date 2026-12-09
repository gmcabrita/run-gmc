import { TEXT_CONTENT_TYPE } from "@platform/responses";
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

export class Ics2GcalApi extends HttpApiGroup.make("ics2gcal").add(
  // The body is read as text whatever its content type, so the handler is raw.
  HttpApiEndpoint.post("convert", "/ics2gcal", {
    success: Schema.String.pipe(HttpApiSchema.asText({ contentType: TEXT_CONTENT_TYPE })),
  }),
) {}
