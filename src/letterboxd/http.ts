import { TEXT_CONTENT_TYPE } from "@platform/responses";
import { Effect, Option } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { getLetterboxdExport } from "./index";

export const LetterboxdHandlers = HttpApiBuilder.group(Api, "letterboxd", (handlers) =>
  Effect.succeed(
    handlers.handle("export", ({ params: { username } }) =>
      getLetterboxdExport(username).pipe(
        Effect.map(
          Option.match({
            onNone: () =>
              HttpServerResponse.text(`Letterboxd export for ${username} is not available yet`, {
                contentType: TEXT_CONTENT_TYPE,
                status: 503,
              }),
            onSome: (zip) =>
              HttpServerResponse.uint8Array(new Uint8Array(zip), {
                contentType: "application/zip",
                headers: {
                  "content-disposition": `attachment; filename="letterboxd-${username}.zip"`,
                },
              }),
          }),
        ),
        Effect.orDie,
      ),
    ),
  ),
);
