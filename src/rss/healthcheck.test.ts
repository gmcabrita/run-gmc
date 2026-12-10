import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import {
  getSidetoneHealthcheckFailurePayloads,
  getRssHealthcheckFailureReason,
  getRssHealthcheckPaths,
  runRssHealthcheck,
} from "./healthcheck";

describe("getRssHealthcheckPaths", () => {
  it("returns rss routes except excluded ones", () => {
    expect(
      getRssHealthcheckPaths([
        { method: "GET", path: "/rss.cinecartaz" },
        { method: "GET", path: "/rss.x" },
        { method: "GET", path: "/rss.sendCinecartazEntriesByEmail" },
        { method: "GET", path: "/rss.sendCinemaxRtpPassatemposEntriesByEmail" },
        { method: "GET", path: "/rss.cacheAgendaLx" },
        { method: "GET", path: "/rss.agendaLx" },
        { method: "POST", path: "/rss.only-post" },
        { method: "GET", path: "/not-rss" },
        { method: "GET", path: "/rss.agendaLx" },
      ]),
    ).toEqual(["/rss.agendaLx", "/rss.cinecartaz"]);
  });
});

describe("runRssHealthcheck", () => {
  it("fetches paths, checks items, and summarizes failures", async () => {
    const response = await Effect.runPromise(
      runRssHealthcheck(["/rss.a", "/rss.b", "/rss.c"], "https://run.gmcabrita.com", (url) => {
        if (url === "https://run.gmcabrita.com/rss.a") {
          return Effect.succeed({
            body: "<rss><channel><item></item></channel></rss>",
            ok: true,
            statusCode: 200,
          });
        }

        if (url === "https://run.gmcabrita.com/rss.b") {
          return Effect.succeed({
            body: "<rss><channel></channel></rss>",
            ok: true,
            statusCode: 200,
          });
        }

        return Effect.succeed({ body: "", ok: false, statusCode: 500 });
      }),
    );

    expect(response).toEqual({
      failures: [
        { statusCode: 200, url: "https://run.gmcabrita.com/rss.b" },
        { statusCode: 500, url: "https://run.gmcabrita.com/rss.c" },
      ],
      summary: {
        failed: 2,
        passed: 1,
      },
    });
    expect(JSON.stringify(response.failures)).toBe(
      '[{"url":"https://run.gmcabrita.com/rss.b","statusCode":200},{"url":"https://run.gmcabrita.com/rss.c","statusCode":500}]',
    );
  });

  it("marks thrown fetches as failed", async () => {
    await expect(
      Effect.runPromise(
        runRssHealthcheck(["/rss.a"], "https://run.gmcabrita.com", () =>
          Effect.die(new Error("failed")),
        ),
      ),
    ).resolves.toEqual({
      failures: [{ statusCode: 500, url: "https://run.gmcabrita.com/rss.a" }],
      summary: {
        failed: 1,
        passed: 0,
      },
    });
  });

  it("checks extra urls by status only", async () => {
    const response = await Effect.runPromise(
      runRssHealthcheck(
        ["/rss.a"],
        "https://run.gmcabrita.com",
        (url) =>
          Effect.succeed(
            url === "https://run.gmcabrita.com/rss.a"
              ? { body: "<rss><channel><item></item></channel></rss>", ok: true, statusCode: 200 }
              : { body: "", ok: true, statusCode: 200 },
          ),
        ["https://relay.example.com/healthz"],
      ),
    );

    expect(response).toEqual({
      failures: [],
      summary: {
        failed: 0,
        passed: 2,
      },
    });
  });
});

describe("getRssHealthcheckFailureReason", () => {
  it("returns undefined when healthcheck passed", () => {
    expect(
      getRssHealthcheckFailureReason({
        failures: [],
        summary: { failed: 0, passed: 1 },
      }),
    ).toBeUndefined();
  });
});

describe("getSidetoneHealthcheckFailurePayloads", () => {
  it("returns one notification per failure that opens the failing url", () => {
    expect(
      getSidetoneHealthcheckFailurePayloads({
        failures: [
          { statusCode: 500, url: "https://run.gmcabrita.com/rss.informacaoLisboa" },
          { statusCode: 502, url: "https://run.gmcabrita.com/rss.reutersMediaTelecom" },
        ],
        summary: { failed: 2, passed: 2 },
      }),
    ).toEqual([
      {
        body: "500 /rss.informacaoLisboa",
        project: "run-gmc",
        title: "run.gmc healthcheck failed",
        url: "https://run.gmcabrita.com/rss.informacaoLisboa",
      },
      {
        body: "502 /rss.reutersMediaTelecom",
        project: "run-gmc",
        title: "run.gmc healthcheck failed",
        url: "https://run.gmcabrita.com/rss.reutersMediaTelecom",
      },
    ]);
  });

  it("returns no notifications when every check passed", () => {
    expect(
      getSidetoneHealthcheckFailurePayloads({ failures: [], summary: { failed: 0, passed: 3 } }),
    ).toEqual([]);
  });
});
