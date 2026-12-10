import { describe, it, expect } from "vitest";
import { parse } from "./impresaComunicados";
import html from "./__fixtures__/impresa-comunicados.html";

describe("impresaComunicados scraper", () => {
  it("correctly parses entry details", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.impresa.pt/pt/comunicados");
    expect(result.link).toBe("https://www.impresa.pt/pt/comunicados");
    expect(result.title).toBe("Impresa – Comunicados");
    expect(result.description).toBe("Impresa – Comunicados");
    expect(result.language).toBe("pt");

    const first =
      "https://sdistribution.impresa.pt/data/content/binaries/1bb/c18/0dee9453-ad3a-4407-8d29-d3212e5aa5be/Comunicado--Informacao-Financeira-28.12.2025_PT.pdf";
    const second =
      "https://sdistribution.impresa.pt/data/content/binaries/impresa/8d54e6ea-ce70-4da4-a829-64bda62e5225/AUDIENCIAS_Nov25.pdf";
    const third =
      "https://sdistribution.impresa.pt/data/content/binaries/8c0/373/1b4573aa-e2c4-42e7-afcc-e37e8b46c29a/Comunicado-IMPRESA-INFORMA-SOBRE-ACORDO-DE-INVESTIMENTO-E-PARCERIA-ESTRATEGICA.pdf";
    expect(result.entries).toEqual([
      {
        datetime: new Date("2025-12-28T21:32:43.000Z"),
        id: first,
        link: first,
        text: "Impresa - SGPS, SA informa sobre informacao financeira",
        title: "Impresa - SGPS, SA informa sobre informacao financeira",
      },
      {
        datetime: new Date("2025-12-02T17:30:00.000Z"),
        id: second,
        link: second,
        text: "Audiencias SIC em Novembro de 2025",
        title: "Audiencias SIC em Novembro de 2025",
      },
      {
        datetime: new Date("2025-11-26T18:47:14.000Z"),
        id: third,
        link: third,
        text: "IMPRESA - SGPS, SA informa sobre acordo de investimento e parceria estrategica",
        title: "IMPRESA - SGPS, SA informa sobre acordo de investimento e parceria estrategica",
      },
    ]);
  });
});
