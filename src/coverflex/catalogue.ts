import { Effect, Option, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { extractTextItems } from "unpdf";
import { Mailer } from "@email";
import { GenericCacheKv } from "@platform/Kv";
import { escapeHtml } from "@rss/render";
import { CoverflexError, getAuthenticationToken } from "./util";
import { CoverflexTechnologyResponseSchema } from "./schemas";
import { diffCatalogueProducts, parseCatalogueProducts } from "./catalogueProducts";
import type { CatalogueProduct, CatalogueProductsDiff } from "./catalogueProducts";

export const COVERFLEX_TECHNOLOGY_URL =
  "https://menhir-api.coverflex.com/api/employee/benefits/technology";
// Products of the last emailed catalogue as JSON. Stores the parsed products
// instead of the PDF: the PDF is ~25 MB, at the KV value limit. No TTL, so the
// next catalogue always has something to diff against.
export const COVERFLEX_APPLE_CATALOGUE_KV_KEY = "coverflex:apple_catalogue:products";
const NOTIFICATION_EMAIL = "goncalo.mendes.cabrita@gmail.com";

const StoredCatalogueSchema = Schema.Struct({
  name: Schema.String,
  products: Schema.Array(
    Schema.Struct({
      price: Schema.Finite,
      reference: Schema.String,
      types: Schema.mutable(Schema.Array(Schema.String)),
    }),
  ),
  url: Schema.String,
});
type StoredCatalogue = typeof StoredCatalogueSchema.Type;

// The file URL is signed, so the query string changes on every request.
function withoutQueryString(url: string): string {
  const parsed = new URL(url);
  parsed.search = "";
  return parsed.href;
}

const errorMessage = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

export const getAppleCatalogueFile = Effect.gen(function* () {
  const response = yield* HttpClient.get(COVERFLEX_TECHNOLOGY_URL, {
    headers: {
      accept: "application/json, text/plain, */*",
      "accept-language": "en-US,en;q=0.9,pt-PT;q=0.8,pt;q=0.7",
      authorization: `Bearer ${yield* getAuthenticationToken}`,
      "cache-control": "no-cache",
      pragma: "no-cache",
      priority: "u=1, i",
      "sec-ch-ua": '"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="140"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"macOS"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-site",
      "x-coverflex-channel": "web",
      "x-coverflex-language": "en-GB",
      "x-coverflex-version": "1.218.3",
    },
  });

  if (response.status !== 200) {
    return yield* new CoverflexError({ message: `Error:  ${response.status}` });
  }

  const json = yield* HttpClientResponse.schemaBodyJson(CoverflexTechnologyResponseSchema)(
    response,
  );
  if (json.benefit.slug !== "technology") {
    return yield* new CoverflexError({ message: `Response: ${JSON.stringify(json)}` });
  }

  const product = json.benefit.products.find((product) => product.slug === "apple");
  const file = product?.files.find((file) => file.slug.includes("-en-"));

  if (!file) {
    return yield* new CoverflexError({ message: "Apple catalogue file not found" });
  }

  return { name: file.name, url: file.url };
}).pipe(Effect.withSpan("coverflex.getAppleCatalogueFile"));

const downloadAppleCatalogue = Effect.fn("coverflex.downloadAppleCatalogue")(function* (
  url: string,
) {
  const response = yield* HttpClient.get(url);
  if (response.status < 200 || response.status >= 300) {
    return yield* new CoverflexError({
      message: `Coverflex Apple catalogue download returned ${response.status}`,
    });
  }
  return yield* response.arrayBuffer;
});

const parseAppleCatalogue = Effect.fn("coverflex.parseAppleCatalogue")(function* (
  pdf: ArrayBuffer,
) {
  const { items } = yield* Effect.tryPromise({
    catch: (cause) => new CoverflexError({ message: errorMessage(cause) }),
    try: () => extractTextItems(new Uint8Array(pdf)),
  });
  const parsed = yield* Effect.try({
    catch: (cause) => new CoverflexError({ message: errorMessage(cause) }),
    try: () => parseCatalogueProducts(items),
  });
  // An empty list would be stored and make the next email list every product as new.
  if (parsed.products.length === 0) {
    return yield* new CoverflexError({
      message: "No products found in the Coverflex Apple catalogue",
    });
  }
  return parsed;
});

const getStoredAppleCatalogue = Effect.gen(function* () {
  const kv = yield* GenericCacheKv;
  const stored = yield* kv.get(COVERFLEX_APPLE_CATALOGUE_KV_KEY);
  if (Option.isNone(stored)) {
    return null;
  }
  return yield* Schema.decodeEffect(Schema.fromJsonString(StoredCatalogueSchema))(stored.value);
});

const CELL = 'style="padding:4px 10px;border-bottom:1px solid #eee;vertical-align:top"';
const HEADER_CELL = 'style="padding:4px 10px;border-bottom:2px solid #ccc;text-align:left"';

function formatEuros(cents: number): string {
  return new Intl.NumberFormat("pt-PT", { currency: "EUR", style: "currency" }).format(cents / 100);
}

function formatPriceChange(previousPrice: number, price: number): string {
  const change = price - previousPrice;
  const sign = change > 0 ? "+" : "";
  const color = change < 0 ? "#116329" : "#82071e";
  const percentage = ((change / previousPrice) * 100).toFixed(1);
  return `<span style="color:${color}">${sign}${escapeHtml(formatEuros(change))} (${sign}${percentage}%)</span>`;
}

// The catalogue lists one reference per colour at the same price, so rows that
// only differ in reference are merged.
function groupProducts<T extends CatalogueProduct>(
  products: ReadonlyArray<T>,
  key: (product: T) => string,
): Array<[T, ...Array<T>]> {
  const groups = new Map<string, [T, ...Array<T>]>();
  for (const product of products) {
    const groupKey = `${product.types.join(" | ")}|${key(product)}`;
    const group = groups.get(groupKey);
    if (group) {
      group.push(product);
    } else {
      groups.set(groupKey, [product]);
    }
  }
  return [...groups.values()];
}

function renderTable(headers: ReadonlyArray<string>, rows: ReadonlyArray<ReadonlyArray<string>>) {
  const head = headers.map((header) => `<th ${HEADER_CELL}>${header}</th>`).join("");
  const body = rows
    .map((cells) => `<tr>${cells.map((cell) => `<td ${CELL}>${cell}</td>`).join("")}</tr>`)
    .join("");
  return `<table style="border-collapse:collapse;font-size:14px"><tr>${head}</tr>${body}</table>`;
}

function renderTypeAndReferences(
  group: readonly [CatalogueProduct, ...Array<CatalogueProduct>],
): Array<string> {
  return [
    escapeHtml(group[0].types.join(" | ")),
    `<code>${group.map((product) => escapeHtml(product.reference)).join(" ")}</code>`,
  ];
}

function renderProductList(products: ReadonlyArray<CatalogueProduct>, priceHeader: string) {
  const rows = groupProducts(products, (product) => String(product.price)).map((group) => [
    ...renderTypeAndReferences(group),
    escapeHtml(formatEuros(group[0].price)),
  ]);
  return renderTable(["Type", "Reference", priceHeader], rows);
}

function renderPriceChanges(priceChanges: CatalogueProductsDiff["priceChanges"]) {
  const rows = groupProducts(
    priceChanges,
    (product) => `${product.previousPrice}|${product.price}`,
  ).map((group) => {
    const { previousPrice, price } = group[0];
    return [
      ...renderTypeAndReferences(group),
      escapeHtml(formatEuros(previousPrice)),
      `<strong>${escapeHtml(formatEuros(price))}</strong>`,
      formatPriceChange(previousPrice, price),
    ];
  });
  return renderTable(["Type", "Reference", "Before", "Now", "Change"], rows);
}

export function buildAppleCatalogueEmailBody({
  current,
  pagesWithUnmatchedPrices,
  previous,
}: {
  current: { name: string; products: ReadonlyArray<CatalogueProduct>; url: string };
  pagesWithUnmatchedPrices: ReadonlyArray<number>;
  previous: { name: string; products: ReadonlyArray<CatalogueProduct> } | null;
}): string {
  const sections = [
    `<p><a href="${escapeHtml(current.url)}" target="_blank">${escapeHtml(current.url)}</a></p>`,
  ];
  if (pagesWithUnmatchedPrices.length > 0) {
    sections.push(
      `<p style="color:#82071e">Some prices did not match any reference, so products may be missing. Pages: ${pagesWithUnmatchedPrices.join(", ")}.</p>`,
    );
  }

  if (previous === null) {
    sections.push(
      `<p>Found ${current.products.length} products. There is no previous catalogue to compare against.</p>`,
    );
    return sections.join("\n");
  }

  const { added, priceChanges, removed } = diffCatalogueProducts(
    previous.products,
    current.products,
  );
  const comparedWith = `Compared with <strong>${escapeHtml(previous.name)}</strong>`;
  if (added.length + priceChanges.length + removed.length === 0) {
    sections.push(`<p>${comparedWith}: no product or price changes.</p>`);
    return sections.join("\n");
  }

  sections.push(
    `<p>${comparedWith}: ${priceChanges.length} price changes, ${added.length} new products, ${removed.length} removed products.</p>`,
  );
  if (priceChanges.length > 0) {
    sections.push(
      `<h3>Price changes (${priceChanges.length})</h3>`,
      renderPriceChanges(priceChanges),
    );
  }
  if (added.length > 0) {
    sections.push(`<h3>New products (${added.length})</h3>`, renderProductList(added, "Price"));
  }
  if (removed.length > 0) {
    sections.push(
      `<h3>Removed products (${removed.length})</h3>`,
      renderProductList(removed, "Last price"),
    );
  }
  return sections.join("\n");
}

export const sendAppleCatalogueByEmail = Effect.gen(function* () {
  const { name, url } = yield* getAppleCatalogueFile;
  const stableUrl = withoutQueryString(url);

  const previous = yield* getStoredAppleCatalogue;
  if (previous?.url === stableUrl) {
    return;
  }

  const { pagesWithUnmatchedPrices, products } = yield* parseAppleCatalogue(
    yield* downloadAppleCatalogue(url),
  );

  const mailer = yield* Mailer;
  yield* mailer.sendIdempotent({
    body: buildAppleCatalogueEmailBody({
      current: { name, products, url },
      pagesWithUnmatchedPrices,
      previous,
    }),
    idempotencyKey: `coverflex-apple-catalogue-${stableUrl}`,
    subject: `New Coverflex Apple catalogue available: ${name}`,
    to: NOTIFICATION_EMAIL,
  });

  // Store the products after the email, so a failed email is retried on the next run.
  const kv = yield* GenericCacheKv;
  yield* kv.put(
    COVERFLEX_APPLE_CATALOGUE_KV_KEY,
    JSON.stringify({ name, products, url: stableUrl } satisfies StoredCatalogue),
  );
}).pipe(Effect.withSpan("coverflex.sendAppleCatalogueByEmail"));
