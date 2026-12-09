import { Effect, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { USERAGENT } from "@rss/common";
import { strictJson } from "@platform/http";

const IP_BASE_URL = "https://www.infraestruturasdeportugal.pt/negocios-e-servicos";
const IP_HEADERS = {
  accept: "application/json, text/plain, */*",
  Referer: "https://www.infraestruturasdeportugal.pt/negocios-e-servicos/horarios",
  "user-agent": USERAGENT,
};

const FertagusTrainSchema = Schema.Struct({
  ComboioPassou: Schema.Boolean,
  DataHoraPartidaChegada_ToOrderBy: Schema.String,
  NomeEstacaoDestino: Schema.String,
  Observacoes: Schema.optional(Schema.NullOr(Schema.String)),
});

const FertagusResponseSchema = Schema.Struct({
  response: Schema.Array(
    Schema.Struct({ NodesComboioTabelsPartidasChegadas: Schema.Array(FertagusTrainSchema) }),
  ),
});

type FertagusTrainTiming = typeof FertagusTrainSchema.Type;

function parseFertagusDateTime(value: string): Date {
  const [datePart, timePart] = value.split(" ");
  const [day, month, year] = datePart.split("-");
  const [hours, minutes, seconds] = timePart.split(":");
  return new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
    Number(seconds),
  );
}

function parseFertagusDelay(delayText: null | string | undefined) {
  return {
    hours: Number.parseInt(delayText?.match(/(\d+) hora?/)?.[1] ?? "0"),
    minutes: Number.parseInt(delayText?.match(/(\d+) minutos?/)?.[1] ?? "0"),
  };
}

function addFertagusDelay(dateTime: Date, hours: number, minutes: number): Date {
  const delayedDateTime = new Date(dateTime);
  if (minutes) {
    delayedDateTime.setMinutes(delayedDateTime.getMinutes() + minutes);
  }
  if (hours) {
    delayedDateTime.setHours(delayedDateTime.getHours() + hours);
  }
  return delayedDateTime;
}

export function getFertagusTrainTiming(train: FertagusTrainTiming) {
  const dateTime = parseFertagusDateTime(train.DataHoraPartidaChegada_ToOrderBy);
  const originalDateTime = dateTime.toISOString();
  const originalTime = originalDateTime.match(/T(\d+:\d+)/)?.[1];
  const delayText = train.Observacoes;
  const { hours: delayInHours, minutes: delayInMinutes } = parseFertagusDelay(delayText);
  const expectedDateTime = addFertagusDelay(dateTime, delayInHours, delayInMinutes).toISOString();
  const expectedTime = originalDateTime.match(/T(\d+:\d+)/)?.[1];
  const expectedTimeWithDelay = `${expectedTime}${delayInMinutes ? ` (${delayInMinutes})` : ""}`;

  return {
    delayText,
    expectedDateTime,
    expectedTime,
    expectedTimeWithDelay,
    originalDateTime,
    originalTime,
  };
}

// Returns the upstream JSON unchanged, whatever its status.
export const getInfraestruturasJson = Effect.fn("trains.getInfraestruturasJson")(function* (
  path: string,
) {
  const response = yield* HttpClient.get(`${IP_BASE_URL}/${path}`, { headers: IP_HEADERS });
  return yield* strictJson(response);
});

export const getNextTrainLeavingCorroios = Effect.fn("trains.getNextTrainLeavingCorroios")(
  function* () {
    const response = yield* HttpClient.get(
      `${IP_BASE_URL}/partidas-chegadas/9417137/%2000:00/%2023:59/URB%7CSUBUR`,
      { headers: IP_HEADERS },
    );
    const json = yield* HttpClientResponse.schemaBodyJson(FertagusResponseSchema)(response);
    const train = json.response[1].NodesComboioTabelsPartidasChegadas.find(
      (candidate) => !candidate.ComboioPassou && candidate.NomeEstacaoDestino === "ROMA-AREEIRO",
    );
    return train === undefined ? {} : getFertagusTrainTiming(train);
  },
);
