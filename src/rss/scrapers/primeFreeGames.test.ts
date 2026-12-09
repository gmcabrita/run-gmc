import { afterEach, describe, it, expect, vi } from "vitest";
import { runTest } from "../../testing";
import { get, parse } from "./primeFreeGames";
import json from "./__fixtures__/prime-free-games.json";

describe("primeFreeGames json parser", () => {
  it("parses games from JSON", () => {
    const result = parse(json);

    expect(result.id).toBe("https://gaming.amazon.com/home");
    expect(result.link).toBe("https://gaming.amazon.com/home");
    expect(result.title).toBe("Free games: Prime Gaming");
    expect(result.description).toBe("Free games from Prime Gaming");
    expect(result.language).toBe("en");

    expect(result.entries.length).toBe(3);

    const firstEntry = result.entries[0];
    expect(firstEntry.id).toBe("game-001");
    expect(firstEntry.link).toBe("https://gaming.amazon.com/game/test-game-one");
    expect(firstEntry.title).toBe("Test Game One");
    expect(firstEntry.text).toBe("Test Game One");
    expect(firstEntry.datetime).toEqual(new Date("2025-12-25T00:00:00Z"));
  });

  it("extracts all required fields from entries", () => {
    const result = parse(json);

    for (const entry of result.entries) {
      expect(entry.id).toBeTruthy();
      expect(entry.link).toBeTruthy();
      expect(entry.title).toBeTruthy();
      expect(entry.datetime).toBeInstanceOf(Date);
    }
  });

  it("filters out games with missing title or link", () => {
    const jsonWithInvalid = {
      data: {
        games: {
          items: [
            {
              assets: {
                externalClaimLink: "https://example.com/game",
                id: "valid-game",
                title: "Valid Game",
              },
              offers: [{ startTime: "2025-12-25T00:00:00Z" }],
            },
            {
              assets: {
                externalClaimLink: "https://example.com/game2",
                id: "missing-title",
                title: null,
              },
              offers: [{ startTime: "2025-12-25T00:00:00Z" }],
            },
            {
              assets: {
                externalClaimLink: null,
                id: "missing-link",
                title: "No Link Game",
              },
              offers: [{ startTime: "2025-12-25T00:00:00Z" }],
            },
          ],
        },
      },
    };

    const result = parse(jsonWithInvalid);
    expect(result.entries.length).toBe(1);
    expect(result.entries[0].id).toBe("valid-game");
  });
});

describe("primeFreeGames get", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the home page cookies and CSRF token with the GraphQL request", async () => {
    const homeHeaders = new Headers({ "content-type": "text/html" });
    homeHeaders.append("set-cookie", "session-id=abc; Path=/; Secure");
    homeHeaders.append("set-cookie", "csm-hit=xyz; Path=/; Secure");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response('<form><input name="csrf-key" value="token-123"></form>', {
          headers: homeHeaders,
        }),
      )
      .mockResolvedValueOnce(Response.json(json));

    const result = await runTest(get);

    expect(result.entries).toHaveLength(3);
    const requests = fetchSpy.mock.calls.map(([input, init]) => new Request(input, init));
    expect(requests.map((request) => request.url)).toEqual([
      "https://gaming.amazon.com/home",
      "https://gaming.amazon.com/graphql",
    ]);
    expect(requests[1].method).toBe("POST");
    expect(requests[1].headers.get("cookie")).toBe("session-id=abc; csm-hit=xyz");
    expect(requests[1].headers.get("csrf-token")).toBe("token-123");
    expect(await requests[1].json()).toMatchObject({
      operationName: "OffersContext_Offers_And_Items",
      variables: { pageSize: 999 },
    });
  });
});
