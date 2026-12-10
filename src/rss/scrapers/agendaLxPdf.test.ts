import { describe, it, expect } from "vitest";
import { parse } from "./agendaLxPdf";
import html from "./__fixtures__/agendalx.html";

describe("agendaLxPdf scraper", () => {
  it("extracts every https PDF link with the scrape time", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const result = parse(html, now);

    expect(result.id).toBe("https://www.agendalx.pt");
    expect(result.link).toBe("https://www.agendalx.pt");
    expect(result.title).toBe("AgendaLX");
    expect(result.language).toBe("pt");
    expect(result.entries).toHaveLength(80);
    expect(result.entries[0]).toEqual({
      datetime: now,
      id: "https://www.agendalx.pt/content/uploads/2025/11/ACL_dez25.pdf",
      link: "https://www.agendalx.pt/content/uploads/2025/11/ACL_dez25.pdf",
      text: "https://www.agendalx.pt/content/uploads/2025/11/ACL_dez25.pdf",
      title: "https://www.agendalx.pt/content/uploads/2025/11/ACL_dez25.pdf",
    });
    expect(result.entries.at(-1)).toEqual({
      datetime: now,
      id: "https://www.agendalx.pt/content/uploads/2018/09/Setembro-2018.pdf",
      link: "https://www.agendalx.pt/content/uploads/2018/09/Setembro-2018.pdf",
      text: "https://www.agendalx.pt/content/uploads/2018/09/Setembro-2018.pdf",
      title: "https://www.agendalx.pt/content/uploads/2018/09/Setembro-2018.pdf",
    });
  });
});
