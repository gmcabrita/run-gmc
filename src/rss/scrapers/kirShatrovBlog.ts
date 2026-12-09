import { Effect } from "effect";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry, consume } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

export async function parse(html: string): Promise<RSSData> {
  const entries: Array<RSSEntry> = [];
  const rewriter = new HTMLRewriter().on("a[href^='/posts/']", {
    element(el) {
      const href = el.getAttribute("href");
      if (href && href.startsWith("/posts/")) {
        const link = new URL(href, "https://kirshatrov.com").href;
        entries.push({
          id: link,
          link,
          text: "",
          title: "",
        });
      }
    },
    text(text) {
      const lastEntry = entries.at(-1);
      if (lastEntry && text.text) {
        lastEntry.title = (lastEntry.title || "") + text.text;
      }
    },
  });

  await consume(rewriter.transform(new Response(html)).body);
  return {
    description: "Kir Shatrov",
    entries: entries
      .values()
      .map((entry) => ({
        ...entry,
        text: entry.title.trim().replaceAll("\n", " | "),
        title: entry.title.trim().replaceAll("\n", " | "),
      }))
      .filter((entry: RSSEntry) => isValidRSSEntry(entry))
      .toArray(),
    id: "https://kirshatrov.com/posts/",
    language: "en",
    link: "https://kirshatrov.com/posts/",
    title: "Kir Shatrov",
  };
}

export const get = Effect.gen(function* () {
  const html = yield* getText("https://kirshatrov.com/posts/", {
    headers: { "content-type": "text/html", "user-agent": USERAGENT },
  });
  return yield* Effect.promise(() => parse(html));
});
