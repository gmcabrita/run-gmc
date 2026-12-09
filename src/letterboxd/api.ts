import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import { LETTERBOXD_USERNAMES } from "./accounts";

export class LetterboxdApi extends HttpApiGroup.make("letterboxd").add(
  HttpApiEndpoint.get("export", "/letterboxd.:username.zip", {
    params: { username: Schema.Literals(LETTERBOXD_USERNAMES) },
    success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array({ contentType: "application/zip" })),
  }),
) {}
