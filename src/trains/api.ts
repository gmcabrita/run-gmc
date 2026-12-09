import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

export class TrainsApi extends HttpApiGroup.make("trains").add(
  HttpApiEndpoint.get("getTrainInformation", "/ip.getTrainInformation/:trainId/:date", {
    params: { date: Schema.String, trainId: Schema.String },
    success: Schema.Unknown,
  }),
  HttpApiEndpoint.get("getStations", "/ip.getStations/:name", {
    params: { name: Schema.String },
    success: Schema.Unknown,
  }),
  HttpApiEndpoint.get(
    "getTimetables",
    "/ip.getTimetables/:stationId/:startDate/:endDate/:trainTypes",
    {
      params: {
        endDate: Schema.String,
        startDate: Schema.String,
        stationId: Schema.String,
        trainTypes: Schema.String,
      },
      success: Schema.Unknown,
    },
  ),
  HttpApiEndpoint.get("nextTrainLeavingCorroios", "/fertagus.nextTrainLeavingCorroios", {
    success: Schema.Unknown,
  }),
) {}
