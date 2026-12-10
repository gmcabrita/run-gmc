import { describe, it, expect } from "vitest";
import { parse } from "./kitLangtonBlog";
import html from "./__fixtures__/kit-langton.html";

describe("kitLangtonBlog scraper", () => {
  it("parses blog posts from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.kitlangton.com/");
    expect(result.link).toBe("https://www.kitlangton.com/");
    expect(result.title).toBe("Kit Langton");
    expect(result.description).toBe("Kit Langton");
    expect(result.language).toBe("en");

    expect(result.entries).toEqual([
      {
        id: "https://www.kitlangton.com/posts/an-ancient-hortation",
        link: "https://www.kitlangton.com/posts/an-ancient-hortation",
        text: "The Ovoid Conglomerate",
        title: "The Ovoid Conglomerate",
      },
      {
        id: "https://www.kitlangton.com/posts/spare-thoughts-on-app-design",
        link: "https://www.kitlangton.com/posts/spare-thoughts-on-app-design",
        text: "Spare Thoughts on App Design",
        title: "Spare Thoughts on App Design",
      },
    ]);
  });
});
