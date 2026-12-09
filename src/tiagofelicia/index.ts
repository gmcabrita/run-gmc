import { captureException } from "@sentry/cloudflare";
import { Cause, Effect, Exit, Schema } from "effect";
import PostalMime from "postal-mime";
import { Mailer } from "@email";
import { escapeHtml } from "@rss/render";
import { InvoiceNotReadError, InvoiceSimulatorError, simulateInvoice } from "./simulator";
import type { InvoicePeriod, InvoiceSimulation, SimulateInvoice } from "./simulator";

export const INVOICE_EMAIL_ADDRESS = "eletricidade@run.gmcabrita.com";
const NOTIFICATION_EMAIL = "goncalo.mendes.cabrita@gmail.com";
const ALLOWED_SENDERS: ReadonlySet<string> = new Set([
  "goncalo.mendes.cabrita@gmail.com",
  "goncalo@mendescabrita.com",
]);
const MAX_INVOICE_BYTES = 10 * 1024 * 1024;

type InvoiceFile = { content: Uint8Array; filename: string };

function isPdf(bytes: Uint8Array): boolean {
  return new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";
}

function formatDate(isoDate: string): string {
  return isoDate.split("-").reverse().join("/");
}

function formatPeriod(period: InvoicePeriod): string {
  return `${formatDate(period.start)} a ${formatDate(period.end)}`;
}

// Makes the link in one-off messages such as Gmail's forwarding confirmation
// clickable. Runs on escaped text, so `&` in URLs is already `&amp;`.
function linkifyEscapedText(escapedText: string): string {
  return escapedText.replaceAll(/https?:\/\/[^\s<>"]+/g, (url) => `<a href="${url}">${url}</a>`);
}

function pdfAttachment(filename: string, content: Uint8Array): EmailAttachment {
  return { content, disposition: "attachment", filename, type: "application/pdf" };
}

const sendSimulationEmail = Effect.fn("tiagofelicia.sendSimulationEmail")(function* (
  simulation: InvoiceSimulation,
) {
  const mailer = yield* Mailer;
  const period = formatPeriod(simulation.period);
  yield* mailer.send({
    attachments: [
      pdfAttachment(`simulacao-eletricidade-${simulation.period.end}.pdf`, simulation.reportPdf),
    ],
    body: `<p>Fatura de ${period}.</p>
<p><a href="${escapeHtml(simulation.simulatorUrl)}">Abrir a simulação no simulador</a></p>
<p>O relatório com a comparação de tarifários vai em anexo.</p>`,
    subject: `Simulação de eletricidade: ${period}`,
    to: NOTIFICATION_EMAIL,
  });
});

// Gmail auto-forwarding sends from `user+caf_=...@gmail.com`.
function normalizeSender(address: string): string {
  const [localPart, domain] = address.toLowerCase().split("@");
  return `${localPart.split("+")[0]}@${domain}`;
}

export class InvoiceEmailError extends Schema.TaggedError<
  InvoiceEmailError,
  { readonly brand: unique symbol }
>()("InvoiceEmailError", { cause: Schema.Defect() }) {}

const readInvoiceFiles = Effect.fn("tiagofelicia.readInvoiceFiles")(function* (
  raw: ReadableStream,
) {
  const email = yield* Effect.tryPromise({
    catch: (cause) => new InvoiceEmailError({ cause }),
    try: () => PostalMime.parse(raw),
  });
  const files = email.attachments
    .map((attachment): InvoiceFile => ({
      content:
        typeof attachment.content === "string"
          ? new TextEncoder().encode(attachment.content)
          : new Uint8Array(attachment.content),
      filename: attachment.filename ?? "fatura.pdf",
    }))
    .filter((file) => isPdf(file.content) && file.content.byteLength <= MAX_INVOICE_BYTES);
  return { files, subject: email.subject ?? "", text: email.text ?? "" };
});

function retryInstructions(): string {
  return `<p>Para tentar de novo, reencaminhe este email para ${INVOICE_EMAIL_ADDRESS}.</p>`;
}

// The simulator's own error is the useful part of the failure email.
function describeSimulationFailure(error: unknown): string {
  return String(error instanceof InvoiceSimulatorError ? error.cause : error);
}

// Every outcome ends in an email to NOTIFICATION_EMAIL, so a forwarded invoice
// never disappears silently. Unexpected failures (the simulator site changed,
// Browser Rendering is down, ...) also go to Sentry and carry the invoice PDF,
// so forwarding the failure email retries.
export const handleInvoiceEmail = Effect.fn("tiagofelicia.handleInvoiceEmail")(function* (
  message: Pick<ForwardableEmailMessage, "from" | "raw">,
  simulate: SimulateInvoice = simulateInvoice,
) {
  const mailer = yield* Mailer;
  const { files, subject, text } = yield* readInvoiceFiles(message.raw);

  if (!ALLOWED_SENDERS.has(normalizeSender(message.from))) {
    // Shows one-off messages such as Gmail's forwarding confirmation code.
    yield* mailer.send({
      body: `<p>De: ${escapeHtml(message.from)}</p><pre>${linkifyEscapedText(escapeHtml(text))}</pre>`,
      subject: `Email ignorado em ${INVOICE_EMAIL_ADDRESS}: ${subject}`,
      to: NOTIFICATION_EMAIL,
    });
    return;
  }

  if (files.length === 0) {
    yield* mailer.send({
      body: `<p>O email «${escapeHtml(subject)}» não tem nenhum PDF até 10 MB.</p>`,
      subject: `Fatura sem PDF: ${subject}`,
      to: NOTIFICATION_EMAIL,
    });
    return;
  }

  const notRead: Array<string> = [];
  for (const file of files) {
    // Sending the report is inside the boundary too: if it fails, the
    // failure email below still carries the invoice.
    const exit = yield* Effect.exit(Effect.flatMap(simulate(file.content), sendSimulationEmail));
    if (Exit.isSuccess(exit)) {
      return;
    }
    const error = Cause.squash(exit.cause);
    if (error instanceof InvoiceNotReadError) {
      notRead.push(`${file.filename}: ${error.message}`);
      continue;
    }
    yield* Effect.sync(() => captureException(error));
    yield* mailer.send({
      attachments: [pdfAttachment(file.filename, file.content)],
      body: `<p>A simulação da fatura «${escapeHtml(subject)}» falhou:</p>
<pre>${escapeHtml(describeSimulationFailure(error))}</pre>
${retryInstructions()}`,
      subject: `Simulação de eletricidade falhou: ${subject}`,
      to: NOTIFICATION_EMAIL,
    });
    return;
  }

  yield* mailer.send({
    body: `<p>O simulador não conseguiu ler nenhum PDF do email «${escapeHtml(subject)}»:</p>
<ul>${notRead.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>`,
    subject: `Fatura não lida: ${subject}`,
    to: NOTIFICATION_EMAIL,
  });
});
