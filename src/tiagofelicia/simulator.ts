import { Buffer } from "node:buffer";
import { launch } from "@cloudflare/playwright";
import type { Page } from "@cloudflare/playwright";
import { Effect, Schema } from "effect";
import { WorkerEnv } from "@platform/WorkerEnv";

// Globals of the simulator page, called inside page.evaluate().
declare function construirParametrosPartilha(): URLSearchParams;
declare function exportarPDFAnalise(): void;
declare const LAST_RESULTS: Array<{ tipo: string }> | undefined;

const SIMULATOR_URL = "https://www.tiagofelicia.pt/eletricidade-tiagofelicia";
const STEP_TIMEOUT_MS = 30_000;

// The simulator's own invoice reader rejected the PDF; `message` is its
// user-facing explanation (unsupported supplier, scanned PDF, credit note, ...).
export class InvoiceNotReadError extends Schema.TaggedError<
  InvoiceNotReadError,
  { readonly brand: unique symbol }
>()("InvoiceNotReadError", { message: Schema.String }) {}

// Anything else that stopped the simulation: the simulator site changed,
// Browser Rendering is down, a step timed out, ...
export class InvoiceSimulatorError extends Schema.TaggedError<
  InvoiceSimulatorError,
  { readonly brand: unique symbol }
>()("InvoiceSimulatorError", { cause: Schema.Defect() }) {}

// ISO dates (YYYY-MM-DD), both inclusive.
export type InvoicePeriod = { end: string; start: string };

export type InvoiceSimulation = {
  period: InvoicePeriod;
  reportPdf: Uint8Array;
  simulatorUrl: string;
};

export type SimulateInvoice = (
  pdf: Uint8Array,
) => Effect.Effect<InvoiceSimulation, InvoiceNotReadError | InvoiceSimulatorError, WorkerEnv>;

const step = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ catch: (cause) => new InvoiceSimulatorError({ cause }), try: run });

// The page parses the invoice in the browser, so the only server-visible
// result is the UI state. Drive it like a visitor would.
const readInvoiceIntoSimulator = Effect.fn("tiagofelicia.readInvoiceIntoSimulator")(function* (
  page: Page,
  pdf: Uint8Array,
) {
  yield* step(() => page.goto(SIMULATOR_URL, { waitUntil: "load" }));
  yield* step(() => page.locator("#tabela tbody tr").first().waitFor({ state: "attached" }));

  yield* step(() => page.locator('button[onclick="abrirLeitorFaturas()"]').first().click());
  yield* step(() =>
    page.locator('.lf-painel input[type="file"]').setInputFiles({
      buffer: Buffer.from(pdf),
      mimeType: "application/pdf",
      name: "fatura.pdf",
    }),
  );

  const applyButton = page.locator(".lf-painel button", { hasText: "Aplicar ao simulador" });
  const errorStatus = page.locator(".lf-estado.lf-erro");
  yield* step(() => applyButton.or(errorStatus).waitFor());
  if (yield* step(() => errorStatus.isVisible())) {
    const message = yield* step(() => errorStatus.textContent());
    return yield* new InvoiceNotReadError({ message: message ?? "Invoice not read" });
  }

  yield* step(() => applyButton.click());
  // Applying fills the inputs across chained timeouts and then recalculates.
  // The user's own tariff ("Utilizador") only appears in the results once the
  // invoice prices are in.
  yield* step(() =>
    page.waitForFunction(() => LAST_RESULTS?.some((result) => result.tipo === "Utilizador")),
  );
});

const parseShareDate = (value: string | null) => {
  const match = value?.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) {
    return Effect.fail(
      new InvoiceSimulatorError({
        cause: new Error(`Simulator share link has an invalid date: ${value}`),
      }),
    );
  }
  return Effect.succeed(`${match[1]}-${match[2]}-${match[3]}`);
};

// "Relatório PDF" writes the report into a popup and calls print() on it.
const renderReportPdf = Effect.fn("tiagofelicia.renderReportPdf")(function* (page: Page) {
  const [popup] = yield* step(() =>
    Promise.all([page.waitForEvent("popup"), page.evaluate(() => exportarPDFAnalise())]),
  );
  yield* step(() => popup.waitForLoadState());
  return yield* step(() => popup.pdf({ format: "A4", printBackground: true }));
});

export const simulateInvoice: SimulateInvoice = Effect.fn("tiagofelicia.simulateInvoice")(
  function* (pdf: Uint8Array) {
    const env = yield* WorkerEnv;
    const browser = yield* Effect.acquireRelease(
      step(() => launch(env.BROWSER)),
      (browser) => Effect.promise(() => browser.close()),
    );
    const page = yield* step(() => browser.newPage());
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    yield* readInvoiceIntoSimulator(page, pdf);
    // Same parameters the page's "Partilhar Simulação" button puts in its link.
    const shareParams = new URLSearchParams(
      yield* step(() => page.evaluate(() => construirParametrosPartilha().toString())),
    );
    const reportPdf = yield* renderReportPdf(page);
    return {
      period: {
        end: yield* parseShareDate(shareParams.get("b")),
        start: yield* parseShareDate(shareParams.get("a")),
      },
      reportPdf,
      simulatorUrl: `${SIMULATOR_URL}?z=2&${shareParams.toString()}`,
    };
  },
  Effect.scoped,
);
