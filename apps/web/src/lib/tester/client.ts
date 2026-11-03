import type { TestOutcome, TestProgress, TestRequest } from "./run-test";
import type { WorkerMessage, WorkerRequest } from "./worker";

export type TestHandlers = {
  onProgress?: (progress: TestProgress) => void;
  onResult: (outcome: TestOutcome) => void;
  onError: (message: string) => void;
};

let nextId = 1;

/**
 * Starts a test in a Web Worker. Returns a handle whose cancel() stops the
 * test immediately by terminating the worker (a running test cannot be
 * interrupted any other way, because it is busy computing).
 */
export function startStrategyTest(
  request: TestRequest,
  handlers: TestHandlers,
  options: { runId: string },
) {
  const id = nextId++;
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  let finished = false;
  const finish = () => {
    finished = true;
    worker.terminate();
  };

  worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
    const message = event.data;
    if (message.id !== id || finished) return;
    if (message.type === "progress") {
      handlers.onProgress?.(message.progress);
    } else if (message.type === "result") {
      finish();
      handlers.onResult(message.outcome);
    } else {
      finish();
      handlers.onError(message.message);
    }
  };
  worker.onerror = (event) => {
    if (finished) return;
    finish();
    handlers.onError(event.message || "The test worker stopped unexpectedly.");
  };

  const message: WorkerRequest = { type: "run", id, runId: options.runId, request };
  worker.postMessage(message);

  return {
    cancel() {
      if (finished) return;
      finish();
    },
  };
}
