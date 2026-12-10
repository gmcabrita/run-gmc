import { Clock, Effect, Schema } from "effect";
import { HttpClientResponse } from "effect/http";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://informacao.lisboa.pt";
const API_URL =
  "https://informacao.lisboa.pt/agenda?extensao=sfeventmgt&ambito=filter_sem_paginacao&pid=25&lang=0&cat_pai=19&offset=0";

const DateValueSchema = Schema.Struct({ date: Schema.String, timezone: Schema.String });
const InformacaoLisboaAgendaPayloadSchema = Schema.Array(
  Schema.Struct({
    categories: Schema.Array(Schema.Struct({ title: Schema.String })),
    enddate: Schema.optional(Schema.NullOr(DateValueSchema)),
    slug: Schema.String,
    startdate: Schema.optional(Schema.NullOr(DateValueSchema)),
    title: Schema.String,
    uid: Schema.Finite,
  }),
);

type InformacaoLisboaAgendaPayload = typeof InformacaoLisboaAgendaPayloadSchema.Type;

// The API serializes PHP DateTime values: a local wall time plus its zone.
// Top-level events use numeric offsets ("+00:00" in winter, "+01:00" in
// summer). Named zones such as "Europe/Lisbon" only appear in nested items
// this scraper ignores, so they are read as UTC.
function parseEventDate({ date, timezone }: typeof DateValueSchema.Type): Date {
  const offset = /^[+-]\d{2}:\d{2}$/.test(timezone) ? timezone : "Z";
  return new Date(`${date.replace(" ", "T").slice(0, 23)}${offset}`);
}

export function parse(json: InformacaoLisboaAgendaPayload, now: Date = new Date()): RSSData {
  const entries: Array<RSSEntry> = json
    .map((item) => {
      const link = `${BASE_URL}/agenda/o-que-fazer/${item.slug}/`;
      const text = `<strong>Categorias:</strong> ${item.categories.map((c) => c.title).join(", ")}<br>${item.title}<br>De ${item.startdate?.date} a ${item.enddate?.date}`;

      return {
        datetime: item.startdate ? parseEventDate(item.startdate) : now,
        id: String(item.uid),
        link,
        text,
        title: item.title,
      };
    })
    .filter(isValidRSSEntry);

  return {
    description: "Informação Lisboa Agenda",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Informação Lisboa Agenda",
  };
}

export const get = Effect.gen(function* () {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(API_URL, { headers: { accept: "application/json" } });
  const json = yield* HttpClientResponse.schemaBodyJson(InformacaoLisboaAgendaPayloadSchema)(
    response,
  );
  const now = yield* Clock.currentTimeMillis;
  return parse(json, new Date(now));
});
