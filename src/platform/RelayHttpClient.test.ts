import { assert, describe, it } from "@effect/vitest";
import { env as testEnv } from "cloudflare:workers";
import { Effect, Fiber, Layer, Random } from "effect";
import { FetchHttpClient, HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";
import { RelayHttpClient } from "./RelayHttpClient";
import { WorkerEnv } from "./WorkerEnv";

const relayEnv: Env = {
  ...testEnv,
  HTTP_RELAY_TOKEN: "relay-token",
  HTTP_RELAY_URL: "https://relay.example.com/fetch",
};

const makeRelay = (
  respond: (request: Request) => Response | Promise<Response>,
  env: Env = relayEnv,
) => {
  const requests: Array<Request> = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request.clone());
    return respond(request);
  };
  const layer = RelayHttpClient.layer.pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(Layer.succeed(WorkerEnv, env)),
    Layer.provideMerge(Layer.succeed(FetchHttpClient.Fetch, fetch)),
  );
  return { layer, requests };
};

describe("RelayHttpClient", () => {
  it.effect("routes through the relay with method, body, and whitelisted headers", () => {
    const { layer, requests } = makeRelay(() => new Response("ok"));
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      yield* relay.execute(
        HttpClientRequest.post("https://target.example.com/api", {
          headers: {
            Accept: "application/json",
            "Accept-Language": "pt-PT",
            Referer: "https://target.example.com/",
          },
        }).pipe(HttpClientRequest.bodyText("payload")),
      );

      const [request] = requests;
      assert.strictEqual(
        request.url,
        "https://relay.example.com/fetch/https://target.example.com/api",
      );
      assert.strictEqual(request.method, "POST");
      assert.strictEqual(yield* Effect.promise(() => request.text()), "payload");
      assert.strictEqual(request.headers.get("Authorization"), "Bearer relay-token");
      assert.strictEqual(request.headers.get("Accept"), "application/json");
      assert.strictEqual(request.headers.get("Accept-Language"), "pt-PT");
      assert.strictEqual(request.headers.get("Referer"), "https://target.example.com/");
      assert.isNull(request.headers.get("User-Agent"));
    }).pipe(Effect.provide(layer));
  });

  it.effect("keeps the target query string in the relayed URL", () => {
    const { layer, requests } = makeRelay(() => new Response("ok"));
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      yield* relay.get("https://target.example.com/api?a=1", { urlParams: { b: "2" } });

      assert.strictEqual(
        requests[0].url,
        "https://relay.example.com/fetch/https://target.example.com/api?a=1&b=2",
      );
    }).pipe(Effect.provide(layer));
  });

  it.effect("forwards the relay client header", () => {
    const { layer, requests } = makeRelay(() => new Response("ok"));
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      yield* relay.get("https://target.example.com/api", {
        headers: { "X-Relay-Client": "plain" },
      });

      assert.strictEqual(requests[0].headers.get("X-Relay-Client"), "plain");
    }).pipe(Effect.provide(layer));
  });

  it.effect("does not forward arbitrary target headers", () => {
    const { layer, requests } = makeRelay(() => new Response("ok"));
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      yield* relay.get("https://target.example.com/api", {
        headers: { "x-api-key": "target-secret" },
      });

      assert.isNull(requests[0].headers.get("x-api-key"));
    }).pipe(Effect.provide(layer));
  });

  it.effect("does not add a duplicate slash when the relay URL already ends with one", () => {
    const { layer, requests } = makeRelay(() => new Response("ok"), {
      ...relayEnv,
      HTTP_RELAY_URL: "https://relay.example.com/fetch/",
    });
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      yield* relay.get("https://target.example.com/api");

      assert.strictEqual(
        requests[0].url,
        "https://relay.example.com/fetch/https://target.example.com/api",
      );
    }).pipe(Effect.provide(layer));
  });

  it.effect("retries a relay 502 response and resends the body", () => {
    let calls = 0;
    const { layer, requests } = makeRelay(() => {
      calls += 1;
      return calls === 1 ? new Response("bad gateway", { status: 502 }) : new Response("ok");
    });
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      const fiber = yield* relay
        .execute(
          HttpClientRequest.post("https://target.example.com/api").pipe(
            HttpClientRequest.bodyText("payload"),
          ),
        )
        .pipe(Effect.forkChild);
      yield* TestClock.adjust("1 second");
      const response = yield* Fiber.join(fiber);

      assert.strictEqual(response.status, 200);
      assert.strictEqual(yield* response.text, "ok");
      assert.strictEqual(calls, 2);
      const bodies = yield* Effect.promise(() =>
        Promise.all(requests.map((request) => request.text())),
      );
      assert.deepStrictEqual(bodies, ["payload", "payload"]);
    }).pipe(Effect.provide(layer));
  });

  it.effect("retries relay 525 responses up to 3 times, then returns the last response", () => {
    let calls = 0;
    const { layer } = makeRelay(() => {
      calls += 1;
      return new Response("ssl handshake failed", { status: 525 });
    });
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      const fiber = yield* relay.get("https://target.example.com/api").pipe(Effect.forkChild);
      yield* TestClock.adjust("1 minute");
      const response = yield* Fiber.join(fiber);

      assert.strictEqual(response.status, 525);
      assert.strictEqual(calls, 4);
    }).pipe(Effect.provide(layer));
  });

  it.effect("waits 250 ms × 2^attempt plus the random jitter between retries", () => {
    let calls = 0;
    const { layer } = makeRelay(() => {
      calls += 1;
      return new Response("bad gateway", { status: 502 });
    });
    const callsAt = (millis: number) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(millis);
        return calls;
      });
    return Effect.gen(function* () {
      const relay = yield* RelayHttpClient;
      yield* relay.get("https://target.example.com/api").pipe(Effect.forkChild);

      // A random value of 0.5 adds 125 ms to each delay: 375, 625 and 1125 ms.
      assert.strictEqual(yield* callsAt(374), 1);
      assert.strictEqual(yield* callsAt(375), 2);
      assert.strictEqual(yield* callsAt(999), 2);
      assert.strictEqual(yield* callsAt(1000), 3);
      assert.strictEqual(yield* callsAt(2124), 3);
      assert.strictEqual(yield* callsAt(2125), 4);
    }).pipe(
      Effect.provide(layer),
      Effect.provideService(Random.Random, {
        nextDoubleUnsafe: () => 0.5,
        nextIntUnsafe: () => 0,
      }),
    );
  });
});
