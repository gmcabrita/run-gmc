import { Effect, Option, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { USERAGENT, consume, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const SITE_ORIGIN = "https://www.culturgest.pt";
const BASE_URL = new URL("/pt/programacao/por-evento/", SITE_ORIGIN).href;
const AJAX_URL = new URL("/pt/programacao/schedule/events/", SITE_ORIGIN).href;

const PT_MONTH_INDEX = new Map([
  ["jan", 0],
  ["janeiro", 0],
  ["fev", 1],
  ["fevereiro", 1],
  ["mar", 2],
  ["marco", 2],
  ["abr", 3],
  ["abril", 3],
  ["mai", 4],
  ["maio", 4],
  ["jun", 5],
  ["junho", 5],
  ["jul", 6],
  ["julho", 6],
  ["ago", 7],
  ["agosto", 7],
  ["set", 8],
  ["setembro", 8],
  ["out", 9],
  ["outubro", 9],
  ["nov", 10],
  ["novembro", 10],
  ["dez", 11],
  ["dezembro", 11],
]);

type DraftEvent = {
  dateLabel: string;
  datetime?: Date;
  fallbackTitle: string;
  imageURL?: string;
  link: string;
  subtitle: string;
  tags: Array<string>;
  title: string;
  types: Array<string>;
};

function normalizeWhitespace(value: string): string {
  return value.replaceAll(/\s+/g, " ").trim();
}

function normalizeToken(value: string): string {
  return normalizeWhitespace(value)
    .toLowerCase()
    .normalize("NFD")
    .replaceAll(/[\u0300-\u036f]/g, "")
    .replaceAll(".", "");
}

function normalizeDateLabel(value: string): string {
  return normalizeWhitespace(value).replaceAll(/\s*([\u2013\u2014-])\s*/g, " $1 ");
}

function getLastEvent(events: Array<DraftEvent>): DraftEvent | undefined {
  return events.at(-1);
}

function pushUnique(values: Array<string>, value: string): void {
  const normalized = normalizeWhitespace(value);
  if (normalized.length === 0 || values.includes(normalized)) {
    return;
  }

  values.push(normalized);
}

function toAbsoluteUrl(value: string): string {
  return new URL(value, SITE_ORIGIN).href;
}

function normalizeEventLink(href: string): string {
  const url = new URL(href, SITE_ORIGIN);
  if (href.endsWith("?")) {
    url.search = "";
  }

  return url.href;
}

function parseUtcDate(year: number, monthIndex: number, day: number): Date | undefined {
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex) || !Number.isFinite(day)) {
    return undefined;
  }

  const parsed = new Date(Date.UTC(year, monthIndex, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== monthIndex ||
    parsed.getUTCDate() !== day
  ) {
    return undefined;
  }

  return parsed;
}

function parsePtDate(value: string): Date | undefined {
  const normalized = normalizeToken(value).replaceAll(/[\u2013\u2014]/g, "-");

  const crossMonthMatch = normalized.match(
    /^(\d{1,2})\s+([a-z]+)\s*-\s*\d{1,2}\s+([a-z]+)\s+(\d{4})$/,
  );
  if (crossMonthMatch) {
    const day = Number(crossMonthMatch[1]);
    const monthIndex = PT_MONTH_INDEX.get(crossMonthMatch[2] ?? "");
    const year = Number(crossMonthMatch[4]);
    return monthIndex === undefined ? undefined : parseUtcDate(year, monthIndex, day);
  }

  const rangeMatch = normalized.match(/^(\d{1,2})\s*-\s*\d{1,2}\s+([a-z]+)\s+(\d{4})$/);
  if (rangeMatch) {
    const day = Number(rangeMatch[1]);
    const monthIndex = PT_MONTH_INDEX.get(rangeMatch[2] ?? "");
    const year = Number(rangeMatch[3]);
    return monthIndex === undefined ? undefined : parseUtcDate(year, monthIndex, day);
  }

  const singleMatch = normalized.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (!singleMatch) {
    return undefined;
  }

  const day = Number(singleMatch[1]);
  const monthIndex = PT_MONTH_INDEX.get(singleMatch[2] ?? "");
  const year = Number(singleMatch[3]);
  return monthIndex === undefined ? undefined : parseUtcDate(year, monthIndex, day);
}

function buildTitle(event: DraftEvent): string {
  const title = normalizeWhitespace(event.title) || normalizeWhitespace(event.fallbackTitle);
  const subtitle = normalizeWhitespace(event.subtitle);

  if (title.length > 0 && subtitle.length > 0 && !title.includes(subtitle)) {
    return `${title} - ${subtitle}`;
  }

  return title || subtitle;
}

function buildText(event: DraftEvent): string | undefined {
  const parts = [normalizeDateLabel(event.dateLabel), ...event.types, ...event.tags].filter(
    (value) => value.length > 0,
  );

  return parts.length > 0 ? parts.join(" | ") : undefined;
}

function buildEntry(event: DraftEvent): RSSEntry {
  return {
    datetime: event.datetime,
    id: event.link,
    imageURL: event.imageURL,
    link: event.link,
    text: buildText(event),
    title: buildTitle(event),
  };
}

export async function parse(html: string): Promise<RSSData> {
  const events: Array<DraftEvent> = [];
  let currentType = "";
  let currentTag = "";
  let insideMobileTypes = false;
  let insideSubtitle = false;

  const rewriter = new HTMLRewriter()
    .on("article.events-item", {
      element() {
        events.push({
          dateLabel: "",
          fallbackTitle: "",
          link: "",
          subtitle: "",
          tags: [],
          title: "",
          types: [],
        });
      },
    })
    .on("article.events-item a[href]", {
      element(el) {
        const event = getLastEvent(events);
        if (!event || event.link) {
          return;
        }

        const href = el.getAttribute("href")?.trim();
        if (!href) {
          return;
        }

        event.link = normalizeEventLink(href);
      },
    })
    .on("article.events-item picture img", {
      element(el) {
        const event = getLastEvent(events);
        if (!event) {
          return;
        }

        const src = el.getAttribute("src")?.trim();
        if (!event.imageURL && src) {
          event.imageURL = toAbsoluteUrl(src);
        }

        const alt = el.getAttribute("alt")?.trim();
        if (!event.fallbackTitle && alt) {
          event.fallbackTitle = alt;
        }
      },
    })
    .on("article.events-item .event-date", {
      element(el) {
        el.onEndTag(() => {
          const event = getLastEvent(events);
          if (!event || event.datetime) {
            return;
          }

          event.datetime = parsePtDate(event.dateLabel);
        });
      },
      text(text) {
        const event = getLastEvent(events);
        if (!event || !text.text) {
          return;
        }

        event.dateLabel += text.text;
      },
    })
    .on("article.events-item .event-title", {
      text(text) {
        const event = getLastEvent(events);
        if (!event || !text.text) {
          return;
        }

        if (insideSubtitle) {
          event.subtitle += text.text;
          return;
        }

        event.title += text.text;
      },
    })
    .on("article.events-item .event-title .subtitle", {
      element(el) {
        insideSubtitle = true;
        el.onEndTag(() => {
          insideSubtitle = false;
        });
      },
    })
    .on("article.events-item .event-types.mobile", {
      element(el) {
        insideMobileTypes = true;
        el.onEndTag(() => {
          insideMobileTypes = false;
        });
      },
    })
    .on("article.events-item .event-types .type", {
      element(el) {
        currentType = "";
        el.onEndTag(() => {
          if (insideMobileTypes) {
            return;
          }

          const event = getLastEvent(events);
          if (!event) {
            return;
          }

          pushUnique(event.types, currentType);
        });
      },
      text(text) {
        currentType += text.text;
      },
    })
    .on("article.events-item .event-tags li", {
      element(el) {
        currentTag = "";
        el.onEndTag(() => {
          const event = getLastEvent(events);
          if (!event) {
            return;
          }

          pushUnique(event.tags, currentTag);
        });
      },
      text(text) {
        currentTag += text.text;
      },
    });

  const transformed = rewriter.transform(new Response(html));
  if (transformed.body === null) {
    throw new Error("Missing response body");
  }

  await consume(transformed.body);

  return {
    description: "Agenda de eventos da Culturgest",
    entries: events.values().map(buildEntry).filter(isValidRSSEntry).toArray(),
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Agenda | Culturgest",
  };
}

export class CulturgestEventosError extends Schema.TaggedError<
  CulturgestEventosError,
  { readonly brand: unique symbol }
>()("CulturgestEventosError", { message: Schema.String }) {}

export const get = Effect.gen(function* () {
  const response = yield* HttpClient.get(AJAX_URL, {
    headers: {
      "user-agent": USERAGENT,
      "x-requested-with": "XMLHttpRequest",
    },
  });

  if (response.status < 200 || response.status >= 300) {
    const statusText = Option.match(HttpClientResponse.toWeb(response), {
      onNone: () => "",
      onSome: (web) => web.statusText,
    });
    return yield* new CulturgestEventosError({
      message: `${response.status}: ${statusText} - ${AJAX_URL}`,
    });
  }

  const html = yield* response.text;
  return yield* Effect.promise(() => parse(html));
}).pipe(Effect.withSpan("culturgestEventos.get"));
