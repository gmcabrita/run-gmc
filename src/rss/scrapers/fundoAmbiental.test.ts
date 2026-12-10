import { describe, it, expect } from "vitest";
import { parse } from "./fundoAmbiental";
import html from "./__fixtures__/fundo-ambiental.html";

describe("fundoAmbiental scraper", () => {
  it("parses news from HTML", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.fundoambiental.pt/listagem-noticias.aspx");
    expect(result.link).toBe("https://www.fundoambiental.pt/listagem-noticias.aspx");
    expect(result.title).toBe("Fundo Ambiental – Últimas notícias");
    expect(result.language).toBe("pt");

    expect(result.entries).toHaveLength(10);
    expect(result.entries[0]).toEqual({
      datetime: new Date("2017-01-25"),
      id: "listagem-noticias/0.aspx",
      link: "https://www.fundoambiental.pt/listagem-noticias/0.aspx",
      text: "Consulte e pesquise notícias publicadas",
      title: "Arquivo de notícias",
    });
    expect(result.entries[1]).toMatchObject({
      datetime: new Date("2026-11-23"),
      id: "listagem-noticias/programa-vale-eficiencia--2-fase--beneficiarios--abertura-da-manifestacao-de-interesse-ao-mecanismo-simplificado.aspx",
      link: "https://www.fundoambiental.pt/listagem-noticias/programa-vale-eficiencia--2-fase--beneficiarios--abertura-da-manifestacao-de-interesse-ao-mecanismo-simplificado.aspx",
      title:
        "Programa Vale Eficiência – 2.ª Fase | Beneficiários – Abertura da manifestação de interesse ao mecanismo simplificado",
    });
    expect(result.entries[9]).toMatchObject({
      datetime: new Date("2026-09-15"),
      link: "https://www.fundoambiental.pt/listagem-noticias/agencia-para-o-clima-cumpre-100-das-metas-do-prr-sob-sua-gestao.aspx",
      title: "Agência para o Clima cumpre 100% das metas do PRR sob sua gestão",
    });
  });

  it("resolves relative entry links", async () => {
    const result = await parse(`
      <article class="register">
        <h2 class="register-title"><a href="noticia.aspx?id=1">Test news</a></h2>
        <p class="register-text">Test body</p>
        <time class="register-date">28-08-2026</time>
      </article>
    `);

    expect(result.entries).toHaveLength(1);
    expect(result.entries[0]?.id).toBe("noticia.aspx?id=1");
    expect(result.entries[0]?.link).toBe("https://www.fundoambiental.pt/noticia.aspx?id=1");
  });
});
