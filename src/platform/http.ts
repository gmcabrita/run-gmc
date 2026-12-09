import { Effect } from "effect";
import type { Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

// Like `fetch(url).then((response) => response.text())`: the status is not
// checked, so callers that care must look at the response themselves.
export const getText = Effect.fn("http.getText")(function* (
  url: string,
  options?: HttpClientRequest.Options.NoUrl,
) {
  const response = yield* HttpClient.get(url, options);
  return yield* response.text;
});

export const getJson = <S extends Schema.Top>(schema: S) =>
  Effect.fn("http.getJson")(function* (url: string, options?: HttpClientRequest.Options.NoUrl) {
    const response = yield* HttpClient.get(url, options);
    return yield* HttpClientResponse.schemaBodyJson(schema)(response);
  });
