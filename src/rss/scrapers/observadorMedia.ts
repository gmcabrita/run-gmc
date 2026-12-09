import { Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { USERAGENT, consume, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const SITE_ORIGIN = "https://observador.pt";
const SECTION_PATH = "/seccao/sociedade/media/";
const BASE_URL = new URL(SECTION_PATH, SITE_ORIGIN).href;

interface DraftEntry extends RSSEntry {
  columnistName: string;
  publishedAt: string;
  topic: string;
}

const HTML_ENTITY_BY_NAME = new Map([
  ["amp", "&"],
  ["apos", "'"],
  ["gt", ">"],
  ["lt", "<"],
  ["nbsp", " "],
  ["quot", '"'],
]);

function decodeHtmlEntities(text: string): string {
  return text.replaceAll(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match: string, entity: string) => {
    const normalizedEntity = entity.toLowerCase();
    if (normalizedEntity.startsWith("#x")) {
      const codePoint = Number.parseInt(normalizedEntity.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }

    if (normalizedEntity.startsWith("#")) {
      const codePoint = Number.parseInt(normalizedEntity.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }

    return HTML_ENTITY_BY_NAME.get(normalizedEntity) ?? match;
  });
}

function normalizeWhitespace(text: string): string {
  return decodeHtmlEntities(text).replaceAll("\u00A0", " ").replaceAll(/\s+/g, " ").trim();
}

function getLastEntry(entries: Array<DraftEntry>): DraftEntry | undefined {
  return entries.at(-1);
}

function parseIsoDateTime(value: string): Date | undefined {
  const match = value.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})/);
  if (!match) {
    return undefined;
  }

  const parsed = new Date(match[0]);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function getImageURL(el: Element): string | undefined {
  const src = el.getAttribute("src") ?? el.getAttribute("data-src");
  if (!src || src.startsWith("data:")) {
    return undefined;
  }

  return new URL(src, SITE_ORIGIN).href;
}

function buildFeed(entries: Array<RSSEntry>): RSSData {
  return {
    description: "Observador Media",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Observador - Media",
  };
}

export async function parsePage(html: string): Promise<RSSData> {
  const draftEntries: Array<DraftEntry> = [];
  const entrySelector = '.editorial-grid .mod[class*="mod-posttype-"]';

  const rewriter = new HTMLRewriter()
    .on(entrySelector, {
      element() {
        draftEntries.push({
          columnistName: "",
          id: "",
          link: "",
          publishedAt: "",
          text: "",
          title: "",
          topic: "",
        });
      },
    })
    .on(`${entrySelector} .title a`, {
      element(el) {
        const entry = getLastEntry(draftEntries);
        const href = el.getAttribute("href");
        if (!entry || !href) {
          return;
        }

        const link = new URL(href, SITE_ORIGIN).href;
        entry.id = link;
        entry.link = link;
      },
      text(text) {
        const entry = getLastEntry(draftEntries);
        if (entry) {
          entry.title += text.text;
        }
      },
    })
    .on(`${entrySelector} .topic`, {
      text(text) {
        const entry = getLastEntry(draftEntries);
        if (entry) {
          entry.topic += text.text;
        }
      },
    })
    .on(`${entrySelector} .columnist-name a`, {
      text(text) {
        const entry = getLastEntry(draftEntries);
        if (entry) {
          entry.columnistName += text.text;
        }
      },
    })
    .on(`${entrySelector} .lead`, {
      text(text) {
        const entry = getLastEntry(draftEntries);
        if (entry) {
          entry.text = (entry.text ?? "") + text.text;
        }
      },
    })
    .on(`${entrySelector} time.timeago`, {
      element(el) {
        const entry = getLastEntry(draftEntries);
        const datetime = el.getAttribute("datetime") ?? el.getAttribute("title");
        if (entry && datetime) {
          entry.publishedAt = datetime;
        }
      },
    })
    .on(`${entrySelector} .image img`, {
      element(el) {
        const entry = getLastEntry(draftEntries);
        const imageURL = getImageURL(el);
        if (entry && imageURL && !entry.imageURL) {
          entry.imageURL = imageURL;
        }
      },
    });

  const body = rewriter.transform(new Response(html)).body;
  if (!body) {
    throw new Error("Missing response body");
  }

  await consume(body);

  return buildFeed(
    draftEntries
      .values()
      .map((entry) => {
        const title = normalizeWhitespace(entry.title);
        const lead = normalizeWhitespace(entry.text ?? "");
        const columnistName = normalizeWhitespace(entry.columnistName);
        const topic = normalizeWhitespace(entry.topic);

        return {
          datetime: parseIsoDateTime(entry.publishedAt),
          id: entry.id,
          imageURL: entry.imageURL,
          link: entry.link,
          text: lead || columnistName || topic || title,
          title,
        };
      })
      .filter(isValidRSSEntry)
      .toArray(),
  );
}

export class ObservadorMediaError extends Schema.TaggedError<
  ObservadorMediaError,
  { readonly brand: unique symbol }
>()("ObservadorMediaError", { message: Schema.String }) {}

export const get = Effect.gen(function* () {
  const response = yield* HttpClient.get(BASE_URL, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "user-agent": USERAGENT,
    },
  });

  if (response.status < 200 || response.status >= 300) {
    return yield* new ObservadorMediaError({
      message: `Observador request failed: ${response.status}`,
    });
  }

  const html = yield* response.text;
  return yield* Effect.promise(() => parsePage(html));
}).pipe(Effect.withSpan("observadorMedia.get"));
