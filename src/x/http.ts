import { captureException } from "@sentry/cloudflare";
import { Cause, Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { rssResponse } from "@rss/http";
import { Api } from "../api";
import { getErrorMessages, parseBlocklistLimit, runXBlocklist } from "./blocklist";
import { X_BLOCKLIST_SOURCES } from "./blocklistSources";
import { getXRss } from "./index";

const runBlocklist = ({ query }: { readonly query: { readonly limit?: string | undefined } }) => {
  const limit = parseBlocklistLimit(query.limit);
  if (limit === undefined) {
    return Effect.succeed(
      HttpServerResponse.text("limit must be a whole number from 1 to 1000", { status: 400 }),
    );
  }
  return runXBlocklist(X_BLOCKLIST_SOURCES, undefined, { limit }).pipe(
    Effect.map((result) => HttpServerResponse.jsonUnsafe(result)),
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        const error = Cause.squash(cause);
        captureException(error);
        const errors = error instanceof Error ? getErrorMessages(error) : [String(error)];
        return HttpServerResponse.jsonUnsafe({ errors }, { status: 500 });
      }),
    ),
  );
};

const rateLimited = Effect.sync(() =>
  HttpServerResponse.text("Rate Limited", {
    headers: { "retry-after": `${Math.floor(Math.random() * (240 - 120 + 1)) + 120}` },
    status: 429,
  }),
);

export const XHandlers = HttpApiBuilder.group(Api, "x", (handlers) =>
  Effect.succeed(
    handlers
      .handle("blocklistGet", runBlocklist)
      .handle("blocklistPost", runBlocklist)
      .handle("rss", ({ query }) => {
        if (!query.userName) {
          return Effect.succeed(HttpServerResponse.text("no userName provided", { status: 400 }));
        }
        return getXRss(query.userName, query.public === "true").pipe(
          Effect.map(({ maxAgeSeconds, rss2 }) =>
            rssResponse(rss2, `max-age=${maxAgeSeconds + 1}`),
          ),
          Effect.catchTag("XRateLimitedError", () => rateLimited),
          Effect.orDie,
        );
      }),
  ),
);
