import { Clock, Effect, Schema } from "effect";
import { HttpClientResponse } from "effect/http";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://informacao.lisboa.pt";
const API_URL =
  "https://informacao.lisboa.pt/agenda?extensao=sfeventmgt&ambito=filter_sem_paginacao&pid=25&lang=0&cat_pai=19&offset=0";

const DateValueSchema = Schema.Struct({ date: Schema.String });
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

export function parse(json: InformacaoLisboaAgendaPayload, now: Date = new Date()): RSSData {
  const entries: Array<RSSEntry> = json
    .map((item) => {
      const link = `${BASE_URL}/agenda/o-que-fazer/${item.slug}/`;
      const text = `<strong>Categorias:</strong> ${item.categories.map((c) => c.title).join(", ")}<br>${item.title}<br>De ${item.startdate?.date} a ${item.enddate?.date}`;

      return {
        datetime: new Date(item.startdate?.date ?? now),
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
