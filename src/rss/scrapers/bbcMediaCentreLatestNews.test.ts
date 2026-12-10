import { describe, expect, it } from "vitest";
import { parse } from "./bbcMediaCentreLatestNews";
import json from "./__fixtures__/bbc-media-centre-latest-news.json";

describe("bbcMediaCentreLatestNews parser", () => {
  it("parses BBC Media Centre latest news articles", () => {
    const result = parse(json);

    expect(result.id).toBe("https://www.bbc.co.uk/mediacentre/latestnews");
    expect(result.link).toBe("https://www.bbc.co.uk/mediacentre/latestnews");
    expect(result.title).toBe("BBC Media Centre - Latest News");
    expect(result.description).toBe("BBC Media Centre latest news");
    expect(result.language).toBe("en");
    expect(result.entries).toEqual([
      {
        datetime: new Date("2026-03-24T11:00:00.000Z"),
        id: "ipages-media-centre:page-standard-asian-network-represents-announces-new-presenters-230326142951",
        imageURL: "https://ichef.bbci.co.uk/images/ic/$recipe/p0n8b7sf.jpg",
        link: "https://www.bbc.co.uk/mediacentre/2026/asian-network-represents-new-presenters",
        text: "BBC Asian Network welcomes 12 brand new presenter to host Asian Network Represents from April 2026 to March 2027",
        title: "Asian Network Represents announces new presenters",
      },
      {
        datetime: new Date("2026-03-23T16:16:46.744Z"),
        id: "fallback-description",
        imageURL: "https://www.bbc.co.uk/images/fallback.jpg",
        link: "https://www.bbc.co.uk/mediacentre/2026/fallback-title",
        text: "Fallback title",
        title: "Fallback title",
      },
    ]);
  });

  it("keeps articles with malformed optional fields", () => {
    const result = parse({
      hits: {
        hits: [
          {
            _id: "tolerant-entry",
            _source: {
              description: { invalid: true },
              fullUrl: 42,
              imageUrl: false,
              modifiedDate: "2025-01-01T12:00:00Z",
              name: "Tolerant entry",
              originalDate: ["invalid"],
              url: "/mediacentre/tolerant-entry",
            },
          },
        ],
      },
    });

    expect(result.entries).toEqual([
      {
        datetime: new Date("2025-01-01T12:00:00Z"),
        id: "tolerant-entry",
        imageURL: undefined,
        link: "https://www.bbc.co.uk/mediacentre/tolerant-entry",
        text: "Tolerant entry",
        title: "Tolerant entry",
      },
    ]);
  });
});
