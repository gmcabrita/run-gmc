import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { sendCinecartazQuestionsByEmail } from "./index";

export const CinecartazQuestionHandlers = HttpApiBuilder.group(
  Api,
  "cinecartazQuestion",
  (handlers) =>
    Effect.succeed(
      handlers.handle("sendPassatempoQuestionsByEmail", () =>
        sendCinecartazQuestionsByEmail.pipe(
          Effect.map((results) =>
            HttpServerResponse.jsonUnsafe(results, {
              contentType: "application/json; charset=utf-8",
            }),
          ),
          Effect.orDie,
        ),
      ),
    ),
);
