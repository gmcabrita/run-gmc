import { Effect } from "effect";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry, consume } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

export async function parse(html: string): Promise<RSSData> {
  const entries: Array<RSSEntry> = [];
  const rewriter = new HTMLRewriter()
    .on(".wrapper-news", {
      element() {
        entries.push({
          id: "",
          link: "",
          text: "",
          title: "",
        });
      },
    })
    .on(".wrapper-news h1.title a", {
      element(el) {
        const lastEntry = entries.at(-1);
        const href = el.getAttribute("href");
        if (lastEntry && href) {
          lastEntry.id = href;
          lastEntry.link = href;
        }
      },
      text(text) {
        const lastEntry = entries.at(-1);
        if (lastEntry && text.text) {
          lastEntry.title = (lastEntry.title || "") + text.text;
        }
      },
    })
    .on(".wrapper-news .publishedDate", {
      element(el) {
        const lastEntry = entries.at(-1);
        const datetime = el.getAttribute("datetime");
        if (lastEntry && datetime) {
          lastEntry.datetime = new Date(datetime);
        }
      },
    });

  await consume(rewriter.transform(new Response(html)).body);
  return {
    description: "Impresa – Investidores",
    entries: entries
      .values()
      .map((entry) => ({
        ...entry,
        text: entry.title.trim().replaceAll("\n", " | "),
        title: entry.title.trim().replaceAll("\n", " | "),
      }))
      .filter((entry: RSSEntry) => isValidRSSEntry(entry))
      .toArray(),
    id: "https://www.impresa.pt/pt/investidores",
    language: "pt",
    link: "https://www.impresa.pt/pt/investidores",
    title: "Impresa – Investidores",
  };
}

export const get = Effect.gen(function* () {
  const html = yield* getText(
    "https://www.impresa.pt/api/molecule/category/pt/investidores?types=MEDIA&limit=50",
    { headers: { "content-type": "text/html", "user-agent": USERAGENT } },
  );
  return yield* Effect.promise(() => parse(html));
});
