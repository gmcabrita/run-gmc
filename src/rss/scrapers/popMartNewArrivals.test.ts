import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpstreamStatusError } from "@platform/http";
import { runTest } from "../../testing";
import { get, parse } from "./popMartNewArrivals";

const API_URL = "https://prod-uk-online-api.popmart.com/rpc/ec/spu/findNewProductCalendar";

const payload = {
  json: {
    items: [
      {
        bannerImages: [
          {
            link_trans: { "en-us": "https://prod-server-r2.popmart.com/uploads/intro.mp4" },
            type: "video",
          },
          {
            link_trans: { "en-us": "https://prod-server-r2.popmart.com/uploads/商品-1.jpg" },
            type: "image",
          },
        ],
        businessType: "shop",
        currency: "EUR",
        id: "e46d205c-d764-4643-9b4a-c87999d23be8",
        name_trans: { "en-us": "VALORANT Classic Agents Series Figures Blind Box" },
        npcImages_trans: { "en-us": "https://prod-server-r2.popmart.com/uploads/商品_71.jpg" },
        price: 1500,
        saleStartAt: "2026-12-03T16:00:00.000Z",
        slugTitle: "valorant-classic-agents-series-figures-blind-box",
        subTitle_trans: { "en-us": "" },
        tags: ["OUT_OF_STOCK", "NEW"],
        type: "normal",
      },
      {
        businessType: "draw",
        currency: "EUR",
        id: "draw-1",
        name_trans: { "en-us": "THE MONSTERS Box Set" },
        npcImages_trans: { "en-us": "https://prod-server-r2.popmart.com/uploads/draw.png" },
        price: 2000,
        saleStartAt: "not a date",
        slugTitle: "the-monsters-box-set",
        subTitle_trans: { "en-us": "Limited" },
        tags: ["NEW"],
        type: "normal",
      },
      {
        id: "untitled",
        name_trans: { "en-us": "" },
      },
      {
        name_trans: { "en-us": "Missing id" },
      },
    ],
  },
};

describe("popMartNewArrivals scraper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses new arrivals into feed entries", () => {
    const result = parse(payload);

    expect(result).toMatchObject({
      id: "https://www.popmart.com/pt/new-arrivals",
      link: "https://www.popmart.com/pt/new-arrivals",
      title: "POP MART - New Arrivals (PT)",
    });
    expect(result.entries).toEqual([
      {
        datetime: new Date("2026-12-03T16:00:00.000Z"),
        id: "e46d205c-d764-4643-9b4a-c87999d23be8",
        imageURL:
          "https://prod-server-r2.popmart.com/cdn-cgi/image/width=640,format=jpeg/uploads/%E5%95%86%E5%93%81-1.jpg",
        link: "https://www.popmart.com/pt/products/valorant-classic-agents-series-figures-blind-box/e46d205c-d764-4643-9b4a-c87999d23be8",
        text: "15,00 € · Out of stock",
        title: "VALORANT Classic Agents Series Figures Blind Box",
      },
      {
        datetime: undefined,
        id: "draw-1",
        imageURL:
          "https://prod-server-r2.popmart.com/cdn-cgi/image/width=640,format=jpeg/uploads/draw.png",
        link: "https://www.popmart.com/pt/pop-now/box-set/the-monsters-box-set/draw-1",
        text: "Limited · 20,00 €",
        title: "THE MONSTERS Box Set",
      },
    ]);
  });

  it("returns no entries for an unexpected payload", () => {
    expect(parse({ code: 500, message: "global.unrecognized_region" }).entries).toEqual([]);
  });

  it("requests the Portuguese region from the API", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(payload));

    const result = await runTest(get);

    const request = new Request(...fetchSpy.mock.calls[0]);
    expect(request.url).toBe(API_URL);
    expect(request.method).toBe("POST");
    expect(request.headers.get("x-area")).toBe("PT");
    expect(await request.json()).toEqual({ json: { businessTypes: ["shop", "draw"] } });
    expect(result.entries).toHaveLength(2);
  });

  it("reports failed API requests", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 403 }));

    const error = await runTest(Effect.flip(get));

    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error.message).toBe("POP MART new arrivals request failed: 403");
  });
});
