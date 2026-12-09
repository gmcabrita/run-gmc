import {
  consoleLoggingIntegration,
  linkedErrorsIntegration,
  withMonitor,
  withSentry,
} from "@sentry/cloudflare";
import { Effect } from "effect";
import { sendAppleCatalogueByEmail, sendNewCoverflexDiscountsByEmail } from "@coverflex";
import { cacheAgendaLx } from "@rss/scrapers";
import { sendCinecartazEntriesByEmail } from "@rss/scrapers/cinecartaz";
import { sendCinemaxRtpPassatemposEntriesByEmail } from "@rss/scrapers/cinemaxRtpPassatempos";
import { sendBolEventsByEmail } from "./bol";
import { BRILLIANT_MADE_STORES, checkBrilliantMadeStore } from "./brilliantMade";
import { sendCinecartazQuestionsByEmail } from "./cinecartazQuestion";
import { runCronJobs } from "./cronJobs";
import { sendNosCinemasSessionsByEmail } from "./nosCinemas";
import type { AppServices } from "./runtime";
import type { SelfFetch } from "@platform/SelfFetch";
import { RSS_HEALTHCHECK_ORIGIN, runRssHealthcheckAndReport } from "./system/healthcheck";
import { TESTFLIGHT_BETA_IDS, checkTestflightBeta } from "./testflight";
import { handleInvoiceEmail } from "./tiagofelicia";
import { getWorker } from "./worker";
import { runXBlocklist } from "./x/blocklist";
import { X_BLOCKLIST_SOURCES } from "./x/blocklistSources";

const RSS_HEALTHCHECK_CRON = "0 12 * * *";

// Keep in sync with the `triggers.scheduled` entries in cloudflare.config.ts.
const scheduledJobs = new Map<string, Effect.Effect<unknown, Error, AppServices | SelfFetch>>([
  [
    "* * * * *",
    runCronJobs({
      "bol.sendEventsByEmail": sendBolEventsByEmail,
      "nosCinemas.sendMovieSessionsByEmail": sendNosCinemasSessionsByEmail,
      "rss.sendCinecartazEntriesByEmail": sendCinecartazEntriesByEmail,
      "rss.sendCinemaxRtpPassatemposEntriesByEmail": sendCinemaxRtpPassatemposEntriesByEmail,
    }),
  ],
  [
    "*/5 * * * *",
    runCronJobs({
      "cinecartaz.sendPassatempoQuestionsByEmail": sendCinecartazQuestionsByEmail,
      ...Object.fromEntries(
        BRILLIANT_MADE_STORES.map((store) => [
          `brilliantMade.${store.name}`,
          checkBrilliantMadeStore(store),
        ]),
      ),
      ...Object.fromEntries(
        TESTFLIGHT_BETA_IDS.map((id) => [`testflight.${id}`, checkTestflightBeta(id)]),
      ),
    }),
  ],
  ["*/15 * * * *", sendAppleCatalogueByEmail],
  ["0 1 * * *", cacheAgendaLx],
  [
    "*/30 * * * *",
    runXBlocklist(X_BLOCKLIST_SOURCES).pipe(
      Effect.tap((result) => Effect.log("x.blocklist", result)),
    ),
  ],
  ["0 5 * * *", sendNewCoverflexDiscountsByEmail],
]);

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
      await getWorker(env).runtime.runPromise(handleInvoiceEmail(message));
    },
    fetch(request, env) {
      return getWorker(env).fetch(request);
    },
    async scheduled(controller, env) {
      const { runtime } = getWorker(env);
      if (controller.cron === RSS_HEALTHCHECK_CRON) {
        await withMonitor(
          "rss.healthcheck",
          () => runtime.runPromise(runRssHealthcheckAndReport(RSS_HEALTHCHECK_ORIGIN)),
          { checkinMargin: 10, schedule: { type: "crontab", value: RSS_HEALTHCHECK_CRON } },
        );
        return;
      }
      const job = scheduledJobs.get(controller.cron);
      if (job !== undefined) {
        await runtime.runPromise(job.pipe(Effect.withSpan(`cron ${controller.cron}`)));
      }
    },
  } satisfies ExportedHandler<Env>,
);
