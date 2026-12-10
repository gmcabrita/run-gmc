import { describe, it, expect } from "vitest";
import { parse } from "./ercNoticias";
import html from "./__fixtures__/erc-noticias.html";

describe("ercNoticias scraper", () => {
  it("parses news from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.erc.pt/pt/a-erc/noticias/");
    expect(result.link).toBe("https://www.erc.pt/pt/a-erc/noticias/");
    expect(result.title).toBe("Noticias ERC");
    expect(result.description).toBe("Noticias ERC");
    expect(result.language).toBe("pt");
    expect(result.entries).toHaveLength(10);
    expect(result.entries.slice(0, 2)).toEqual([
      {
        id: "https://www.erc.pt/pt/a-erc/noticias/votos-de-boas-festas------/",
        link: "https://www.erc.pt/pt/a-erc/noticias/votos-de-boas-festas------/",
        text: "A ERC deseja a todos um Feliz Natal e um Pr&oacute;spero 2026!",
        title: "Votos de Boas Festas!",
      },
      {
        id: "https://www.erc.pt/pt/a-erc/noticias/erc-coloca-regulamento-relativo-as-regras-sobre-a-transparencia-dos-principais-meios-de-financiamento-em-consulta-publica/",
        link: "https://www.erc.pt/pt/a-erc/noticias/erc-coloca-regulamento-relativo-as-regras-sobre-a-transparencia-dos-principais-meios-de-financiamento-em-consulta-publica/",
        text: "A altera&ccedil;&atilde;o ao regulamento visa dar cumprimento ao disposto no artigo 6.&ordm; do Regulamento Europeu Liberdade dos Meios de Comunica&ccedil;&atilde;o Social.",
        title:
          "ERC coloca Regulamento relativo às regras sobre a transparência dos principais meios de financiamento em consulta pública",
      },
    ]);
  });
});
