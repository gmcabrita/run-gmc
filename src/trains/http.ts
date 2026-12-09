import { Effect } from "effect";
import { HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "../api";
import { getInfraestruturasJson, getNextTrainLeavingCorroios } from "./index";

// The Infraestruturas de Portugal routes are read from browser pages on other origins.
const corsJson = (path: string) =>
  getInfraestruturasJson(path).pipe(
    Effect.map((json) =>
      HttpServerResponse.jsonUnsafe(json, { headers: { "access-control-allow-origin": "*" } }),
    ),
    Effect.orDie,
  );

export const TrainsHandlers = HttpApiBuilder.group(Api, "trains", (handlers) =>
  Effect.succeed(
    handlers
      .handle("getTrainInformation", ({ params }) =>
        corsJson(`horarios-ncombio/${params.trainId}/${params.date}`),
      )
      .handle("getStations", ({ params }) => corsJson(`estacao-nome/${params.name}`))
      .handle("getTimetables", ({ params }) =>
        corsJson(
          `partidas-chegadas/${params.stationId}/${params.startDate}/${params.endDate}/${params.trainTypes}`,
        ),
      )
      .handle("nextTrainLeavingCorroios", () =>
        getNextTrainLeavingCorroios().pipe(
          Effect.map((timing) =>
            HttpServerResponse.jsonUnsafe(timing, {
              headers: { "cache-control": "public, max-age=60" },
            }),
          ),
          Effect.orDie,
        ),
      ),
  ),
);
