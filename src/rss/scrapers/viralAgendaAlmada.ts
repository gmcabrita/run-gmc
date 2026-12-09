import { Effect, Option, Schema } from "effect";
import { Headers, HttpClient, HttpClientResponse } from "effect/http";
import { USERAGENT, decodeHtmlEntities, isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://www.viralagenda.com/pt/setubal/almada";
const PAGE_SIZE = 30;
const MAX_PAGES = 30;

// A missing or malformed optional field decodes to undefined instead of
// rejecting the whole event.
const OptionalTextSchema = Schema.optional(
  Schema.NullishOr(Schema.String).pipe(Schema.catchDecoding(() => Effect.succeedSome(undefined))),
);
const CalendarDataSchema = Schema.Struct({
  endDate: OptionalTextSchema,
  endTime: OptionalTextSchema,
  location: OptionalTextSchema,
  name: Schema.String,
  startDate: OptionalTextSchema,
  startTime: OptionalTextSchema,
});
const ViralAgendaAjaxPayloadSchema = Schema.Struct({
  html: Schema.String,
  pageTotal: Schema.Finite,
});

const decodeCalendarData = Schema.decodeUnknownOption(Schema.fromJsonString(CalendarDataSchema));
const decodeAjaxPayload = Schema.decodeUnknownOption(ViralAgendaAjaxPayloadSchema);

type CalendarData = typeof CalendarDataSchema.Type;

export class ViralAgendaAlmadaError extends Schema.TaggedError<
  ViralAgendaAlmadaError,
  { readonly brand: unique symbol }
>()("ViralAgendaAlmadaError", { message: Schema.String }) {}

type ParsedPage = {
  entries: Array<RSSEntry>;
  eventCount: number;
  hasOngoingMarker: boolean;
  hasPastMarker: boolean;
};

function readHtmlAttribute(html: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}=(['"])([\\s\\S]*?)\\1`, "i").exec(html);
  const value = match?.[2];

  return value ? decodeHtmlEntities(value).trim() : undefined;
}

function parseCalendarData(value: string): CalendarData | undefined {
  const result = decodeCalendarData(value);
  if (Option.isNone(result) || result.value.name.trim().length === 0) {
    return undefined;
  }

  return { ...result.value, name: result.value.name.trim() };
}

function parseDatetime(value: string | undefined): Date | undefined {
  if (!value) {
    return undefined;
  }

  const datetime = new Date(value);
  return Number.isNaN(datetime.getTime()) ? undefined : datetime;
}

function isNonEmptyText(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && value.length > 0;
}

function buildText(data: CalendarData): string | undefined {
  const date =
    data.startDate && data.endDate && data.endDate !== data.startDate
      ? `${data.startDate} – ${data.endDate}`
      : data.startDate;
  const time =
    data.startTime && data.endTime && data.endTime !== data.startTime
      ? `${data.startTime}–${data.endTime}`
      : data.startTime;
  const parts = [date, time, data.location].filter(isNonEmptyText);

  return parts.length > 0 ? parts.join(" | ") : undefined;
}

function parsePage(html: string): ParsedPage {
  const entries: Array<RSSEntry> = [];
  const cardRegex = /<li\b[^>]*\bid=(['"])c\d+\1[^>]*>[\s\S]*?<\/li>/gi;
  let eventCount = 0;
  let cardMatch: RegExpExecArray | null;

  while ((cardMatch = cardRegex.exec(html)) !== null) {
    eventCount += 1;
    const card = cardMatch[0];
    const openingTag = /^<li\b[^>]*>/i.exec(card)?.[0];
    const encodedCalendarData = readHtmlAttribute(card, "data-atcb");
    if (!openingTag || !encodedCalendarData) {
      continue;
    }

    const relativeLink = readHtmlAttribute(openingTag, "data-url");
    const calendarData = parseCalendarData(encodedCalendarData);
    if (!relativeLink || !calendarData) {
      continue;
    }

    let link: string;
    try {
      link = new URL(relativeLink, BASE_URL).href;
    } catch {
      continue;
    }

    entries.push({
      datetime: parseDatetime(readHtmlAttribute(openingTag, "data-date-start")),
      id: link,
      imageURL: readHtmlAttribute(card, "data-img"),
      link,
      text: buildText(calendarData),
      title: calendarData.name,
    });
  }

  return {
    entries: entries.filter(isValidRSSEntry),
    eventCount,
    hasOngoingMarker: html.includes("viral-event-ongoing"),
    hasPastMarker: html.includes("viral-event-past"),
  };
}

function buildFeed(entries: Array<RSSEntry>): RSSData {
  return {
    description: "Eventos em Almada publicados na Viral Agenda",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Agenda Cultural de Almada | Viral Agenda",
  };
}

export function parse(html: string): RSSData {
  return buildFeed(parsePage(html).entries);
}

function getAjaxUrl(offset: number, past: boolean, ongoing: boolean): string {
  // Viral Agenda's edge rejects a literal `page` query key for non-browser clients.
  // Encoding one character preserves the parameter after URL decoding.
  return `${BASE_URL}?ajax=1&pa%67e=${offset}&past=${past ? 1 : 0}&ongoing=${ongoing ? 1 : 0}&perpage=${PAGE_SIZE}`;
}

const fetchHtml = Effect.fn("viralAgendaAlmada.fetchHtml")(function* (url: string, ajax: boolean) {
  const baseHeaders = Headers.fromInput({ "user-agent": USERAGENT });
  const headers = ajax
    ? Headers.set(baseHeaders, "X-Requested-With", "XMLHttpRequest")
    : baseHeaders;

  const response = yield* HttpClient.get(url, { headers });
  if (response.status < 200 || response.status >= 300) {
    const statusText = Option.match(HttpClientResponse.toWeb(response), {
      onNone: () => "",
      onSome: (webResponse) => webResponse.statusText,
    });
    return yield* new ViralAgendaAlmadaError({
      message: `${response.status}: ${statusText} - ${url}`,
    });
  }

  return response;
});

export const get = Effect.gen(function* () {
  const firstResponse = yield* fetchHtml(`${BASE_URL}?perpage=${PAGE_SIZE}`, false);
  const firstPage = parsePage(yield* firstResponse.text);
  const entriesById = new Map(firstPage.entries.map((entry) => [entry.id, entry]));
  let hasOngoingMarker = firstPage.hasOngoingMarker;
  let hasPastMarker = firstPage.hasPastMarker;

  if (firstPage.eventCount < PAGE_SIZE) {
    return buildFeed([...entriesById.values()]);
  }

  for (let pageIndex = 1; pageIndex < MAX_PAGES; pageIndex += 1) {
    const offset = pageIndex * PAGE_SIZE;
    const response = yield* fetchHtml(getAjaxUrl(offset, hasPastMarker, hasOngoingMarker), true);
    const payloadResult = decodeAjaxPayload(yield* response.json);
    if (Option.isNone(payloadResult)) {
      return yield* new ViralAgendaAlmadaError({
        message: "Invalid Viral Agenda pagination response",
      });
    }

    const payload = payloadResult.value;
    const page = parsePage(payload.html);
    const previousEntryCount = entriesById.size;
    hasOngoingMarker ||= page.hasOngoingMarker;
    hasPastMarker ||= page.hasPastMarker;

    for (const entry of page.entries) {
      entriesById.set(entry.id, entry);
    }

    if (payload.pageTotal < PAGE_SIZE || entriesById.size === previousEntryCount) {
      break;
    }
  }

  return buildFeed([...entriesById.values()]);
}).pipe(Effect.withSpan("viralAgendaAlmada.get"));
