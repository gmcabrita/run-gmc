import { HttpApi } from "effect/http-api";
import { BolApi } from "./bol/api";
import { CinecartazQuestionApi } from "./cinecartazQuestion/api";
import { CoverflexApi } from "./coverflex/api";
import { Ics2GcalApi } from "./ics2gcal/api";
import { LetterboxdApi } from "./letterboxd/api";
import { NosCinemasApi } from "./nosCinemas/api";
import { RssApi } from "./rss/api";
import { SystemApi } from "./system/api";
import { TrainsApi } from "./trains/api";
import { XApi } from "./x/api";

export class Api extends HttpApi.make("run-gmc")
  .add(SystemApi)
  .add(RssApi)
  .add(XApi)
  .add(CoverflexApi)
  .add(Ics2GcalApi)
  .add(NosCinemasApi)
  .add(BolApi)
  .add(LetterboxdApi)
  .add(CinecartazQuestionApi)
  .add(TrainsApi) {}
