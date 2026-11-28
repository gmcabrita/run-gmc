import { Buffer } from "node:buffer";
import { launch } from "@cloudflare/playwright";
import type { Page } from "@cloudflare/playwright";

// Globals of the simulator page, called inside page.evaluate().
declare function construirParametrosPartilha(): URLSearchParams;
declare function exportarPDFAnalise(): void;
declare const LAST_RESULTS: Array<{ tipo: string }> | undefined;

const SIMULATOR_URL = "https://www.tiagofelicia.pt/eletricidade-tiagofelicia";
const STEP_TIMEOUT_MS = 30_000;

// The simulator's own invoice reader rejected the PDF; `message` is its
// user-facing explanation (unsupported supplier, scanned PDF, credit note, ...).
export class InvoiceNotReadError extends Error {
  override name = "InvoiceNotReadError";
}

// ISO dates (YYYY-MM-DD), both inclusive.
export type InvoicePeriod = { end: string; start: string };

export type InvoiceSimulation = {
  period: InvoicePeriod;
  reportPdf: Uint8Array;
  simulatorUrl: string;
};

export type SimulateInvoice = (pdf: Uint8Array) => Promise<InvoiceSimulation>;

// The page parses the invoice in the browser, so the only server-visible
// result is the UI state. Drive it like a visitor would.
async function readInvoiceIntoSimulator(page: Page, pdf: Uint8Array): Promise<void> {
  await page.goto(SIMULATOR_URL, { waitUntil: "load" });
  await page.locator("#tabela tbody tr").first().waitFor({ state: "attached" });

  await page.locator('button[onclick="abrirLeitorFaturas()"]').first().click();
  await page.locator('.lf-painel input[type="file"]').setInputFiles({
    buffer: Buffer.from(pdf),
    mimeType: "application/pdf",
    name: "fatura.pdf",
  });

  const applyButton = page.locator(".lf-painel button", { hasText: "Aplicar ao simulador" });
  const errorStatus = page.locator(".lf-estado.lf-erro");
  await applyButton.or(errorStatus).waitFor();
  if (await errorStatus.isVisible()) {
    throw new InvoiceNotReadError((await errorStatus.textContent()) ?? "Invoice not read");
  }

  await applyButton.click();
  // Applying fills the inputs across chained timeouts and then recalculates.
  // The user's own tariff ("Utilizador") only appears in the results once the
  // invoice prices are in.
  await page.waitForFunction(() => LAST_RESULTS?.some((result) => result.tipo === "Utilizador"));
}

function parseShareDate(value: string | null): string {
  const match = value?.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) {
    throw new Error(`Simulator share link has an invalid date: ${value}`);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

// "Relatório PDF" writes the report into a popup and calls print() on it.
async function renderReportPdf(page: Page): Promise<Uint8Array> {
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.evaluate(() => exportarPDFAnalise()),
  ]);
  await popup.waitForLoadState();
  return popup.pdf({ format: "A4", printBackground: true });
}

export async function simulateInvoice(
  browserBinding: Env["BROWSER"],
  pdf: Uint8Array,
): Promise<InvoiceSimulation> {
  const browser = await launch(browserBinding);
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(STEP_TIMEOUT_MS);
    await readInvoiceIntoSimulator(page, pdf);
    // Same parameters the page's "Partilhar Simulação" button puts in its link.
    const shareParams = new URLSearchParams(
      await page.evaluate(() => construirParametrosPartilha().toString()),
    );
    const reportPdf = await renderReportPdf(page);
    return {
      period: {
        end: parseShareDate(shareParams.get("b")),
        start: parseShareDate(shareParams.get("a")),
      },
      reportPdf,
      simulatorUrl: `${SIMULATOR_URL}?z=2&${shareParams.toString()}`,
    };
  } finally {
    await browser.close();
  }
}
