import { captureException } from "@sentry/cloudflare";
import PostalMime from "postal-mime";
import { sendEmail } from "@email";
import { escapeHtml } from "../rss/scrapers";
import { InvoiceNotReadError, simulateInvoice } from "./simulator";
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

async function sendSimulationEmail(env: Env, simulation: InvoiceSimulation): Promise<void> {
  const period = formatPeriod(simulation.period);
  await sendEmail(env, {
    attachments: [
      pdfAttachment(`simulacao-eletricidade-${simulation.period.end}.pdf`, simulation.reportPdf),
    ],
    body: `<p>Fatura de ${period}.</p>
<p><a href="${escapeHtml(simulation.simulatorUrl)}">Abrir a simulação no simulador</a></p>
<p>O relatório com a comparação de tarifários vai em anexo.</p>`,
    subject: `Simulação de eletricidade: ${period}`,
    to: NOTIFICATION_EMAIL,
  });
}

// Gmail auto-forwarding sends from `user+caf_=...@gmail.com`.
function normalizeSender(address: string): string {
  const [localPart, domain] = address.toLowerCase().split("@");
  return `${localPart.split("+")[0]}@${domain}`;
}

async function readInvoiceFiles(raw: ReadableStream): Promise<{
  files: Array<InvoiceFile>;
  subject: string;
  text: string;
}> {
  const email = await PostalMime.parse(raw);
  const files = email.attachments
    .map((attachment) => ({
      content:
        typeof attachment.content === "string"
          ? new TextEncoder().encode(attachment.content)
          : new Uint8Array(attachment.content),
      filename: attachment.filename ?? "fatura.pdf",
    }))
    .filter((file) => isPdf(file.content) && file.content.byteLength <= MAX_INVOICE_BYTES);
  return { files, subject: email.subject ?? "", text: email.text ?? "" };
}

function retryInstructions(): string {
  return `<p>Para tentar de novo, reencaminhe este email para ${INVOICE_EMAIL_ADDRESS}.</p>`;
}

// Every outcome ends in an email to NOTIFICATION_EMAIL, so a forwarded invoice
// never disappears silently. Unexpected failures (the simulator site changed,
// Browser Rendering is down, ...) also go to Sentry and carry the invoice PDF,
// so forwarding the failure email retries.
export async function handleInvoiceEmail(
  env: Env,
  message: { from: string; raw: ReadableStream },
  simulate: SimulateInvoice = (pdf) => simulateInvoice(env.BROWSER, pdf),
): Promise<void> {
  const { files, subject, text } = await readInvoiceFiles(message.raw);

  if (!ALLOWED_SENDERS.has(normalizeSender(message.from))) {
    // Shows one-off messages such as Gmail's forwarding confirmation code.
    await sendEmail(env, {
      body: `<p>De: ${escapeHtml(message.from)}</p><pre>${linkifyEscapedText(escapeHtml(text))}</pre>`,
      subject: `Email ignorado em ${INVOICE_EMAIL_ADDRESS}: ${subject}`,
      to: NOTIFICATION_EMAIL,
    });
    return;
  }

  if (files.length === 0) {
    await sendEmail(env, {
      body: `<p>O email «${escapeHtml(subject)}» não tem nenhum PDF até 10 MB.</p>`,
      subject: `Fatura sem PDF: ${subject}`,
      to: NOTIFICATION_EMAIL,
    });
    return;
  }

  const notRead: Array<string> = [];
  for (const file of files) {
    try {
      await sendSimulationEmail(env, await simulate(file.content));
      return;
    } catch (error) {
      if (error instanceof InvoiceNotReadError) {
        notRead.push(`${file.filename}: ${error.message}`);
        continue;
      }
      captureException(error);
      await sendEmail(env, {
        attachments: [pdfAttachment(file.filename, file.content)],
        body: `<p>A simulação da fatura «${escapeHtml(subject)}» falhou:</p>
<pre>${escapeHtml(String(error))}</pre>
${retryInstructions()}`,
        subject: `Simulação de eletricidade falhou: ${subject}`,
        to: NOTIFICATION_EMAIL,
      });
      return;
    }
  }

  await sendEmail(env, {
    body: `<p>O simulador não conseguiu ler nenhum PDF do email «${escapeHtml(subject)}»:</p>
<ul>${notRead.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>`,
    subject: `Fatura não lida: ${subject}`,
    to: NOTIFICATION_EMAIL,
  });
}
