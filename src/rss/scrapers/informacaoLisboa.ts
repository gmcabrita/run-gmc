import { Effect, Schema } from "effect";
import { HttpClientResponse } from "effect/http";
import { RelayHttpClient } from "@platform/RelayHttpClient";
import { isValidRSSEntry } from "@rss/common";
import type { RSSData, RSSEntry } from "@rss/types";

const BASE_URL = "https://informacao.lisboa.pt";
const API_URL =
  "https://informacao.lisboa.pt/noticias?extensao=news&ambito=news_filter&pid=6&lang=0&offset=0";

class InformacaoLisboaError extends Schema.TaggedError<
  InformacaoLisboaError,
  { readonly brand: unique symbol }
>()("InformacaoLisboaError", { message: Schema.String }) {}

const InformacaoLisboaPayloadSchema = Schema.Struct({
  registos: Schema.Array(
    Schema.Struct({
      categorias: Schema.optional(
        Schema.NullOr(Schema.Array(Schema.Struct({ nome: Schema.String }))),
      ),
      data: Schema.String,
      hora: Schema.String,
      noticia: Schema.String,
      titulo: Schema.String,
      uid: Schema.Finite,
      url: Schema.String,
    }),
  ),
});

type InformacaoLisboaPayload = typeof InformacaoLisboaPayloadSchema.Type;

function parseDateTimeInformacaoLisboa(dateStr: string): Date {
  const months = new Map([
    ["jan", 0],
    ["fev", 1],
    ["mar", 2],
    ["abr", 3],
    ["mai", 4],
    ["jun", 5],
    ["jul", 6],
    ["ago", 7],
    ["set", 8],
    ["out", 9],
    ["nov", 10],
    ["dez", 11],
  ]);

  const match = dateStr.match(/(\d{1,2})\s+(\w{3})\s+(\d{4}),?\s*(\d{1,2})h(\d{2})/i);

  if (!match) {
    throw new InformacaoLisboaError({ message: `Invalid date format: ${dateStr}` });
  }

  const [, day, month, year, hour, minute] = match;
  const monthIndex = months.get(month.toLowerCase());

  if (monthIndex === undefined) {
    throw new InformacaoLisboaError({ message: `Invalid month abbreviation: ${dateStr}` });
  }

  return new Date(Number(year), monthIndex, Number(day), Number(hour), Number(minute));
}

export function parse(json: InformacaoLisboaPayload): RSSData {
  const entries: Array<RSSEntry> = json.registos
    .map((item) => {
      const link = `${BASE_URL}/noticias/detalhe/${item.url}`;
      const text = `<strong>Categorias:</strong> ${(item.categorias ?? []).map((c) => c.nome).join(", ")}<br>${item.noticia}`;

      return {
        datetime: parseDateTimeInformacaoLisboa(`${item.data}, ${item.hora}`),
        id: String(item.uid),
        link,
        text,
        title: item.titulo,
      };
    })
    .filter(isValidRSSEntry);

  return {
    description: "Informação Lisboa",
    entries,
    id: BASE_URL,
    language: "pt",
    link: BASE_URL,
    title: "Informação Lisboa",
  };
}

export const get = Effect.gen(function* () {
  const relay = yield* RelayHttpClient;
  const response = yield* relay.get(API_URL, { headers: { accept: "application/json" } });
  const json = yield* HttpClientResponse.schemaBodyJson(InformacaoLisboaPayloadSchema)(response);
  return yield* Effect.try({
    catch: (cause) =>
      cause instanceof InformacaoLisboaError
        ? cause
        : new InformacaoLisboaError({ message: String(cause) }),
    try: () => parse(json),
  });
});
