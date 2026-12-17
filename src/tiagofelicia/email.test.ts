import { env } from "cloudflare:workers";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runTest } from "../testing";
import { handleInvoiceEmail } from "./index";
import { InvoiceNotReadError, InvoiceSimulatorError } from "./simulator";
import type { InvoiceSimulation, SimulateInvoice } from "./simulator";

const GMAIL_FORWARD_SENDER = "goncalo.mendes.cabrita+caf_=eletricidade=run.gmcabrita.com@gmail.com";
const INVOICE_PDF = new TextEncoder().encode("%PDF-1.7\ninvoice\n%%EOF\n");
const OTHER_PDF = new TextEncoder().encode("%PDF-1.7\nterms\n%%EOF\n");
const REPORT_PDF = new TextEncoder().encode("%PDF-1.7\nreport\n%%EOF\n");
const SIMULATION: InvoiceSimulation = {
  period: { end: "2026-11-20", start: "2026-10-21" },
  reportPdf: REPORT_PDF,
  simulatorUrl: "https://www.tiagofelicia.pt/eletricidade-tiagofelicia?z=2&p=4.6&s=221",
};

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function rawEmail(
  attachments: Array<{ content: Uint8Array; filename: string }>,
  text = "A sua fatura de novembro.",
): ReadableStream {
  const parts = [
    `--b\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`,
    ...attachments.map(
      ({ content, filename }) =>
        `--b\r\nContent-Type: application/pdf; name="${filename}"\r\nContent-Disposition: attachment; filename="${filename}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${toBase64(content)}\r\n`,
    ),
  ];
  const mime = `From: fornecedor@example.com\r\nTo: eletricidade@run.gmcabrita.com\r\nSubject: Fatura novembro\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="b"\r\n\r\n${parts.join("")}--b--\r\n`;
  return new Response(mime).body!;
}

function spyOnEmails() {
  return vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "1" });
}

function sentEmails(sendSpy: ReturnType<typeof spyOnEmails>) {
  return sendSpy.mock.calls.map(([message]) => message);
}

function attachmentBytes(attachment: EmailAttachment): Uint8Array {
  const { content } = attachment;
  return typeof content === "string"
    ? new TextEncoder().encode(content)
    : ArrayBuffer.isView(content)
      ? new Uint8Array(content.buffer, content.byteOffset, content.byteLength)
      : new Uint8Array(content);
}

describe("handleInvoiceEmail", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("emails the simulator link and report for a forwarded invoice", async () => {
    const sendSpy = spyOnEmails();
    const simulate = vi.fn<SimulateInvoice>(() => Effect.succeed(SIMULATION));

    await runTest(
      handleInvoiceEmail(
        {
          from: GMAIL_FORWARD_SENDER,
          raw: rawEmail([{ content: INVOICE_PDF, filename: "FT1.pdf" }]),
        },
        simulate,
      ),
    );

    expect(simulate.mock.calls.map(([pdf]) => pdf)).toEqual([INVOICE_PDF]);
    const [email] = sentEmails(sendSpy);
    expect(email.subject).toBe("Simulação de eletricidade: 21/10/2026 a 20/11/2026");
    expect(email.to).toBe("goncalo.mendes.cabrita@gmail.com");
    expect(email.html).toContain(
      'href="https://www.tiagofelicia.pt/eletricidade-tiagofelicia?z=2&amp;p=4.6&amp;s=221"',
    );
    expect(email.attachments?.map(attachmentBytes)).toEqual([REPORT_PDF]);
  });

  it("uses the first PDF the simulator can read", async () => {
    const sendSpy = spyOnEmails();
    const simulate = vi.fn<SimulateInvoice>((pdf) =>
      new TextDecoder().decode(pdf).includes("terms")
        ? Effect.fail(new InvoiceNotReadError({ message: "Isto não é uma fatura." }))
        : Effect.succeed(SIMULATION),
    );

    await runTest(
      handleInvoiceEmail(
        {
          from: GMAIL_FORWARD_SENDER,
          raw: rawEmail([
            { content: OTHER_PDF, filename: "condicoes.pdf" },
            { content: INVOICE_PDF, filename: "FT1.pdf" },
          ]),
        },
        simulate,
      ),
    );

    expect(simulate).toHaveBeenCalledTimes(2);
    expect(sentEmails(sendSpy).map((email) => email.subject)).toEqual([
      "Simulação de eletricidade: 21/10/2026 a 20/11/2026",
    ]);
  });

  it("reports why no PDF could be read", async () => {
    const sendSpy = spyOnEmails();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const simulate = vi.fn<SimulateInvoice>(() =>
      Effect.fail(new InvoiceNotReadError({ message: "Este PDF não tem texto para ler." })),
    );

    await runTest(
      handleInvoiceEmail(
        {
          from: GMAIL_FORWARD_SENDER,
          raw: rawEmail([{ content: INVOICE_PDF, filename: "FT1.pdf" }]),
        },
        simulate,
      ),
    );

    const [email] = sentEmails(sendSpy);
    expect(email.subject).toBe("Fatura não lida: Fatura novembro");
    expect(email.html).toContain("FT1.pdf: Este PDF não tem texto para ler.");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("attaches the invoice to the failure email so forwarding it retries", async () => {
    const sendSpy = spyOnEmails();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const simulate = vi.fn<SimulateInvoice>(() =>
      Effect.fail(
        new InvoiceSimulatorError({
          cause: new Error("locator.waitFor: Timeout 30000ms exceeded."),
        }),
      ),
    );

    await runTest(
      handleInvoiceEmail(
        {
          from: GMAIL_FORWARD_SENDER,
          raw: rawEmail([{ content: INVOICE_PDF, filename: "FT1.pdf" }]),
        },
        simulate,
      ),
    );

    const [failure] = sentEmails(sendSpy);
    expect(failure.subject).toBe("Simulação de eletricidade falhou: Fatura novembro");
    expect(failure.html).toContain("Timeout 30000ms exceeded");
    expect(failure.html).toContain("reencaminhe este email para eletricidade@run.gmcabrita.com");
    expect(failure.attachments?.map((attachment) => attachment.filename)).toEqual(["FT1.pdf"]);
    expect(failure.attachments?.map(attachmentBytes)).toEqual([INVOICE_PDF]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({ name: "InvoiceSimulatorError" }),
    );

    sendSpy.mockClear();
    simulate.mockReturnValue(Effect.succeed(SIMULATION));
    await runTest(
      handleInvoiceEmail(
        {
          from: "goncalo.mendes.cabrita@gmail.com",
          raw: rawEmail(
            (failure.attachments ?? []).map((attachment) => ({
              content: attachmentBytes(attachment),
              filename: attachment.filename,
            })),
          ),
        },
        simulate,
      ),
    );

    expect(sentEmails(sendSpy).map((email) => email.subject)).toEqual([
      "Simulação de eletricidade: 21/10/2026 a 20/11/2026",
    ]);
  });

  it("sends the failure email when the report email cannot be sent", async () => {
    const sendSpy = spyOnEmails().mockRejectedValueOnce(new Error("attachment too large"));
    const simulate = vi.fn<SimulateInvoice>(() => Effect.succeed(SIMULATION));

    await runTest(
      handleInvoiceEmail(
        {
          from: GMAIL_FORWARD_SENDER,
          raw: rawEmail([{ content: INVOICE_PDF, filename: "FT1.pdf" }]),
        },
        simulate,
      ),
    );

    const [report, failure] = sentEmails(sendSpy);
    expect(report.subject).toBe("Simulação de eletricidade: 21/10/2026 a 20/11/2026");
    expect(failure.subject).toBe("Simulação de eletricidade falhou: Fatura novembro");
    expect(failure.attachments?.map(attachmentBytes)).toEqual([INVOICE_PDF]);
  });

  it("sends the failure email when the simulation dies unexpectedly", async () => {
    const sendSpy = spyOnEmails();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const simulate = vi.fn<SimulateInvoice>(() => Effect.die(new Error("browser crashed")));

    await runTest(
      handleInvoiceEmail(
        {
          from: GMAIL_FORWARD_SENDER,
          raw: rawEmail([{ content: INVOICE_PDF, filename: "FT1.pdf" }]),
        },
        simulate,
      ),
    );

    const [failure] = sentEmails(sendSpy);
    expect(failure.subject).toBe("Simulação de eletricidade falhou: Fatura novembro");
    expect(failure.html).toContain("browser crashed");
    expect(failure.attachments?.map(attachmentBytes)).toEqual([INVOICE_PDF]);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "browser crashed" }),
    );
  });

  it("does not simulate emails from unknown senders and shows them to me", async () => {
    const sendSpy = spyOnEmails();
    const simulate = vi.fn<SimulateInvoice>(() => Effect.succeed(SIMULATION));

    await runTest(
      handleInvoiceEmail(
        {
          from: "forwarding-noreply@google.com",
          raw: rawEmail([{ content: INVOICE_PDF, filename: "FT1.pdf" }]),
        },
        simulate,
      ),
    );

    expect(simulate).not.toHaveBeenCalled();
    const [email] = sentEmails(sendSpy);
    expect(email.subject).toBe("Email ignorado em eletricidade@run.gmcabrita.com: Fatura novembro");
    expect(email.html).toContain("A sua fatura de novembro.");
  });

  it("shows Gmail's forwarding confirmation with a clickable link", async () => {
    const sendSpy = spyOnEmails();
    const confirmationUrl = "https://mail-settings.google.com/mail/vf-%5BANGjdJ%5D-abc?a=1&b=2";

    await runTest(
      handleInvoiceEmail(
        {
          from: "forwarding-noreply@google.com",
          raw: rawEmail(
            [],
            `Confirmation code: 123456789\r\n\r\nTo allow forwarding, click:\r\n${confirmationUrl}`,
          ),
        },
        vi.fn<SimulateInvoice>(),
      ),
    );

    const [email] = sentEmails(sendSpy);
    expect(email.html).toContain("Confirmation code: 123456789");
    expect(email.html).toContain(
      '<a href="https://mail-settings.google.com/mail/vf-%5BANGjdJ%5D-abc?a=1&amp;b=2">',
    );
  });

  it("reports an email without a PDF", async () => {
    const sendSpy = spyOnEmails();
    const simulate = vi.fn<SimulateInvoice>(() => Effect.succeed(SIMULATION));

    await runTest(handleInvoiceEmail({ from: GMAIL_FORWARD_SENDER, raw: rawEmail([]) }, simulate));

    expect(simulate).not.toHaveBeenCalled();
    expect(sentEmails(sendSpy).map((email) => email.subject)).toEqual([
      "Fatura sem PDF: Fatura novembro",
    ]);
  });
});
