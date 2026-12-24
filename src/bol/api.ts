import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { PrivateBasicAuth } from "@platform/PrivateBasicAuth";

export class BolApi extends HttpApiGroup.make("bol")
  .add(
    HttpApiEndpoint.get("sendEventsByEmail", "/bol.sendEventsByEmail", { success: Schema.Unknown }),
  )
  .middleware(PrivateBasicAuth) {}
