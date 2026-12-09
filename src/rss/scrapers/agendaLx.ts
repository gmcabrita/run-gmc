import { Feed } from "feed";
import { Clock, Effect, Option, Schema, SchemaGetter } from "effect";
import { getJson } from "@platform/http";
import { GenericCacheKv } from "@platform/Kv";
import { lenientOptional, stripInvalidXmlChars } from "@rss/common";

export const AGENDA_LX_KV_KEY = "agenda-lx-eventos";

const NamedValueSchema = Schema.Struct({
  name: Schema.String,
});
const OptionalTextSchema = lenientOptional(Schema.NullOr(Schema.String));
const TextListSchema = Schema.Union([Schema.Array(Schema.String), Schema.String]).pipe(
  Schema.decodeTo(Schema.Array(Schema.String), {
    decode: SchemaGetter.transform((value) =>
      typeof value === "string" ? (value.length > 0 ? [value] : []) : value,
    ),
    encode: SchemaGetter.transform((value) => value),
  }),
);
const IdSchema = Schema.Union([Schema.String, Schema.Finite]).pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transform(String),
    encode: SchemaGetter.transform((value) => value),
  }),
);
const AgendaLxEventSchema = Schema.Struct({
  categories_name_list: lenientOptional(
    Schema.NullOr(Schema.Record(Schema.String, NamedValueSchema)),
  ),
  description: lenientOptional(Schema.NullOr(Schema.Array(Schema.String))),
  featured_media_large: OptionalTextSchema,
  id: IdSchema,
  LastDate: OptionalTextSchema,
  link: Schema.String,
  StartDate: OptionalTextSchema,
  string_dates: OptionalTextSchema,
  string_times: OptionalTextSchema,
  subtitle: lenientOptional(Schema.NullOr(TextListSchema)),
  tags_name_list: lenientOptional(Schema.NullOr(Schema.Record(Schema.String, NamedValueSchema))),
  title: lenientOptional(Schema.NullOr(Schema.Struct({ rendered: OptionalTextSchema }))),
  venue: lenientOptional(
    Schema.NullOr(Schema.Record(Schema.String, Schema.Struct({ name: OptionalTextSchema }))),
  ),
});
const AgendaLxEventsPayloadSchema = Schema.Array(Schema.Unknown);
const decodeAgendaLxEvent = Schema.decodeUnknownOption(AgendaLxEventSchema);

type AgendaLxEvent = typeof AgendaLxEventSchema.Type;
type NamedValues = { readonly [key: string]: typeof NamedValueSchema.Type } | null | undefined;

const AGENDA_LX_CATEGORIES = [
  "cinema",
  "teatro",
  "musica",
  "artes",
  "feiras",
  "literatura",
  "visitas-guiadas",
  "ciencias",
  "stand-up-comedy",
  "danca",
];

function parseAgendaLxEvents(payload: ReadonlyArray<unknown>): Array<AgendaLxEvent> {
  return payload.flatMap((event) => Option.toArray(decodeAgendaLxEvent(event)));
}

const fetchAgendaLxEvents = Effect.fn("agendaLx.fetchEvents")(function* (category: string) {
  const payload = yield* getJson(AgendaLxEventsPayloadSchema)(
    `https://www.agendalx.pt/wp-json/agendalx/v1/events?per_page=5000&categories=${category}&_fields=id,link,title,subtitle,description,venue,categories_name_list,tags_name_list,StartDate,LastDate,string_dates,string_times,featured_media_large`,
  );
  return parseAgendaLxEvents(payload);
});

function readVenue(event: AgendaLxEvent): string {
  if (!event.venue) {
    return "";
  }

  const venue = Object.values(event.venue)[0];
  return venue && venue.name ? venue.name : "";
}

function joinNames(values: NamedValues): string {
  return values
    ? Object.values(values)
        .map((value) => value.name)
        .join(", ")
    : "";
}

function buildEventContent(event: AgendaLxEvent, title: string): string {
  const description =
    event.description && event.description.length > 0 ? event.description.join("\n\n") : "";
  const venue = readVenue(event);
  const categories = joinNames(event.categories_name_list);
  const tags = joinNames(event.tags_name_list);
  const image = event.featured_media_large || "";
  const dates = event.string_dates || "";
  const times = event.string_times || "";
  let content = `
            <p><strong>Datas:</strong> ${dates}</p>
            <p><strong>Horários:</strong> ${times}</p>
          `;

  if (venue) {
    content += `<p><strong>Local:</strong> ${venue}</p>`;
  }
  if (categories) {
    content += `<p><strong>Categorias:</strong> ${categories}</p>`;
  }
  if (tags) {
    content += `<p><strong>Tags:</strong> ${tags}</p>`;
  }
  if (image) {
    content += `<p><img src="${image}" alt="${title}" /></p>`;
  }
  if (description) {
    content += `<div>${description}</div>`;
  }

  return content;
}

function addEventsToFeed(
  feed: Feed,
  responses: ReadonlyArray<ReadonlyArray<AgendaLxEvent>>,
  now: Date,
): void {
  const seenIds = new Set<string>();

  for (const responseEvents of responses) {
    for (const event of responseEvents) {
      if (seenIds.has(event.id)) {
        continue;
      }

      seenIds.add(event.id);
      const title = event.title?.rendered || "Untitled Event";
      const subtitle = event.subtitle ? event.subtitle.join(" - ") : "";
      feed.addItem({
        content: buildEventContent(event, title),
        date: new Date(event.StartDate || now),
        id: `agendalx-event-${event.id}`,
        link: event.link,
        title: subtitle ? `${title} - ${subtitle}` : title,
      });
    }
  }
}

export const cacheAgendaLx = Effect.gen(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  const feed = new Feed({
    copyright: "",
    description: "Cultural events in Lisbon from AgendaLX",
    id: `https://www.agendalx.pt`,
    language: "pt",
    link: `https://www.agendalx.pt`,
    title: `AgendaLX Events`,
    updated: now,
  });
  const responses = yield* Effect.forEach(AGENDA_LX_CATEGORIES, fetchAgendaLxEvents, {
    concurrency: "unbounded",
  });
  addEventsToFeed(feed, responses, now);

  const rss2 = stripInvalidXmlChars(feed.rss2());
  const kv = yield* GenericCacheKv;
  yield* kv.put(AGENDA_LX_KV_KEY, rss2);

  return rss2;
}).pipe(Effect.withSpan("agendaLx.cache"));
