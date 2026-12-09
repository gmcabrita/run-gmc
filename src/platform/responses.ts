import { HttpServerResponse } from "effect/http";

// The content types Hono's ctx.text and ctx.json sent, which clients already handle.
export const TEXT_CONTENT_TYPE = "text/plain; charset=UTF-8";

export const textResponse = (body: string, options?: HttpServerResponse.Options.WithContent) =>
  HttpServerResponse.text(body, { contentType: TEXT_CONTENT_TYPE, ...options });

// JSON.stringify semantics, like ctx.json: Dates become ISO strings and
// undefined properties are left out. Endpoint schemas would reject both.
export const jsonResponse = (body: unknown, options?: HttpServerResponse.Options.WithContentType) =>
  HttpServerResponse.jsonUnsafe(body, options);
