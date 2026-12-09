import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { sendBolEventsByEmail } from "./index";

export const BolHandlers = HttpApiBuilder.group(Api, "bol", (handlers) =>
  Effect.succeed(
    handlers.handle("sendEventsByEmail", () => sendBolEventsByEmail.pipe(Effect.orDie)),
  ),
);
