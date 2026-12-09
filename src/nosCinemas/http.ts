import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { sendNosCinemasSessionsByEmail } from "./index";
import { jsonResponse } from "@platform/responses";

export const NosCinemasHandlers = HttpApiBuilder.group(Api, "nosCinemas", (handlers) =>
  Effect.succeed(
    handlers.handle("sendMovieSessionsByEmail", () =>
      sendNosCinemasSessionsByEmail.pipe(Effect.map(jsonResponse), Effect.orDie),
    ),
  ),
);
