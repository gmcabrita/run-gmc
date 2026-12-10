import { describe, it, expect } from "vitest";
import { parse } from "./adsOfTheWorldBlog";
import html from "./__fixtures__/ads-of-the-world.html";

describe("adsOfTheWorldBlog scraper", () => {
  it("parses campaigns from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.adsoftheworld.com/blog/feed");
    expect(result.link).toBe("https://www.adsoftheworld.com/blog/feed");
    expect(result.title).toBe("Highlighted Campaigns – Ads of the World");
    expect(result.description).toBe("Highlighted Campaigns – Ads of the World");
    expect(result.language).toBe("en");
    expect(result.entries).toHaveLength(60);
    expect(result.entries[0]).toEqual({
      id: "https://www.adsoftheworld.com/campaigns/off-to-26",
      imageURL: "https://image.adsoftheworld.com/dwyhdutn492eeirmxtxdmcxyyp06",
      link: "https://www.adsoftheworld.com/campaigns/off-to-26",
      text: "auto.rubusiness | Off to '26! | Agency: Shchi",
      title: "auto.rubusiness | Off to '26! | Agency: Shchi",
    });
    expect(result.entries.at(-1)).toEqual({
      id: "https://www.adsoftheworld.com/campaigns/could-have-been-a-heineken",
      imageURL: "https://image.adsoftheworld.com/65ckp1zol2bjp3mp748g5voma5h3",
      link: "https://www.adsoftheworld.com/campaigns/could-have-been-a-heineken",
      text: "Heineken | Could Have Been a Heineken | Agency: LePub Milan",
      title: "Heineken | Could Have Been a Heineken | Agency: LePub Milan",
    });
  });
});
