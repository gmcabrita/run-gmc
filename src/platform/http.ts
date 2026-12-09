import { Effect, Option, Schema } from "effect";
import { dual } from "effect/Function";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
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

// An unread body holds one of the Worker's six concurrent connections until it
// is garbage collected, so release it as soon as only the status or headers matter.
export const cancelBody = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<void> =>
  Option.match(HttpClientResponse.toWeb(response), {
    onNone: () => Effect.void,
    onSome: (web) =>
      Effect.tryPromise(async () => {
        await web.body?.cancel();
      }).pipe(Effect.ignore),
  });

export class UpstreamStatusError extends Schema.TaggedError<
  UpstreamStatusError,
  { readonly brand: unique symbol }
>()("UpstreamStatusError", { message: Schema.String, status: Schema.Int, url: Schema.String }) {}

const decodeJsonString = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json));

const isOk = (status: number) => status >= 200 && status < 300;

// Fails a non-2xx response with `UpstreamStatusError` after releasing its body.
export const ensureOk: {
  (
    message: (response: HttpClientResponse.HttpClientResponse) => string,
  ): (
    response: HttpClientResponse.HttpClientResponse,
  ) => Effect.Effect<HttpClientResponse.HttpClientResponse, UpstreamStatusError>;
  (
    response: HttpClientResponse.HttpClientResponse,
    message: (response: HttpClientResponse.HttpClientResponse) => string,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse, UpstreamStatusError>;
} = dual(
  2,
  (
    response: HttpClientResponse.HttpClientResponse,
    message: (response: HttpClientResponse.HttpClientResponse) => string,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse, UpstreamStatusError> =>
    isOk(response.status)
      ? Effect.succeed(response)
      : cancelBody(response).pipe(
          Effect.andThen(
            Effect.fail(
              new UpstreamStatusError({
                message: message(response),
                status: response.status,
                url: response.request.url,
              }),
            ),
          ),
        ),
);

export const statusText = (response: HttpClientResponse.HttpClientResponse): string =>
  Option.match(HttpClientResponse.toWeb(response), {
    onNone: () => "",
    onSome: (web) => web.statusText,
  });

// Like the native `Response.json()`: an empty body fails to parse, where
// Effect's `response.json` decodes it as `null`.
export const strictJson = (
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<Schema.Json, HttpClientError.HttpClientError> =>
  Effect.flatMap(response.text, (text) =>
    decodeJsonString(text).pipe(
      Effect.mapError(
        (cause) =>
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.DecodeError({ cause, request: response.request, response }),
          }),
      ),
    ),
  );
