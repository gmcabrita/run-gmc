import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { sendNosCinemasSessionsByEmail } from "./index";

export const NosCinemasHandlers = HttpApiBuilder.group(Api, "nosCinemas", (handlers) =>
  Effect.succeed(
    handlers.handle("sendMovieSessionsByEmail", () =>
      sendNosCinemasSessionsByEmail.pipe(Effect.orDie),
    ),
  ),
);
