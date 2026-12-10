import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpstreamStatusError } from "@platform/http";
import { makeTestLayer, runTest } from "../../testing";
import { get, parse } from "./reutersMediaTelecom";
import json from "./__fixtures__/reuters-media-telecom.json";

const relayEnv = {
  HTTP_RELAY_TOKEN: "relay-token",
  HTTP_RELAY_URL: "https://relay.example.com",
};
const relayLayer = makeTestLayer(relayEnv);

function sentHeaders(call: Parameters<typeof fetch> | undefined): Headers {
  return new Headers(call?.[1]?.headers);
}

describe("reutersMediaTelecom parser", () => {
  it("parses Reuters section articles", () => {
    const result = parse(json);

    expect(result.id).toBe("https://www.reuters.com/business/media-telecom/");
    expect(result.link).toBe("https://www.reuters.com/business/media-telecom/");
    expect(result.title).toBe("Reuters - Media & Telecom");
    expect(result.description).toBe("Reuters Media & Telecom news");
    expect(result.language).toBe("en");
    expect(result.entries).toEqual([
      {
        datetime: new Date("2026-03-09T08:06:42.482Z"),
        id: "abc123",
        imageURL: "https://example.com/image.jpg",
        link: "https://www.reuters.com/business/media-telecom/test-title-2026-03-09/",
        text: "Test Reuters description.",
        title: "Test Reuters Title",
      },
      {
        datetime: new Date("2026-03-08T10:00:00Z"),
        id: "def456",
        imageURL: undefined,
        link: "https://www.reuters.com/business/media-telecom/fallback-title-2026-03-08/",
        text: "Fallback Headline",
        title: "Fallback Headline",
      },
    ]);
  });

  it("keeps articles with malformed optional fields", () => {
    const result = parse({
      result: {
        articles: [
          {
            basic_headline: "Tolerant headline",
            canonical_url: "/business/media-telecom/tolerant-entry/",
            description: { invalid: true },
            id: "tolerant-entry",
            published_time: false,
            thumbnail: { url: 99 },
            title: 42,
            updated_time: "2025-01-01T12:00:00Z",
          },
        ],
      },
    });

    expect(result.entries).toEqual([
      {
        datetime: new Date("2025-01-01T12:00:00Z"),
        id: "tolerant-entry",
        imageURL: undefined,
        link: "https://www.reuters.com/business/media-telecom/tolerant-entry/",
        text: "Tolerant headline",
        title: "Tolerant headline",
      },
    ]);
  });
});

describe("reutersMediaTelecom get", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the request through the relay with the WhatsApp client headers", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(json));

    const result = await runTest(get, relayLayer);

    expect(result.entries).toHaveLength(2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const call = fetchSpy.mock.calls[0];
    expect(new Request(call[0]).url).toMatch(
      /^https:\/\/relay\.example\.com\/https:\/\/www\.reuters\.com\/pf\/api\/v3\/content\/fetch\/articles-by-section-alias-or-id-v1\?/,
    );
    const headers = sentHeaders(call);
    expect(headers.get("authorization")).toBe("Bearer relay-token");
    expect(headers.get("user-agent")).toBe("WhatsApp/2.23.20.0");
    expect(headers.get("accept")).toBe("*/*");
    expect(headers.get("accept-language")).toBe("en-US,en;q=0.9");
    expect(headers.get("x-relay-client")).toBe("plain");
    expect(headers.get("cookie")).toBeNull();
  });

  it("fails with the status when DataDome blocks the request", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ url: "https://geo.captcha-delivery.com/captcha/" }, { status: 401 }),
    );

    const error = await runTest(Effect.flip(get), relayLayer);

    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error.message).toBe("Reuters request failed: 401");
  });
});
