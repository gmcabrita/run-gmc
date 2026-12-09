import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";
import { RssXml } from "@rss/api";

// Manual blocklist run. The cron runs the same code every 30 minutes. `limit`
// sets the maximum number of targets for this run. GET is also accepted so the
// run can start from a browser.
const blocklistQuery = { limit: Schema.optional(Schema.String) };

export class XApi extends HttpApiGroup.make("x")
  .add(
    HttpApiEndpoint.get("blocklistGet", "/x.blocklist", {
      query: blocklistQuery,
      success: Schema.Unknown,
    }),
    HttpApiEndpoint.post("blocklistPost", "/x.blocklist", {
      query: blocklistQuery,
      success: Schema.Unknown,
    }),
    HttpApiEndpoint.get("rss", "/rss.x", {
      query: {
        public: Schema.optional(Schema.String),
        userName: Schema.optional(Schema.String),
      },
      success: RssXml,
    }),
  )
  .middleware(PrivateBasicAuth) {}
