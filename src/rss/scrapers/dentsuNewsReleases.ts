import { Effect } from "effect";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry, consume } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.group.dentsu.com/en/news/release";

function parseDate(dateStr: string): Date | undefined {
  // Format: "Dec 25, 2025" or "Dec  2, 2025" (with extra space for single-digit days)
  const normalized = dateStr.replaceAll(/\s+/g, " ").trim();
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed;
  }
  return undefined;
}

export async function parse(html: string): Promise<RSSData> {
  const entries: Array<RSSEntry> = [];
  let currentEntry: RSSEntry | null = null;
  let inDateElement = false;
  let inTitleElement = false;

  const rewriter = new HTMLRewriter()
    .on("ul.list-date > li > a", {
      element(el) {
        const href = el.getAttribute("href");
        if (href) {
          const link = href.startsWith("http") ? href : `https://www.group.dentsu.com${href}`;
          currentEntry = {
            id: link,
            link,
            text: "",
            title: "",
          };
          entries.push(currentEntry);
        }
      },
    })
    .on("ul.list-date > li > a p.txt-date", {
      element() {
        inDateElement = true;
      },
      text(text) {
        if (currentEntry && inDateElement && text.text) {
          const date = parseDate(text.text);
          if (date) {
            currentEntry.datetime = date;
          }
        }
        if (text.lastInTextNode) {
          inDateElement = false;
        }
      },
    })
    .on("ul.list-date > li > a p.txt", {
      element() {
        inTitleElement = true;
      },
      text(text) {
        if (currentEntry && inTitleElement && text.text) {
          currentEntry.title += text.text;
          currentEntry.text = currentEntry.title;
        }
        if (text.lastInTextNode) {
          inTitleElement = false;
        }
      },
    });

  await consume(rewriter.transform(new Response(html)).body);

  return {
    description: "News Releases from Dentsu Group",
    entries: entries.filter((entry) => isValidRSSEntry(entry)),
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "News Releases - Dentsu Group Inc.",
  };
}

export const get = Effect.gen(function* () {
  const html = yield* getText(BASE_URL, {
    headers: { "content-type": "text/html", "user-agent": USERAGENT },
  });
  return yield* Effect.promise(() => parse(html));
});
