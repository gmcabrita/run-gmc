import { describe, it, expect } from "vitest";
import { parse } from "./mfeMediaForEuropeDocuments";
import html from "./__fixtures__/mfe-media-for-europe-documents.html";

describe("mfeMediaForEuropeDocuments scraper", () => {
  it("parses relative pdf links and datetimes", async () => {
    const result = await parse(html);

    expect(result.id).toBe("https://www.mfemediaforeurope.com/view/document_search/en?pageIndex=1");
    expect(result.link).toBe(
      "https://www.mfemediaforeurope.com/view/document_search/en?pageIndex=1",
    );
    expect(result.title).toBe("MFE-MEDIAFOREUROPE - Document Search");
    expect(result.description).toBe("Latest documents published by MFE-MEDIAFOREUROPE.");
    expect(result.language).toBe("en");
    expect(result.entries).toHaveLength(3);

    const firstEntry = result.entries[0];
    expect(firstEntry.id).toBe(
      "https://www.mfemediaforeurope.com/binary/documentRepository/41/Press%20Release_2485.pdf",
    );
    expect(firstEntry.link).toBe(
      "https://www.mfemediaforeurope.com/binary/documentRepository/41/Press%20Release_2485.pdf",
    );
    expect(firstEntry.title).toBe("SUBSCRIPTION BY MFE OF A 32.9% STAKE IN IMPRESA");
    expect(firstEntry.text).toBe("SUBSCRIPTION BY MFE OF A 32.9% STAKE IN IMPRESA");
    expect(firstEntry.datetime).toEqual(new Date("2026-03-10T18:43:00"));
  });

  it("ignores cards without a downloadable document", async () => {
    const result = await parse(html);

    expect(result.entries.map((entry) => entry.title)).not.toContain("INVALID CARD WITHOUT PDF");
  });
});
