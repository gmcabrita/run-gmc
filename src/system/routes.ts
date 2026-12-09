import { HttpApi } from "effect/http-api";
import type { RouteLike } from "@rss/healthcheck";
import { Api } from "../api";
import { LETTERBOXD_USERNAMES } from "../letterboxd/accounts";
import { feedNames } from "../rss/scrapers";

// Routes whose path parameter takes a fixed set of values are listed once per value.
const PATH_EXPANSIONS = new Map<string, ReadonlyArray<string>>([
  ["/letterboxd.:username.zip", LETTERBOXD_USERNAMES.map((name) => `/letterboxd.${name}.zip`)],
  ["/rss.:name", feedNames.map((name) => `/rss.${name}`)],
]);

export const listRoutes = (): Array<RouteLike> => {
  const routes: Array<RouteLike> = [];
  HttpApi.reflect(Api, {
    onEndpoint: ({ endpoint }) => {
      for (const path of PATH_EXPANSIONS.get(endpoint.path) ?? [endpoint.path]) {
        routes.push({ method: endpoint.method, path });
      }
    },
    onGroup: () => {},
  });
  return routes;
};

export const renderRouteIndex = (routes: ReadonlyArray<RouteLike>): string => `<html>
    <body>
      ${[
        ...new Set(
          routes.map(
            (route) =>
              `<code>${route.method} <a href="${route.path}" target="_blank">${route.path}</a><br></code>`,
          ),
        ),
      ].join("\n")}
    </body>
    </html>`;
