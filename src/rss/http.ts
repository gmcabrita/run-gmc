import { jsonResponse, textResponse } from "@platform/responses";
import { Clock, Effect, Option } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { GenericCacheKv } from "@platform/Kv";
import { stripInvalidXmlChars } from "@rss/common";
import { Api } from "../api";
import { renderRssFeed } from "./render";
import { AGENDA_LX_KV_KEY } from "./scrapers/agendaLx";
import { sendCinecartazEntriesByEmail } from "./scrapers/cinecartaz";
import { sendCinemaxRtpPassatemposEntriesByEmail } from "./scrapers/cinemaxRtpPassatempos";
import { cacheAgendaLx, scrapers } from "./scrapers";
import type { FeedName } from "./scrapers";

const RSS_CONTENT_TYPE = "application/rss+xml; charset=utf-8";

export const rssResponse = (body: string, cacheControl = "public, max-age=600") =>
  HttpServerResponse.text(body, {
    contentType: RSS_CONTENT_TYPE,
    headers: { "cache-control": cacheControl },
  });

export const renderFeed = Effect.fn("rss.renderFeed")(function* (name: FeedName, selfUrl: string) {
  yield* Effect.annotateCurrentSpan({ feed: name });
  const data = yield* scrapers[name];
  const now = yield* Clock.currentTimeMillis;
  return renderRssFeed(data, selfUrl, new Date(now));
});

// originalUrl is the full URL of the Worker request, which feeds link to as their self URL.
const requestUrl = Effect.map(
  HttpServerRequest.HttpServerRequest,
  (request) => request.originalUrl,
);

export const readCachedAgendaLx = Effect.gen(function* () {
  const kv = yield* GenericCacheKv;
  const cached = yield* kv.get(AGENDA_LX_KV_KEY);
  return stripInvalidXmlChars(Option.getOrElse(cached, () => ""));
});

export const RssHandlers = HttpApiBuilder.group(Api, "rss", (handlers) =>
  Effect.succeed(
    handlers
      .handle("feed", ({ params }) =>
        Effect.gen(function* () {
          const body = yield* renderFeed(params.name, yield* requestUrl);
          return rssResponse(body);
        }).pipe(Effect.orDie),
      )
      .handle("agendaLx", () =>
        readCachedAgendaLx.pipe(
          Effect.map((rss2) => (rss2 ? rssResponse(rss2) : textResponse(rss2))),
          Effect.orDie,
        ),
      )
      .handle("cacheAgendaLx", () =>
        cacheAgendaLx.pipe(
          Effect.map((rss2) => rssResponse(rss2)),
          Effect.orDie,
        ),
      )
      .handle("sendCinecartazEntriesByEmail", () =>
        sendCinecartazEntriesByEmail.pipe(Effect.map(jsonResponse), Effect.orDie),
      )
      .handle("sendCinemaxRtpPassatemposEntriesByEmail", () =>
        sendCinemaxRtpPassatemposEntriesByEmail.pipe(Effect.map(jsonResponse), Effect.orDie),
      ),
  ),
);
