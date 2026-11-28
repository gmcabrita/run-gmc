import type { MiddlewareHandler } from "hono";
import { basicAuth } from "hono/basic-auth";

// Not `async`: wrapping the rejected promise from basicAuth in another one
// makes workerd report an unhandled rejection on every 401.
export const privateBasicAuth: MiddlewareHandler<{ Bindings: Env }> = (ctx, next) =>
  basicAuth({
    password: ctx.env.PRIVATE_BASIC_AUTH_PASSWORD,
    username: ctx.env.PRIVATE_BASIC_AUTH_USERNAME,
  })(ctx, next);
