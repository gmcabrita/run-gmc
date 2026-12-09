import { Effect } from "effect";
import { HttpClient } from "effect/http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTest } from "../testing";
import { UpstreamStatusError, cancelBody, ensureOk, strictJson } from "./http";

const URL = "https://example.com/feed";

function trackedResponse(status: number) {
  const cancelled = { value: false };
  const body = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled.value = true;
    },
    start(controller) {
      controller.enqueue(new TextEncoder().encode("body"));
    },
  });
  return { cancelled, response: new Response(body, { status }) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ensureOk", () => {
  it("cancels the body of a non-2xx response and fails with its status", async () => {
    const { cancelled, response } = trackedResponse(503);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response);

    const error = await runTest(
      HttpClient.get(URL).pipe(
        Effect.flatMap(ensureOk((response) => `Feed failed: ${response.status}`)),
        Effect.flip,
      ),
    );

    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error).toMatchObject({ message: "Feed failed: 503", status: 503, url: URL });
    expect(cancelled.value).toBe(true);
  });

  it("passes a 2xx response through with its body unread", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));

    const text = await runTest(
      HttpClient.get(URL).pipe(
        Effect.flatMap((response) => ensureOk(response, () => "unused")),
        Effect.flatMap((response) => response.text),
      ),
    );

    expect(text).toBe("ok");
  });
});

describe("cancelBody", () => {
  it("cancels the response body", async () => {
    const { cancelled, response } = trackedResponse(200);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response);

    await runTest(HttpClient.get(URL).pipe(Effect.flatMap(cancelBody)));

    expect(cancelled.value).toBe(true);
  });
});

describe("strictJson", () => {
  it("parses a JSON body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ a: 1 }));

    await expect(runTest(HttpClient.get(URL).pipe(Effect.flatMap(strictJson)))).resolves.toEqual({
      a: 1,
    });
  });

  it("fails on an empty body", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(""));

    await expect(
      runTest(HttpClient.get(URL).pipe(Effect.flatMap(strictJson))),
    ).rejects.toMatchObject({ _tag: "HttpClientError", reason: { _tag: "DecodeError" } });
  });
});
