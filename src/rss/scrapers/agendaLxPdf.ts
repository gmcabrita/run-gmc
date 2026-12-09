import { Clock, Effect } from "effect";
import { getText } from "@platform/http";
import { USERAGENT, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.agendalx.pt";
const PDF_URL_PATTERN = /https:\/\/[^\s"'<>]+\.pdf/g;

export function parse(html: string, now: Date): RSSData {
  const entries: Array<RSSEntry> = [];

  for (const match of html.matchAll(PDF_URL_PATTERN)) {
    const url = match[0];

    entries.push({
      datetime: now,
      id: url,
      link: url,
      text: url,
      title: url,
    });
  }

  return {
    description: "AgendaLX",
    entries: entries.filter(isValidRSSEntry),
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "AgendaLX",
  };
}

export const get = Effect.gen(function* () {
  const html = yield* getText(BASE_URL, {
    headers: {
      "user-agent": USERAGENT,
    },
  });
  return parse(html, new Date(yield* Clock.currentTimeMillis));
});
