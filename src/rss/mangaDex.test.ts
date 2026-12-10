import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpstreamStatusError } from "@platform/http";
import { makeTestLayer, runTest } from "../testing";
import json from "./scrapers/__fixtures__/berserk.json";
import { buildMangaDexFeedUrl, getMangaDexFeed, parseMangaDexFeed } from "./mangaDex";
import type { MangaDexFeedConfig } from "./mangaDex";

const config = {
  excludedGroupIds: ["48d8a115-31b6-462f-a0db-04cc09846453"],
  language: "en",
  limit: 10,
  mangaId: "801513ba-a712-498c-8f57-cae55b38cc92",
  mangaSlug: "berserk",
  mangaTitle: "Berserk",
} satisfies MangaDexFeedConfig;

describe("buildMangaDexFeedUrl", () => {
  it("builds a MangaDex chapter feed request", () => {
    const url = new URL(buildMangaDexFeedUrl(config));

    expect(url.origin).toBe("https://api.mangadex.org");
    expect(url.pathname).toBe("/manga/801513ba-a712-498c-8f57-cae55b38cc92/feed");
    expect(url.searchParams.getAll("translatedLanguage[]")).toEqual(["en"]);
    expect(url.searchParams.getAll("excludedGroups[]")).toEqual([
      "48d8a115-31b6-462f-a0db-04cc09846453",
    ]);
    expect(url.searchParams.getAll("includes[]")).toEqual(["scanlation_group", "manga"]);
    expect(url.searchParams.getAll("contentRating[]")).toEqual([
      "safe",
      "suggestive",
      "erotica",
      "pornographic",
    ]);
    expect(url.searchParams.get("limit")).toBe("10");
    expect(url.searchParams.get("order[volume]")).toBe("desc");
    expect(url.searchParams.get("order[chapter]")).toBe("desc");
    expect(url.searchParams.get("offset")).toBe("0");
    expect(url.searchParams.get("includeUnavailable")).toBe("0");
  });
});

describe("parseMangaDexFeed", () => {
  it("parses MangaDex chapters with scanlation group and volume details", () => {
    expect(parseMangaDexFeed(json, config)).toEqual({
      description: "Berserk chapter releases from MangaDex",
      entries: [
        {
          datetime: new Date("2026-07-09T22:35:41+00:00"),
          id: "a8a25d77-245f-4b35-9a24-b831e27e090e",
          link: "https://mangadex.org/chapter/a8a25d77-245f-4b35-9a24-b831e27e090e",
          text: "<strong>Scanlation group:</strong> Evil Genius<br><strong>Chapter:</strong> 386<br>Can You Catch Hold of a Migrating Bird in the Clouds?",
          title:
            "Berserk — Chapter 386: Can You Catch Hold of a Migrating Bird in the Clouds? — Evil Genius",
        },
        {
          datetime: new Date("2025-06-29T11:22:07+00:00"),
          id: "81141fcf-a0bc-49a5-9512-090390e4a331",
          link: "https://mangadex.org/chapter/81141fcf-a0bc-49a5-9512-090390e4a331",
          text: "<strong>Scanlation group:</strong> Evil Genius<br><strong>Volume:</strong> 43<br><strong>Chapter:</strong> 382<br>Tomb",
          title: "Berserk — Chapter 382: Tomb — Evil Genius",
        },
      ],
      id: "https://mangadex.org/title/801513ba-a712-498c-8f57-cae55b38cc92/berserk",
      language: "en",
      link: "https://mangadex.org/title/801513ba-a712-498c-8f57-cae55b38cc92/berserk",
      title: "Berserk chapters",
    });
  });

  it("returns no entries for an invalid response", () => {
    expect(parseMangaDexFeed({ data: "invalid" }, config).entries).toEqual([]);
  });

  it("applies reusable manga metadata", () => {
    const result = parseMangaDexFeed(json, {
      ...config,
      mangaId: "another-manga-id",
      mangaSlug: undefined,
      mangaTitle: "Another Manga",
    });

    expect(result.id).toBe("https://mangadex.org/title/another-manga-id");
    expect(result.title).toBe("Another Manga chapters");
    expect(result.description).toBe("Another Manga chapter releases from MangaDex");
    expect(result.entries[0].title).toContain("Another Manga — Chapter 386");
    expect(result.entries[0].title).toContain("Evil Genius");
  });

  it("keeps chapters with malformed optional fields", () => {
    const result = parseMangaDexFeed(
      {
        data: [
          {
            attributes: {
              chapter: "7",
              publishAt: false,
              title: { invalid: true },
              volume: 42,
            },
            id: "chapter-id",
            relationships: [],
          },
        ],
      },
      config,
    );

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]).toMatchObject({
      datetime: undefined,
      id: "chapter-id",
      title: "Berserk — Chapter 7 — Unknown scanlation group",
    });
  });
});

describe("getMangaDexFeed", () => {
  const relayLayer = makeTestLayer({
    HTTP_RELAY_TOKEN: "relay-token",
    HTTP_RELAY_URL: "https://relay.example.com/fetch",
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("requests the feed through the relay in plain mode", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => Response.json(json));

    const result = await runTest(getMangaDexFeed(config), relayLayer);

    const request = new Request(...(fetchSpy.mock.calls[0] ?? [""]));
    expect(request.url).toBe(
      "https://relay.example.com/fetch/https://api.mangadex.org/manga/801513ba-a712-498c-8f57-cae55b38cc92/feed?translatedLanguage%5B%5D=en&excludedGroups%5B%5D=48d8a115-31b6-462f-a0db-04cc09846453&limit=10&includes%5B%5D=scanlation_group&includes%5B%5D=manga&order%5Bvolume%5D=desc&order%5Bchapter%5D=desc&offset=0&contentRating%5B%5D=safe&contentRating%5B%5D=suggestive&contentRating%5B%5D=erotica&contentRating%5B%5D=pornographic&includeUnavailable=0",
    );
    expect(request.headers.get("x-relay-client")).toBe("plain");
    expect(request.headers.get("accept-language")).toBe("en");
    expect(result.entries).toHaveLength(2);
  });

  it("fails on unsuccessful responses", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(null, { status: 403 }),
    );

    const error = await runTest(Effect.flip(getMangaDexFeed(config)), relayLayer);

    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error.message).toBe("MangaDex request failed: 403");
  });
});
