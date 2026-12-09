import { Clock, Effect, Schema } from "effect";
import { HttpClient } from "effect/http";
import { consume, isValidRSSEntry, WHATSAPP_USER_AGENT } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.thedrum.com/latest";
const SITE_ORIGIN = "https://www.thedrum.com";
const RELEASE_MONTHS = new Map<string, number>([
  ["jan", 0],
  ["feb", 1],
  ["mar", 2],
  ["apr", 3],
  ["may", 4],
  ["jun", 5],
  ["jul", 6],
  ["aug", 7],
  ["sep", 8],
  ["oct", 9],
  ["nov", 10],
  ["dec", 11],
]);

interface TheDrumDraftEntry extends RSSEntry {
  releaseText: string;
}

function normalizeWhitespace(text: string): string {
  return text.replaceAll(/\s+/g, " ").trim();
}

function toDurationMillis(count: number, unit: string): number | undefined {
  switch (unit) {
    case "minute":
    case "minutes":
      return count * 60 * 1000;
    case "hour":
    case "hours":
      return count * 60 * 60 * 1000;
    case "day":
    case "days":
      return count * 24 * 60 * 60 * 1000;
    case "week":
    case "weeks":
      return count * 7 * 24 * 60 * 60 * 1000;
    default:
      return undefined;
  }
}

function parseRelativeDate(value: string, now: Date): Date | undefined {
  const match = value.match(/^(\d+)\s+(minute|minutes|hour|hours|day|days|week|weeks)\s+ago$/);
  if (!match) {
    return undefined;
  }

  const count = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(count) || !unit) {
    return undefined;
  }

  const durationMillis = toDurationMillis(count, unit);
  return durationMillis === undefined ? undefined : new Date(now.getTime() - durationMillis);
}

function parseAbsoluteDate(value: string): Date | undefined {
  const match = value.match(/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/);
  if (!match) {
    return undefined;
  }

  const day = Number(match[1]);
  const monthIndex = RELEASE_MONTHS.get(match[2]);
  const year = Number(match[3]);
  if (!Number.isFinite(day) || monthIndex === undefined || !Number.isFinite(year)) {
    return undefined;
  }

  const parsed = new Date(Date.UTC(year, monthIndex, day));
  const isSameDate =
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === monthIndex &&
    parsed.getUTCDate() === day;
  return isSameDate ? parsed : undefined;
}

export function parseReleaseDate(releaseText: string, now: Date = new Date()): Date | undefined {
  const normalized = normalizeWhitespace(releaseText).toLowerCase();
  if (normalized === "" || normalized === "new") {
    return undefined;
  }

  return parseRelativeDate(normalized, now) ?? parseAbsoluteDate(normalized);
}

export async function parse(html: string, now: Date): Promise<RSSData> {
  const entries: Array<TheDrumDraftEntry> = [];
  let currentEntry: TheDrumDraftEntry | null = null;

  const rewriter = new HTMLRewriter()
    .on("section.hub__articles--latest .hub__articles-data", {
      element() {
        currentEntry = {
          id: "",
          link: "",
          releaseText: "",
          text: "",
          title: "",
        };
        entries.push(currentEntry);
      },
    })
    .on("section.hub__articles--latest .hub__articles-data a.hub-article__info-title", {
      element(el) {
        if (!currentEntry) {
          return;
        }

        const href = el.getAttribute("href");
        if (!href) {
          return;
        }

        const link = new URL(href, SITE_ORIGIN).toString();
        currentEntry.id = link;
        currentEntry.link = link;
      },
      text(text) {
        if (!currentEntry) {
          return;
        }

        currentEntry.title += text.text;
      },
    })
    .on("section.hub__articles--latest .hub__articles-data .hub-article__info-time--release", {
      text(text) {
        if (!currentEntry) {
          return;
        }

        currentEntry.releaseText += text.text;
      },
    })
    .on("section.hub__articles--latest .hub__articles-data a.hub-article__img img", {
      element(el) {
        if (!currentEntry) {
          return;
        }

        const src = el.getAttribute("src");
        if (!src) {
          return;
        }

        currentEntry.imageURL = new URL(src, SITE_ORIGIN).toString();
      },
    });

  const body = rewriter.transform(new Response(html)).body;
  if (!body) {
    throw new Error("Missing response body");
  }
  await consume(body);

  return {
    description:
      "Get the latest marketing news here at The Drum. Browse the latest industry and brand news as it happens, including in-depth journalism and analysis.",
    entries: entries
      .values()
      .map((entry) => {
        const title = normalizeWhitespace(entry.title);
        return {
          datetime: parseReleaseDate(entry.releaseText, now),
          id: entry.id,
          imageURL: entry.imageURL,
          link: entry.link,
          text: title,
          title,
        };
      })
      .filter(isValidRSSEntry)
      .toArray(),
    id: BASE_URL,
    language: "en",
    link: BASE_URL,
    title: "Latest Marketing News | The Drum",
  };
}

// The Drum sits behind AWS WAF. Browser User-Agents get a JavaScript challenge
// page (HTTP 202) with no articles. The WhatsApp link preview client gets the
// full page, because the site allows link preview bots.
const REQUEST_HEADERS = {
  accept: "text/html",
  "user-agent": WHATSAPP_USER_AGENT,
};

export class TheDrumLatestError extends Schema.TaggedError<
  TheDrumLatestError,
  { readonly brand: unique symbol }
>()("TheDrumLatestError", { message: Schema.String }) {}

export const get = Effect.gen(function* () {
  const response = yield* HttpClient.get(BASE_URL, { headers: REQUEST_HEADERS });
  // A 202 response is the WAF challenge page. Fail loudly so the feed does not
  // silently go empty.
  if (response.status !== 200) {
    return yield* new TheDrumLatestError({
      message: `The Drum request failed with status ${response.status}`,
    });
  }

  const html = yield* response.text;
  const now = new Date(yield* Clock.currentTimeMillis);
  return yield* Effect.promise(() => parse(html, now));
}).pipe(Effect.withSpan("theDrumLatest.get"));
