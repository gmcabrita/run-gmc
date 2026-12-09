import { Context, Effect, Layer, Schema } from "effect";
import { EmailIdempotencyKv } from "@platform/Kv";
import type { KvError } from "@platform/Kv";
import { WorkerEnv } from "@platform/WorkerEnv";

export class EmailError extends Schema.TaggedError<EmailError, { readonly brand: unique symbol }>()(
  "EmailError",
  {
    cause: Schema.Defect(),
    subject: Schema.String,
  },
) {}

export interface Email {
  readonly attachments?: Array<EmailAttachment>;
  readonly body: string;
  readonly subject: string;
  readonly to: string;
}

export interface IdempotentEmail extends Email {
  // Seconds until the key expires. Omit to keep the key forever.
  readonly expirationTtl?: number;
  readonly idempotencyKey: string;
}

const FROM = "run@gmcabrita.com";

export class Mailer extends Context.Service<
  Mailer,
  {
    send(email: Email): Effect.Effect<void, EmailError>;
    // Returns whether the email was sent. A key that was already used skips the email.
    sendIdempotent(email: IdempotentEmail): Effect.Effect<boolean, EmailError | KvError>;
  }
>()("run-gmc/email/Mailer") {
  static readonly layer = Layer.effect(
    Mailer,
    Effect.gen(function* () {
      const env = yield* WorkerEnv;
      const kv = yield* EmailIdempotencyKv;

      const send = Effect.fn("Mailer.send")(function* ({ attachments, body, subject, to }: Email) {
        if (env.ENVIRONMENT !== "production") {
          const attachmentNames = attachments?.map((attachment) => attachment.filename);
          yield* Effect.log(
            `[sendEmail] ${JSON.stringify({ attachmentNames, body, subject, to }, null, 2)}`,
          );
          return;
        }

        yield* Effect.tryPromise({
          catch: (cause) => new EmailError({ cause, subject }),
          try: () => env.EMAIL.send({ attachments, from: FROM, html: body, subject, to }),
        });
      });

      const sendIdempotent = Effect.fn("Mailer.sendIdempotent")(function* ({
        expirationTtl,
        idempotencyKey,
        ...email
      }: IdempotentEmail) {
        const existing = yield* kv.get(idempotencyKey);
        if (existing._tag === "Some") {
          yield* Effect.log(`Skipping email due to idempotency key hit: ${idempotencyKey}`);
          return false;
        }

        // An interruption once the email is out would skip the key and send it
        // again on the next run, so sending and recording finish together.
        yield* Effect.uninterruptible(
          send(email).pipe(Effect.andThen(kv.put(idempotencyKey, "1", { expirationTtl }))),
        );
        return true;
      });

      return Mailer.of({ send, sendIdempotent });
    }),
  );
}
