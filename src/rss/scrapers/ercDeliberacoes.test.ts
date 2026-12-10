import { describe, it, expect } from "vitest";
import { buildRequestUrl, parse } from "./ercDeliberacoes";
import html from "./__fixtures__/erc-deliberacoes.html";

describe("ercDeliberacoes scraper", () => {
  it("requests deliberacoes from three months ago", () => {
    expect(buildRequestUrl(new Date("2026-10-27T12:00:00Z"))).toBe(
      "https://www.erc.pt/pt/deliberacoes/deliberacoes-erc/?s=1&palavrasChave=&date_from=27%2F07%2F2026",
    );
  });

  it("clamps the date to the last day of a shorter target month", () => {
    expect(buildRequestUrl(new Date("2026-05-31T12:00:00Z"))).toContain("date_from=28%2F02%2F2026");
  });

  it("parses deliberacoes from HTML without the Tópicos tags", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.erc.pt/pt/deliberacoes/deliberacoes-erc/");
    expect(result.link).toBe("https://www.erc.pt/pt/deliberacoes/deliberacoes-erc/");
    expect(result.title).toBe("Deliberações ERC");
    expect(result.description).toBe("Deliberações ERC");
    expect(result.language).toBe("pt");
    expect(result.entries).toHaveLength(15);
    expect(result.entries.slice(0, 2)).toEqual([
      {
        datetime: new Date("2026-07-30T00:00:00.000Z"),
        id: "https://www.erc.pt/document.php?id=YWYwZGZhZjktMzAyOS00ZjE2LThhYTctYWU2ZjA4MmNiNzQ4",
        link: "https://www.erc.pt/document.php?id=YWYwZGZhZjktMzAyOS00ZjE2LThhYTctYWU2ZjA4MmNiNzQ4",
        text: "Queixa de Luís Montenegro contra o jornal Correio da Manhã e os serviços de programas CMTV e News Now",
        title: "ERC/2026/225 (CONTJOR)",
      },
      {
        datetime: new Date("2026-07-30T00:00:00.000Z"),
        id: "https://www.erc.pt/document.php?id=MGE2MWZlOTUtYzYzNy00MWNjLWI3YTctNDlhMTM4ZjcwMjVm",
        link: "https://www.erc.pt/document.php?id=MGE2MWZlOTUtYzYzNy00MWNjLWI3YTctNDlhMTM4ZjcwMjVm",
        text: "Recurso de Maria Manuel Barbosa Cruz contra o jornal “Defesa de Espinho” por alegado cumprimento deficiente do direito de resposta e retificação, publicado no dia 25 de junho de 2026, com o título «Direito de Resposta Maria Manuel Cruz - Carta Aberta ao Presidente da Câmara Municipal de Espinho»",
        title: "ERC/2026/226 (DR-I)",
      },
    ]);
  });
});
