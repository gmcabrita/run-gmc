import { describe, it, expect } from "vitest";
import { parse } from "./ccpjDestaques";
import html from "./__fixtures__/ccpj.html";

describe("ccpjDestaques scraper", () => {
  it("parses Destaques from homepage HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.ccpj.pt");
    expect(result.link).toBe("https://www.ccpj.pt");
    expect(result.title).toBe("CCPJ - Destaques");
    expect(result.description).toBe("CCPJ - Destaques");
    expect(result.language).toBe("pt");
    expect(result.entries).toEqual([
      {
        datetime: new Date(2026, 1, 11, 16, 27, 46),
        id: "https://www.ccpj.pt/pt/informacao/cooptacao-da-presidente-da-ccpj-para-o-trienio-20252028/",
        link: "https://www.ccpj.pt/pt/informacao/cooptacao-da-presidente-da-ccpj-para-o-trienio-20252028/",
        text: "<strong>Categoria:</strong> Divulgações",
        title: "Cooptação da Presidente da CCPJ para o triénio 2025/2028",
      },
      {
        datetime: new Date(2026, 1, 2, 9, 27, 11),
        id: "https://www.ccpj.pt/pt/informacao/28a-edicao-premio-ami-jornalismo-contra-a-indiferenca/",
        link: "https://www.ccpj.pt/pt/informacao/28a-edicao-premio-ami-jornalismo-contra-a-indiferenca/",
        text: "<strong>Categoria:</strong> Divulgações",
        title: "28.ª edição Prémio AMI - Jornalismo Contra a Indiferença",
      },
    ]);
  });
});
