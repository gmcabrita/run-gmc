import { Schema } from "effect";

const nullish = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema));

const XUserLegacySchema = Schema.Struct({
  description: nullish(Schema.String),
  name: Schema.String,
  profile_image_url_https: nullish(Schema.String),
  protected: nullish(Schema.Boolean),
  screen_name: Schema.String,
});

const XUserResultSchema = Schema.Struct({
  legacy: XUserLegacySchema,
  rest_id: Schema.String,
});

export const XUserByScreenNameResponseSchema = Schema.Struct({
  data: Schema.Struct({
    user: Schema.Struct({
      result: XUserResultSchema,
    }),
  }),
});

const XPostLegacySchema = Schema.Struct({
  created_at: Schema.String,
  full_text: Schema.String,
  id_str: Schema.String,
});

const XPostCoreSchema = Schema.Struct({
  user_results: Schema.Struct({
    result: Schema.Struct({
      legacy: XUserLegacySchema,
    }),
  }),
});

const XPostSchema = Schema.Struct({
  core: nullish(XPostCoreSchema),
  legacy: nullish(XPostLegacySchema),
});

const XTweetResultSchema = Schema.Struct({
  result: nullish(XPostSchema),
});

const XItemContentSchema = Schema.Struct({
  promotedMetadata: Schema.optional(Schema.Unknown),
  tweet_results: nullish(XTweetResultSchema),
});

const XTimelineEntrySchema = Schema.Struct({
  content: nullish(
    Schema.Struct({
      itemContent: nullish(XItemContentSchema),
      items: nullish(
        Schema.Array(
          Schema.Struct({
            item: nullish(
              Schema.Struct({
                itemContent: nullish(XItemContentSchema),
              }),
            ),
          }),
        ),
      ),
    }),
  ),
});

export const XUserTweetsResponseSchema = Schema.Struct({
  data: Schema.Struct({
    user: Schema.Struct({
      result: Schema.Struct({
        timeline_v2: nullish(
          Schema.Struct({
            timeline: Schema.Struct({
              instructions: Schema.Array(
                Schema.Struct({
                  entries: nullish(Schema.Array(XTimelineEntrySchema)),
                }),
              ),
            }),
          }),
        ),
      }),
    }),
  }),
});

const XListMembersEntrySchema = Schema.Struct({
  content: Schema.Struct({
    cursorType: nullish(Schema.String),
    itemContent: nullish(
      Schema.Struct({
        user_results: nullish(
          Schema.Struct({
            // `UserUnavailable` results have no `rest_id`.
            result: nullish(Schema.Struct({ rest_id: nullish(Schema.String) })),
          }),
        ),
      }),
    ),
    value: nullish(Schema.String),
  }),
  entryId: Schema.String,
});

export const XListMembersResponseSchema = Schema.Struct({
  data: Schema.Struct({
    list: Schema.Struct({
      members_timeline: Schema.Struct({
        // X omits `timeline` when the list does not exist or the account cannot see it.
        timeline: Schema.optional(
          Schema.Struct({
            instructions: Schema.Array(
              Schema.Struct({
                entries: nullish(Schema.Array(XListMembersEntrySchema)),
              }),
            ),
          }),
        ),
      }),
    }),
  }),
});

// https://nobots.fyi/suspects.json: `h` is the screen name, `s` is the bot score (0 to 100).
export const NobotsSuspectsResponseSchema = Schema.Array(
  Schema.Struct({
    h: Schema.String,
    s: Schema.Finite,
  }),
);

export const XOEmbedResponseSchema = Schema.Struct({
  html: Schema.String,
});

export type NobotsSuspectsResponse = typeof NobotsSuspectsResponseSchema.Type;
export type XListMembersResponse = typeof XListMembersResponseSchema.Type;
export type XPost = typeof XPostSchema.Type;
export type XUserByScreenNameResponse = typeof XUserByScreenNameResponseSchema.Type;
export type XUserTweetsResponse = typeof XUserTweetsResponseSchema.Type;
