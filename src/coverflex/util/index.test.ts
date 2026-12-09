import { describe, expect, it } from "vitest";
import { Schema } from "effect";
import { CoverflexRenewResponseSchema } from "../schemas";
import { toCoverflexAuthResponse } from "./index";

describe("Coverflex renew response", () => {
  it("maps the nested renew tokens to the login token shape", () => {
    const body = { data: { access_token: "access", refresh_token: "refresh" } };

    expect(toCoverflexAuthResponse(Schema.decodeSync(CoverflexRenewResponseSchema)(body))).toEqual({
      refresh_token: "refresh",
      token: "access",
    });
  });

  it("rejects the top-level login shape", () => {
    expect(() =>
      Schema.decodeUnknownSync(CoverflexRenewResponseSchema)({
        refresh_token: "refresh",
        token: "access",
      }),
    ).toThrow(Schema.SchemaError);
  });
});
