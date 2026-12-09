import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { icsTextToGoogleCalendarUrl } from "./index";

const TEXT_CONTENT_TYPE = "text/plain; charset=UTF-8";

export const Ics2GcalHandlers = HttpApiBuilder.group(Api, "ics2gcal", (handlers) =>
  Effect.succeed(
    handlers.handleRaw("convert", ({ request }) =>
      request.text.pipe(
        Effect.map((text) => {
          const result = icsTextToGoogleCalendarUrl(text);
          return result.status === "error"
            ? HttpServerResponse.text(result.message, {
                contentType: TEXT_CONTENT_TYPE,
                status: 400,
              })
            : HttpServerResponse.text(result.url, { contentType: TEXT_CONTENT_TYPE });
        }),
        Effect.orDie,
      ),
    ),
  ),
);
