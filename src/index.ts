import { Hono } from "hono";
import type { ExecutionContext as HonoExecutionContext } from "hono";
import {
  consoleLoggingIntegration,
  honoMiddleware,
  linkedErrorsIntegration,
  withMonitor,
  withSentry,
} from "@sentry/cloudflare";
import { privateBasicAuth } from "./privateBasicAuth";
import { runCronJobs } from "./cronJobs";
import { cors } from "hono/cors";
import {
  addCoverflexEndpoints,
  sendAppleCatalogueByEmail,
  sendNewCoverflexDiscountsByEmail,
} from "@coverflex";
import { sendCinecartazEntriesByEmail } from "@rss/scrapers/cinecartaz";
import { sendCinemaxRtpPassatemposEntriesByEmail } from "@rss/scrapers/cinemaxRtpPassatempos";
import { addXEndpoints } from "@x";
import { runXBlocklist } from "./x/blocklist";
import { X_BLOCKLIST_SOURCES } from "./x/blocklistSources";
import { addIcs2GcalEndpoint } from "./ics2gcal";
import { addNosCinemasEndpoints, sendNosCinemasSessionsByEmail } from "./nosCinemas";
import { addBolEndpoints, sendBolEventsByEmail } from "./bol";
import { addLetterboxdEndpoints } from "./letterboxd";
import { handleInvoiceEmail } from "./tiagofelicia";
import {
  addCinecartazQuestionEndpoints,
  sendCinecartazQuestionsByEmail,
} from "./cinecartazQuestion";
import { BRILLIANT_MADE_STORES, checkBrilliantMadeStore } from "./brilliantMade";
import { TESTFLIGHT_BETA_IDS, checkTestflightBeta } from "./testflight";
import { addScrapedRssEndpoints, cacheAgendaLx } from "@rss/scrapers";
import { array, boolean, looseObject, nullish, parse, string } from "valibot";
import type { InferOutput } from "valibot";
import {
  getHarkHealthcheckErrorPayload,
  getHarkHealthcheckFailurePayloads,
  getHttpRelayHealthcheckUrl,
  getRssHealthcheckPaths,
  runRssHealthcheck,
} from "@rss/healthcheck";
import type {
  HarkNotificationPayload,
  RssHealthcheckFetchResult,
  RssHealthcheckResponse,
} from "@rss/healthcheck";

const rssHealthcheckOrigin = "https://run.gmcabrita.com";
const FertagusTrainSchema = looseObject({
  ComboioPassou: boolean(),
  DataHoraPartidaChegada_ToOrderBy: string(),
  NomeEstacaoDestino: string(),
  Observacoes: nullish(string()),
});

const FertagusResponseSchema = looseObject({
  response: array(
    looseObject({
      NodesComboioTabelsPartidasChegadas: array(FertagusTrainSchema),
    }),
  ),
});

type FertagusTrainTiming = InferOutput<typeof FertagusTrainSchema>;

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

function getFertagusTrainTiming(train: FertagusTrainTiming) {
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

async function sendHarkHealthcheckPayload(
  webhookUrl: string,
  payload: HarkNotificationPayload,
): Promise<void> {
  if (webhookUrl.length === 0) {
    throw new Error("Healthcheck Hark webhook URL is empty");
  }

  const response = await fetch(webhookUrl, {
    body: JSON.stringify(payload),
    headers: {
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error(`Hark webhook failed with ${response.status} ${response.statusText}`);
  }
}

function reportHarkHealthcheckPayload(
  webhookUrl: string,
  payload: HarkNotificationPayload,
): Promise<void> {
  return sendHarkHealthcheckPayload(webhookUrl, payload).catch((error: unknown) => {
    console.error("Failed to send Hark healthcheck notification", error);
  });
}

async function fetchRssHealthcheckUrl(
  url: string,
  env: Env,
  executionCtx: HonoExecutionContext,
): Promise<RssHealthcheckFetchResult> {
  const response = await app.fetch(new Request(url), env, executionCtx);
  const body = await response.text();

  return {
    body,
    ok: response.ok,
    statusCode: response.status,
  };
}

async function fetchHttpHealthcheckUrl(url: string): Promise<RssHealthcheckFetchResult> {
  const response = await fetch(url);
  const body = await response.text();

  return {
    body,
    ok: response.ok,
    statusCode: response.status,
  };
}

function fetchHealthcheckUrl(
  url: string,
  externalUrls: ReadonlyArray<string>,
  env: Env,
  executionCtx: HonoExecutionContext,
): Promise<RssHealthcheckFetchResult> {
  return externalUrls.includes(url)
    ? fetchHttpHealthcheckUrl(url)
    : fetchRssHealthcheckUrl(url, env, executionCtx);
}

function reportRssHealthcheck(
  summary: RssHealthcheckResponse,
  env: Env,
  executionCtx: HonoExecutionContext,
): void {
  for (const payload of getHarkHealthcheckFailurePayloads(summary)) {
    executionCtx.waitUntil(reportHarkHealthcheckPayload(env.HEALTHCHECK_HARK_WEBHOOK_URL, payload));
  }
}

async function runRssHealthcheckAndReport(
  origin: string,
  env: Env,
  executionCtx: HonoExecutionContext,
): Promise<RssHealthcheckResponse> {
  try {
    const externalUrls = [getHttpRelayHealthcheckUrl(env.HTTP_RELAY_URL)];
    const summary = await runRssHealthcheck(
      getRssHealthcheckPaths(app.routes),
      origin,
      (url) => fetchHealthcheckUrl(url, externalUrls, env, executionCtx),
      externalUrls,
    );

    reportRssHealthcheck(summary, env, executionCtx);

    return summary;
  } catch (error) {
    executionCtx.waitUntil(
      reportHarkHealthcheckPayload(
        env.HEALTHCHECK_HARK_WEBHOOK_URL,
        getHarkHealthcheckErrorPayload("Internal Server Error"),
      ),
    );
    throw error;
  }
}

const app = new Hono<{ Bindings: Env }>();
// Names request spans after the matched route and reports errors thrown in routes.
const sentryMiddleware = honoMiddleware(app);
app.use(sentryMiddleware);
addCoverflexEndpoints(app);
addXEndpoints(app);
addIcs2GcalEndpoint(app);
addNosCinemasEndpoints(app);
addBolEndpoints(app);
addLetterboxdEndpoints(app);
addCinecartazQuestionEndpoints(app);
addScrapedRssEndpoints(app);

app.get("/rss.sendCinecartazEntriesByEmail", async (ctx) => {
  return ctx.json(await sendCinecartazEntriesByEmail(ctx.env));
});

app.get("/rss.sendCinemaxRtpPassatemposEntriesByEmail", async (ctx) => {
  return ctx.json(await sendCinemaxRtpPassatemposEntriesByEmail(ctx.env));
});

app.get("/ip.getTrainInformation/:trainId/:date", cors({ origin: "*" }), async (ctx) => {
  const trainId = ctx.req.param("trainId");
  const date = ctx.req.param("date");
  const response = await fetch(
    `https://www.infraestruturasdeportugal.pt/negocios-e-servicos/horarios-ncombio/${trainId}/${date}`,
    {
      headers: {
        accept: "application/json, text/plain, */*",
        Referer: "https://www.infraestruturasdeportugal.pt/negocios-e-servicos/horarios",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      },
      method: "GET",
    },
  );
  const json = await response.json();
  return ctx.json(json);
});

app.get("/ip.getStations/:name", cors({ origin: "*" }), async (ctx) => {
  const name = ctx.req.param("name");
  const response = await fetch(
    `https://www.infraestruturasdeportugal.pt/negocios-e-servicos/estacao-nome/${name}`,
    {
      headers: {
        accept: "application/json, text/plain, */*",
        Referer: "https://www.infraestruturasdeportugal.pt/negocios-e-servicos/horarios",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      },
      method: "GET",
    },
  );
  const json = await response.json();
  return ctx.json(json);
});

app.get(
  "/ip.getTimetables/:stationId/:startDate/:endDate/:trainTypes",
  cors({ origin: "*" }),
  async (ctx) => {
    const stationId = ctx.req.param("stationId");
    const startDate = ctx.req.param("startDate");
    const endDate = ctx.req.param("endDate");
    const trainTypes = ctx.req.param("trainTypes");
    const response = await fetch(
      `https://www.infraestruturasdeportugal.pt/negocios-e-servicos/partidas-chegadas/${stationId}/${startDate}/${endDate}/${trainTypes}`,
      {
        headers: {
          accept: "application/json, text/plain, */*",
          Referer: "https://www.infraestruturasdeportugal.pt/negocios-e-servicos/horarios",
          "user-agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
        },
        method: "GET",
      },
    );
    const json = await response.json();
    return ctx.json(json);
  },
);

app.get("/fertagus.nextTrainLeavingCorroios", async (ctx) => {
  const response = await fetch(
    "https://www.infraestruturasdeportugal.pt/negocios-e-servicos/partidas-chegadas/9417137/%2000:00/%2023:59/URB%7CSUBUR",
    {
      body: null,
      headers: {
        accept: "application/json, text/plain, */*",
        Referer: "https://www.infraestruturasdeportugal.pt/negocios-e-servicos/horarios",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      },
      method: "GET",
    },
  );
  const json = parse(FertagusResponseSchema, await response.json());
  const train = json.response[1].NodesComboioTabelsPartidasChegadas.find(
    (train) => !train.ComboioPassou && train.NomeEstacaoDestino === "ROMA-AREEIRO",
  );

  if (!train) {
    ctx.header("Cache-Control", "public, max-age=60");
    return ctx.json({});
  }

  ctx.header("Cache-Control", "public, max-age=60");
  return ctx.json(getFertagusTrainTiming(train));
});

app.get("/sentry.debug.throwError", privateBasicAuth, (ctx) => {
  throw new Error(`😵‍💫 im an error on ${ctx.env.ENVIRONMENT}`);
});

app.get("/healthcheck", privateBasicAuth, async (ctx) => {
  const summary = await runRssHealthcheckAndReport(
    new URL(ctx.req.url).origin,
    ctx.env,
    ctx.executionCtx,
  );

  ctx.status(summary.summary.failed === 0 ? 200 : 503);
  return ctx.json(summary);
});

app.get("/sentry.debug.log", privateBasicAuth, (ctx) => {
  console.debug("Debug log!");
  console.log("Normal log!");
  console.error("Error log!");
  return ctx.text("Logged something!");
});

app.get("/sentry.debug.tracing", privateBasicAuth, async (ctx) => {
  await fetch("https://goncalo.mendescabrita.com");

  return ctx.text("Fetched something!");
});

app.get("/", privateBasicAuth, async (ctx) => {
  return ctx.html(`<html>
    <body>
      ${app.routes
        .filter((route) => route.handler !== sentryMiddleware)
        .map((route) => {
          return `<code>${route.method} <a href="${route.path}" target="_blank">${route.path}</a><br></code>`;
        })
        .filter((value, index, self) => self.indexOf(value) === index)
        .join("\n")}
    </body>
    </html>`);
});

export default withSentry(
  (env: Env) => {
    const { id: versionId } = env.CF_VERSION_METADATA;
    return {
      dsn: env.SENTRY_DSN,
      enabled: env.ENVIRONMENT === "production",
      integrations: [
        consoleLoggingIntegration({ levels: ["log", "warn", "error"] }),
        // Cron jobs nest AggregateErrors; the default limit of 5 truncates later failures.
        linkedErrorsIntegration({ limit: 20 }),
      ],
      release: versionId,
      tracesSampleRate: 1,
    };
  },
  {
    async email(message, env) {
      await handleInvoiceEmail(env, message);
    },
    fetch: app.fetch,
    async scheduled(controller, env, ctx) {
      switch (controller.cron) {
        case "* * * * *":
          await runCronJobs({
            "bol.sendEventsByEmail": sendBolEventsByEmail(env),
            "nosCinemas.sendMovieSessionsByEmail": sendNosCinemasSessionsByEmail(env),
            "rss.sendCinecartazEntriesByEmail": sendCinecartazEntriesByEmail(env),
            "rss.sendCinemaxRtpPassatemposEntriesByEmail":
              sendCinemaxRtpPassatemposEntriesByEmail(env),
          });
          break;
        case "*/5 * * * *":
          await runCronJobs({
            "cinecartaz.sendPassatempoQuestionsByEmail": sendCinecartazQuestionsByEmail(env),
            ...Object.fromEntries(
              BRILLIANT_MADE_STORES.map((store) => [
                `brilliantMade.${store.name}`,
                checkBrilliantMadeStore(env, store),
              ]),
            ),
            ...Object.fromEntries(
              TESTFLIGHT_BETA_IDS.map((id) => [`testflight.${id}`, checkTestflightBeta(env, id)]),
            ),
          });
          break;
        case "*/15 * * * *":
          await sendAppleCatalogueByEmail(env);
          break;
        case "0 1 * * *":
          await cacheAgendaLx(env);
          break;
        case "*/30 * * * *":
          console.log("x.blocklist", await runXBlocklist(env, X_BLOCKLIST_SOURCES));
          break;
        case "0 12 * * *":
          await withMonitor(
            "rss.healthcheck",
            async () => {
              await runRssHealthcheckAndReport(rssHealthcheckOrigin, env, ctx);
            },
            {
              checkinMargin: 10,
              schedule: {
                type: "crontab",
                value: "0 12 * * *",
              },
            },
          );
          break;
        case "0 5 * * *":
          await sendNewCoverflexDiscountsByEmail(env);
          break;
      }
    },
  } satisfies ExportedHandler<Env>,
);
