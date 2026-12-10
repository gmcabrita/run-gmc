import { describe, it, expect } from "vitest";
import { parse } from "./jeremyEvansBlog";
import html from "./__fixtures__/jeremy-evans.html";

describe("jeremyEvansBlog scraper", () => {
  it("parses blog posts from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://code.jeremyevans.net/");
    expect(result.link).toBe("https://code.jeremyevans.net/");
    expect(result.title).toBe("Jeremy Evans");
    expect(result.description).toBe("Jeremy Evans");
    expect(result.language).toBe("en");

    expect(result.entries.map((entry) => entry.title)).toEqual([
      "2024-10-13 Adding IPv6 to My Home Network",
      "2023-02-14 Speeding Up Tests in Applications Using Sequel, Roda, and rack-unreloader",
      "2022-11-01 Forcing Sequential Scans on PostgreSQL",
      "2022-09-02 Migrating Off Heroku",
      "2022-01-20 Using An SSH Reverse Tunnel for Remote System Maintenance",
      "2021-07-29 Running My Own Email Server",
    ]);
    expect(result.entries[0]).toEqual({
      id: "https://code.jeremyevans.net/2024-11-03-adding-ipv6-to-my-home-network.html",
      link: "https://code.jeremyevans.net/2024-11-03-adding-ipv6-to-my-home-network.html",
      text: "2024-10-13 Adding IPv6 to My Home Network",
      title: "2024-10-13 Adding IPv6 to My Home Network",
    });
  });
});
