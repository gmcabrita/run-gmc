import { Effect, Layer, Redacted } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";
import { WorkerEnv } from "./WorkerEnv";

const encoder = new TextEncoder();

// Hashing first gives both sides the same length, which timingSafeEqual requires.
const timingSafeEqual = async (a: string, b: string): Promise<boolean> => {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
};

// The WWW-Authenticate header makes browsers show their login prompt.
const unauthorized = HttpServerResponse.text("Unauthorized", {
  headers: { "www-authenticate": 'Basic realm="Secure Area"' },
  status: 401,
});

export class PrivateBasicAuth extends HttpApiMiddleware.Service<PrivateBasicAuth>()(
  "run-gmc/platform/PrivateBasicAuth",
  { security: { basic: HttpApiSecurity.basic } },
) {
  static readonly layer = Layer.effect(
    PrivateBasicAuth,
    Effect.gen(function* () {
      const env = yield* WorkerEnv;
      return PrivateBasicAuth.of({
        basic: Effect.fn("PrivateBasicAuth.basic")(function* (httpEffect, { credential }) {
          const expectedUsername = env.PRIVATE_BASIC_AUTH_USERNAME ?? "";
          const expectedPassword = env.PRIVATE_BASIC_AUTH_PASSWORD ?? "";
          // Missing secrets must lock the routes, not accept an empty login.
          if (expectedUsername === "" || expectedPassword === "") {
            return unauthorized;
          }
          const authorized = yield* Effect.promise(async () => {
            const [username, password] = await Promise.all([
              timingSafeEqual(credential.username, expectedUsername),
              timingSafeEqual(Redacted.value(credential.password), expectedPassword),
            ]);
            return username && password;
          });
          return authorized ? yield* httpEffect : unauthorized;
        }),
      });
    }),
  );
}
