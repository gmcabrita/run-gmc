import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { feedNames } from "./scrapers";

export const RssXml = Schema.String.pipe(
  HttpApiSchema.asText({ contentType: "application/rss+xml; charset=utf-8" }),
);

export class RssApi extends HttpApiGroup.make("rss").add(
  // Static `/rss.*` routes in other groups take precedence over this one.
  HttpApiEndpoint.get("feed", "/rss.:name", {
    params: { name: Schema.Literals(feedNames) },
    success: RssXml,
  }),
  HttpApiEndpoint.get("agendaLx", "/rss.agendaLx", { success: RssXml }),
  HttpApiEndpoint.get("cacheAgendaLx", "/rss.cacheAgendaLx", { success: RssXml }),
  HttpApiEndpoint.get("sendCinecartazEntriesByEmail", "/rss.sendCinecartazEntriesByEmail", {
    success: Schema.Unknown,
  }),
  HttpApiEndpoint.get(
    "sendCinemaxRtpPassatemposEntriesByEmail",
    "/rss.sendCinemaxRtpPassatemposEntriesByEmail",
    { success: Schema.Unknown },
  ),
) {}
