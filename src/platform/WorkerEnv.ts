import { Context, Layer } from "effect";

export class WorkerEnv extends Context.Service<WorkerEnv, Env>()("run-gmc/platform/WorkerEnv") {
  static readonly layer = (env: Env) => Layer.succeed(WorkerEnv, env);
}
