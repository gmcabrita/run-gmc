import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpstreamStatusError } from "@platform/http";
import { makeTestLayer, runTest } from "../../testing";
import { get, parse } from "./pressGazetteLatest";
import html from "./__fixtures__/press-gazette-latest.html";

const BASE_URL = "https://pressgazette.co.uk/all-articles/";
const relayLayer = makeTestLayer({
  HTTP_RELAY_TOKEN: "relay-token",
  HTTP_RELAY_URL: "https://relay.example.com/fetch",
});

function createResponse(): Response {
  return new Response(html, {
    headers: { "Content-Type": "text/html" },
  });
}

describe("pressGazetteLatest scraper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses the latest article catalogue", async () => {
    const result = await parse(html);

    expect(result).toMatchObject({
      description: "The last 100 articles published on Press Gazette",
      id: BASE_URL,
      language: "en",
      link: BASE_URL,
      title: "Latest Articles - Press Gazette",
    });
    expect(result.entries).toEqual([
      {
        id: "https://pressgazette.co.uk/news/first-story/",
        imageURL: "https://pressgazette.co.uk/wp-content/uploads/first-story.jpg",
        link: "https://pressgazette.co.uk/news/first-story/",
        text: "A detailed first-story summary…",
        title: "First story & analysis",
      },
      {
        id: "https://pressgazette.co.uk/publishers/second-story/",
        imageURL: "https://pressgazette.co.uk/wp-content/uploads/second-story.webp",
        link: "https://pressgazette.co.uk/publishers/second-story/",
        text: "Second story",
        title: "Second story",
      },
    ]);
  });

  it("requests the all-articles page", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(createResponse());

    const result = await runTest(get, relayLayer);

    const requests = fetchSpy.mock.calls.map(([input, init]) => new Request(input, init));
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(`https://relay.example.com/fetch/${BASE_URL}?output=1`);
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer relay-token");
    expect(requests[0]?.headers.get("accept")).toBe("text/html");
    expect(requests[0]?.headers.get("user-agent")).toBe("Mozilla/5.0");
    expect(result.entries).toHaveLength(2);
  });

  it("reports failed requests", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));

    const error = await runTest(Effect.flip(get), relayLayer);

    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error.message).toBe("Press Gazette request failed: 503");
  });
});
