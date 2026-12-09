import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { sendCinecartazQuestionsByEmail } from "./index";
import { jsonResponse } from "@platform/responses";

export const CinecartazQuestionHandlers = HttpApiBuilder.group(
  Api,
  "cinecartazQuestion",
  (handlers) =>
    Effect.succeed(
      handlers.handle("sendPassatempoQuestionsByEmail", () =>
        sendCinecartazQuestionsByEmail.pipe(
          Effect.map((results) =>
            jsonResponse(results, {
              contentType: "application/json; charset=utf-8",
            }),
          ),
          Effect.orDie,
        ),
      ),
    ),
);
