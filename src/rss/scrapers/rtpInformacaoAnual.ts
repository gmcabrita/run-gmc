import type { RSSData } from "@rss/types";
import {
  fetchRtpFinancialDocumentPage,
  parseRtpFinancialDocumentPage,
} from "./rtpFinancialDocuments";
import type { RtpFinancialDocumentPageConfig } from "./rtpFinancialDocuments";

const CONFIG: RtpFinancialDocumentPageConfig = {
  description: "Relatórios e contas publicados pela RTP.",
  pageUrl: "https://media.rtp.pt/empresa/inf-financeira/informacao-anual/",
  title: "RTP – Relatório e Contas",
};

export async function parse(html: string): Promise<RSSData> {
  return parseRtpFinancialDocumentPage(html, CONFIG);
}

export const get = fetchRtpFinancialDocumentPage(CONFIG);
