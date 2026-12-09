import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Cause, Console, Effect, Exit, Schema } from "effect";
import { FetchHttpClient, HttpBody, HttpClient, HttpClientResponse } from "effect/http";

const CoverflexAuthResponseSchema = Schema.Struct({
  refresh_token: Schema.String,
  token: Schema.String,
});
const TrustedUserAgentResponseSchema = Schema.Struct({
  user_agent_token: Schema.String,
});

class CoverflexUatError extends Schema.TaggedError<
  CoverflexUatError,
  { readonly brand: unique symbol }
>()("CoverflexUatError", { message: Schema.String }) {}

const API_BASE = "https://menhir-api.coverflex.com/api";

function loadDevVars() {
  const vars: Record<string, string> = {};
  const devVarsPath = join(process.cwd(), ".dev.vars");
  if (!existsSync(devVarsPath)) {
    return vars;
  }

  const content = readFileSync(devVarsPath, "utf8");

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const [key, ...valueParts] = trimmed.split("=");
    if (key && valueParts) {
      vars[key] = valueParts.join("=");
    }
  }

  return vars;
}

const COMMON_HEADERS = {
  accept: "application/json, text/plain, */*",
  "accept-language": "en-US,en;q=0.9,pt-PT;q=0.8,pt;q=0.7",
  "content-type": "application/json",
  priority: "u=1, i",
  Referer: "https://my.coverflex.com/",
  "sec-ch-ua": '"Not)A;Brand";v="8", "Chromium";v="138", "Google Chrome";v="138"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"macOS"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-site",
};

const prompt = (question: string) =>
  Effect.callback<string>((resume) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(question, (answer) => {
      rl.close();
      resume(Effect.succeed(answer));
    });
  });

const okOrFail = Effect.fnUntraced(function* (
  label: string,
  response: HttpClientResponse.HttpClientResponse,
) {
  if (response.status < 200 || response.status >= 300) {
    const text = yield* response.text;
    return yield* new CoverflexUatError({
      message: `${label} failed: ${response.status} - ${text}`,
    });
  }
  return response;
});

const authenticate = Effect.fn("authenticate")(function* (
  email: string,
  password: string,
  otp?: string,
) {
  const payload = otp ? { email, otp, password } : { email, password };

  const response = yield* HttpClient.post(`${API_BASE}/employee/sessions`, {
    body: HttpBody.text(JSON.stringify(payload), "application/json"),
    headers: COMMON_HEADERS,
  });
  yield* okOrFail("Authentication", response);

  return yield* HttpClientResponse.schemaBodyJson(CoverflexAuthResponseSchema)(response);
});

const trustUserAgent = Effect.fn("trustUserAgent")(function* (token: string) {
  const response = yield* HttpClient.post(`${API_BASE}/employee/sessions/trust-user-agent`, {
    headers: {
      ...COMMON_HEADERS,
      authorization: `Bearer ${token}`,
      "content-type": "application/x-www-form-urlencoded",
    },
  });
  yield* okOrFail("Trust user agent", response);

  const json = yield* HttpClientResponse.schemaBodyJson(TrustedUserAgentResponseSchema)(response);
  return json.user_agent_token;
});

const main = Effect.gen(function* () {
  const devVars = loadDevVars();
  const email = devVars.COVERFLEX_EMAIL || (yield* prompt("Email: "));
  const password = devVars.COVERFLEX_PASSWORD || (yield* prompt("Password: "));

  // First auth request (triggers OTP)
  yield* Console.log("\nAuthenticating...");
  // Expected to fail or return partial response, OTP will be sent
  yield* Effect.ignore(authenticate(email, password));

  const otp = yield* prompt("OTP Code: ");

  // Second auth request with OTP
  yield* Console.log("\nAuthenticating with OTP...");
  const authResult = yield* authenticate(email, password, otp);
  yield* Console.log("Token:", authResult.token);
  yield* Console.log("Refresh Token:", authResult.refresh_token);

  // Get user agent token
  yield* Console.log("\nGetting user agent token...");
  const userAgentToken = yield* trustUserAgent(authResult.token);
  yield* Console.log("\nUser Agent Token:", userAgentToken);

  yield* Console.log(
    "\nMake sure to update:\n$EDITOR .dev.vars\npnpm cf workers secrets update COVERFLEX_USER_AGENT_TOKEN --worker run-gmc --text <token>",
  );
});

const exit = await Effect.runPromiseExit(main.pipe(Effect.provide(FetchHttpClient.layer)));
if (Exit.isFailure(exit)) {
  const error = Cause.squash(exit.cause);
  console.error("Error:", error instanceof Error ? error.message : String(error));
  process.exit(1);
}
