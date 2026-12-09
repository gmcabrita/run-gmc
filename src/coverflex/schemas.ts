import { Schema } from "effect";

export const CoverflexAuthResponseSchema = Schema.Struct({
  refresh_token: Schema.String,
  token: Schema.String,
});

// The renew endpoint (POST employee/sessions/renew) answers with a different shape than login:
// { "data": { "access_token": "…", "refresh_token": "…" } }
export const CoverflexRenewResponseSchema = Schema.Struct({
  data: Schema.Struct({
    access_token: Schema.String,
    refresh_token: Schema.String,
  }),
});

const CoverflexFileSchema = Schema.Struct({
  name: Schema.String,
  slug: Schema.String,
  url: Schema.String,
});

const CoverflexProductSchema = Schema.Struct({
  files: Schema.Array(CoverflexFileSchema),
  slug: Schema.String,
});

export const CoverflexTechnologyResponseSchema = Schema.Struct({
  benefit: Schema.Struct({
    products: Schema.Array(CoverflexProductSchema),
    slug: Schema.String,
  }),
});

export const CoverflexPocketsResponseSchema = Schema.Struct({
  pockets: Schema.Array(
    Schema.Struct({
      balance: Schema.Struct({
        amount: Schema.Finite,
      }),
      type: Schema.String,
    }),
  ),
});

export type CoverflexAuthResponse = typeof CoverflexAuthResponseSchema.Type;
export type CoverflexRenewResponse = typeof CoverflexRenewResponseSchema.Type;

const CoverflexDiscountFields = {
  category: Schema.String,
  conditions_links: Schema.optional(
    Schema.NullOr(Schema.Struct({ pt_pt: Schema.optional(Schema.NullOr(Schema.String)) })),
  ),
  id: Schema.String,
  logo_url: Schema.optional(Schema.NullOr(Schema.String)),
  // Also the key of the discount texts in the translations file.
  partner_name: Schema.String,
  promo_code: Schema.optional(Schema.NullOr(Schema.String)),
};

const CoverflexDiscountSchema = Schema.Union([
  // `value` is the percentage as text, for example "25".
  Schema.Struct({
    ...CoverflexDiscountFields,
    type: Schema.Literal("percentage"),
    value: Schema.String,
  }),
  // `amount` is in cents, for example 25000 for 250 EUR.
  Schema.Struct({
    ...CoverflexDiscountFields,
    type: Schema.Literal("amount"),
    value: Schema.Struct({ amount: Schema.Finite, currency: Schema.String }),
  }),
]);

export const CoverflexDiscountsResponseSchema = Schema.Struct({
  discounts: Schema.Struct({
    list: Schema.Array(CoverflexDiscountSchema),
  }),
});

// Flat map of translation keys, for example `wallet.discounts.<partner_name>.title`.
// Most values are strings, but some are arrays or objects.
export const CoverflexTranslationsSchema = Schema.Record(Schema.String, Schema.Unknown);

export type CoverflexDiscount = typeof CoverflexDiscountSchema.Type;
export type CoverflexTranslations = typeof CoverflexTranslationsSchema.Type;
