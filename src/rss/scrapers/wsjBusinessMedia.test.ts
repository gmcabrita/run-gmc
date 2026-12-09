import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UpstreamStatusError } from "@platform/http";
import { runTest } from "../../testing";
import xml from "./__fixtures__/wsj-business-media.xml";
import { get, parse } from "./wsjBusinessMedia";

describe("wsjBusinessMedia scraper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("filters the WSJ Business feed to media article paths", () => {
    const result = parse(xml);

    expect(result).toMatchObject({
      description: "Media news and analysis from The Wall Street Journal",
      id: "https://www.wsj.com/business/media",
      language: "en",
      link: "https://www.wsj.com/business/media",
      title: "WSJ - Business Media",
    });
    expect(result.entries).toHaveLength(4);
    expect(result.entries.map((entry) => entry.title)).toStrictEqual([
      "Casey Wasserman’s Talent Agency to Buy Out His Stake Using Private-Equity Financing",
      "Canada to Cease Compelling U.S. Streamers to Help Finance Domestic Broadcasting",
      "CBS News Adds Ross Douthat and Sebastian Junger to ‘60 Minutes’",
      "CMO Today Article Included in Media",
    ]);
    expect(result.entries.map((entry) => entry.link)).not.toContain(
      "https://www.wsj.com/business/not-a-media-article-87654321",
    );
    expect(
      result.entries.filter((entry) => entry.link.includes("casey-wassermans-talent-agency")),
    ).toHaveLength(1);
  });

  it("extracts canonical links, summaries, dates, and images", () => {
    const result = parse(xml);

    expect(result.entries[0]).toEqual({
      datetime: new Date("2026-07-29T00:12:00Z"),
      id: "https://www.wsj.com/business/media/casey-wassermans-talent-agency-to-buy-out-his-stake-using-private-equity-financing-6ca51131",
      imageURL: "https://images.wsj.net/im-24657121?size=1.16",
      link: "https://www.wsj.com/business/media/casey-wassermans-talent-agency-to-buy-out-his-stake-using-private-equity-financing-6ca51131",
      text: "Casey Wasserman’s talent and marketing agency will buy his remaining stake using a new investment from Providence Equity Partners.",
      title: "Casey Wasserman’s Talent Agency to Buy Out His Stake Using Private-Equity Financing",
    });
  });

  it("fetches the public Dow Jones Business feed", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(xml));

    const result = await runTest(get);

    const [input, init] = fetchSpy.mock.calls[0];
    const feedRequest = new Request(input, init);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.entries).toHaveLength(4);
    expect(feedRequest.url).toBe("https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness");
    expect(feedRequest.headers.get("Accept")).toContain("application/rss+xml");
  });

  it("rejects failed feed requests", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));

    const error = await runTest(Effect.flip(get));

    expect(error).toBeInstanceOf(UpstreamStatusError);
    expect(error.message).toBe("WSJ Business RSS request failed: 503");
  });

  it("rejects invalid RSS documents", () => {
    expect(() => parse("<html></html>")).toThrow("Invalid WSJ Business RSS feed");
  });
});
