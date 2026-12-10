import { describe, it, expect } from "vitest";
import { parse } from "./dentsuNewsReleases";
import html from "./__fixtures__/dentsu-news-releases.html";

describe("dentsuNewsReleases scraper", () => {
  it("parses internal, PDF and external releases with their dates", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.group.dentsu.com/en/news/release");
    expect(result.link).toBe("https://www.group.dentsu.com/en/news/release");
    expect(result.title).toBe("News Releases - Dentsu Group Inc.");
    expect(result.description).toBe("News Releases from Dentsu Group");
    expect(result.language).toBe("en");
    expect(result.entries).toEqual([
      {
        datetime: new Date(2025, 11, 25),
        id: "https://www.group.dentsu.com/en/news/release/001593.html",
        link: "https://www.group.dentsu.com/en/news/release/001593.html",
        text: "Yasuharu Sasaki Selected as Jury President for Two Categories, Digital Craft and Social & Creator, at the Dubai Lynx Awards 2026",
        title:
          "Yasuharu Sasaki Selected as Jury President for Two Categories, Digital Craft and Social & Creator, at the Dubai Lynx Awards 2026",
      },
      {
        datetime: new Date(2025, 11, 24),
        id: "https://www.group.dentsu.com/en/news/release/001591.html",
        link: "https://www.group.dentsu.com/en/news/release/001591.html",
        text: "Notice Concerning the Sale of a Fixed Asset (the Dentsu Ginza Building) and the Expected Recording of Gain on Sale",
        title:
          "Notice Concerning the Sale of a Fixed Asset (the Dentsu Ginza Building) and the Expected Recording of Gain on Sale",
      },
      {
        datetime: new Date(2025, 11, 2),
        id: "https://www.group.dentsu.com/en/news/release/001575.html",
        link: "https://www.group.dentsu.com/en/news/release/001575.html",
        text: "Dentsu and EASL Announce Strategic Long-Term Partnership to Elevate Asian Basketball and Sports Content in Asia Pacific",
        title:
          "Dentsu and EASL Announce Strategic Long-Term Partnership to Elevate Asian Basketball and Sports Content in Asia Pacific",
      },
      {
        datetime: new Date(2025, 10, 14),
        id: "https://www.group.dentsu.com/en/news/release/pdf-cms/2025059-1114en.pdf",
        link: "https://www.group.dentsu.com/en/news/release/pdf-cms/2025059-1114en.pdf",
        text: "Notice Regarding the Revision of the Full-Year Consolidated Earnings Forecast for FY2025",
        title:
          "Notice Regarding the Revision of the Full-Year Consolidated Earnings Forecast for FY2025",
      },
      {
        datetime: new Date(2025, 9, 28),
        id: "https://www.dentsu.com/news-releases/dentsu-unveils-key-2026-media-trends-human-truths-in-the-algorithmic-era",
        link: "https://www.dentsu.com/news-releases/dentsu-unveils-key-2026-media-trends-human-truths-in-the-algorithmic-era",
        text: "Dentsu Unveils Key 2026 Media Trends: Human Truths in The Algorithmic Era",
        title: "Dentsu Unveils Key 2026 Media Trends: Human Truths in The Algorithmic Era",
      },
    ]);
  });
});
