import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";

export class NosCinemasApi extends HttpApiGroup.make("nosCinemas")
  .add(
    HttpApiEndpoint.get("sendMovieSessionsByEmail", "/nosCinemas.sendMovieSessionsByEmail", {
      success: Schema.Unknown,
    }),
  )
  .middleware(PrivateBasicAuth) {}
