import { describe, it, expect } from "vitest";
import { parse } from "./kirShatrovBlog";
import html from "./__fixtures__/kir-shatrov.html";

describe("kirShatrovBlog scraper", () => {
  it("parses blog posts from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://kirshatrov.com/posts/");
    expect(result.link).toBe("https://kirshatrov.com/posts/");
    expect(result.title).toBe("Kir Shatrov");
    expect(result.description).toBe("Kir Shatrov");
    expect(result.language).toBe("en");

    expect(result.entries).toHaveLength(79);
    expect(result.entries[0]).toEqual({
      id: "https://kirshatrov.com/posts/iteration-api-design",
      link: "https://kirshatrov.com/posts/iteration-api-design",
      text: "Lessons in Iteration API Design",
      title: "Lessons in Iteration API Design",
    });
    expect(result.entries.at(-1)).toEqual({
      id: "https://kirshatrov.com/posts/s3-direct-uploads",
      link: "https://kirshatrov.com/posts/s3-direct-uploads",
      text: "Direct uploads with AWS S3 and Rails",
      title: "Direct uploads with AWS S3 and Rails",
    });
  });
});
