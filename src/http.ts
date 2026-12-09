import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { Api } from "./api";
import { BolHandlers } from "./bol/http";
import { CinecartazQuestionHandlers } from "./cinecartazQuestion/http";
import { CoverflexHandlers } from "./coverflex/http";
import { Ics2GcalHandlers } from "./ics2gcal/http";
import { LetterboxdHandlers } from "./letterboxd/http";
import { NosCinemasHandlers } from "./nosCinemas/http";
import { RssHandlers } from "./rss/http";
import { SystemHandlers } from "./system/http";
import { TrainsHandlers } from "./trains/http";
import { XHandlers } from "./x/http";

export const ApiLayer = HttpApiBuilder.layer(Api).pipe(
  Layer.provide([
    BolHandlers,
    CinecartazQuestionHandlers,
    CoverflexHandlers,
    Ics2GcalHandlers,
    LetterboxdHandlers,
    NosCinemasHandlers,
    RssHandlers,
    SystemHandlers,
    TrainsHandlers,
    XHandlers,
  ]),
);
