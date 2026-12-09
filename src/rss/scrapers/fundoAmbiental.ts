import { Effect } from "effect";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry, consume } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.fundoambiental.pt/listagem-noticias.aspx";

function parseDateFundoAmbiental(dateString: string): Date {
  const dateStr = dateString.replaceAll("-", "");
  return new Date(`${dateStr.slice(4, 8)}-${dateStr.slice(2, 4)}-${dateStr.slice(0, 2)}`);
}

interface FundoAmbientalEntry extends RSSEntry {
  dateString: string;
}

export async function parse(html: string): Promise<RSSData> {
  const entries: Array<FundoAmbientalEntry> = [];

  const rewriter = new HTMLRewriter()
    .on(".register", {
      element() {
        entries.push({
          dateString: "",
          id: "",
          link: "",
          text: "",
          title: "",
        });
      },
    })
    .on(".register .register-title", {
      text(text) {
        const lastEntry = entries.at(-1);
        if (lastEntry && text.text) {
          lastEntry.title = (lastEntry.title || "") + text.text;
        }
      },
    })
    .on(".register .register-title > a", {
      element(el) {
        const lastEntry = entries.at(-1);
        const href = el.getAttribute("href");
        if (lastEntry && href) {
          lastEntry.id = href;
          lastEntry.link = new URL(href, BASE_URL).href;
        }
      },
    })
    .on(".register .register-text", {
      text(text) {
        const lastEntry = entries.at(-1);
        if (lastEntry && text.text) {
          lastEntry.text = (lastEntry.text || "") + text.text;
        }
      },
    })
    .on(".register .register-date", {
      text(text) {
        const lastEntry = entries.at(-1);
        if (lastEntry && text.text) {
          lastEntry.dateString = (lastEntry.dateString || "") + text.text;
        }
      },
    });

  await consume(rewriter.transform(new Response(html)).body);

  const rssEntries: Array<RSSEntry> = entries.map((entry) => ({
    datetime: parseDateFundoAmbiental(entry.dateString),
    id: entry.id,
    link: entry.link,
    text: (entry.text ?? "").trim(),
    title: entry.title.trim(),
  }));

  return {
    description: "Fundo Ambiental – Últimas notícias",
    entries: rssEntries.filter(isValidRSSEntry),
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Fundo Ambiental – Últimas notícias",
  };
}

export const get = Effect.gen(function* () {
  const html = yield* getText(BASE_URL, { headers: { "user-agent": USERAGENT } });
  return yield* Effect.promise(() => parse(html));
});
