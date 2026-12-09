import { Effect } from "effect";
import { Mailer } from "@email";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry, consume } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

export async function parse(html: string): Promise<RSSData> {
  const entries: Array<RSSEntry> = [];
  const rewriter = new HTMLRewriter()
    .on(".hobbie-card", {
      element() {
        entries.push({
          id: "",
          link: "",
          text: "",
          title: "",
        });
      },
    })
    .on(".hobbie-card .hobbie-card__title", {
      text(text) {
        const lastEntry = entries.at(-1);
        if (lastEntry && text.text) {
          lastEntry.title = (lastEntry.title || "") + text.text;
        }
      },
    })
    .on(".hobbie-card a.button--hobbie", {
      element(el) {
        const lastEntry = entries.at(-1);
        const href = el.getAttribute("href");
        if (lastEntry && href) {
          const link = new URL(href, "https://cinecartaz.publico.pt").href;
          lastEntry.id = link;
          lastEntry.link = link;
        }
      },
    })
    .on(".hobbie-card .hobbie-card__image img", {
      element(el) {
        const lastEntry = entries.at(-1);
        const src = el.getAttribute("src");
        if (lastEntry && src) {
          lastEntry.imageURL = src;
        }
      },
    });

  await consume(rewriter.transform(new Response(html)).body);
  return {
    description: "Passatempos | Cinecartaz",
    entries: entries
      .values()
      .map((entry) => ({
        ...entry,
        text: entry.title.trim().replaceAll("\n", " | "),
        title: entry.title.trim().replaceAll("\n", " | "),
      }))
      .filter((entry: RSSEntry) => isValidRSSEntry(entry))
      .toArray(),
    id: "https://cinecartaz.publico.pt/passatempos",
    language: "pt",
    link: "https://cinecartaz.publico.pt/passatempos",
    title: "Passatempos | Cinecartaz",
  };
}

export const get = getText("https://cinecartaz.publico.pt/passatempos", {
  headers: {
    "Content-Type": "text/html",
    "user-agent": USERAGENT,
  },
}).pipe(Effect.flatMap((html) => Effect.promise(() => parse(html))));

export const sendCinecartazEntriesByEmail = Effect.gen(function* () {
  const mailer = yield* Mailer;
  const data = yield* get;

  for (const entry of data.entries) {
    yield* mailer.sendIdempotent({
      body: `<h2><a href="${entry.link}">${entry.title}</a></h2>
              <p>${entry.text}</p>${entry.imageURL ? `<br><img src="${entry.imageURL}"></img>` : ""}`.trim(),
      idempotencyKey: `cinecartaz-${entry.id}`,
      subject: `[Passatempo Cinecartaz] ${entry.title}`,
      to: "goncalo.mendes.cabrita@gmail.com",
    });
  }

  return data;
}).pipe(Effect.withSpan("cinecartaz.sendEntriesByEmail"));
