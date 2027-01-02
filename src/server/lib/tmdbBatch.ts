import { AxiosError } from "axios";

const TMDB_RETRY_ATTEMPTS = 4;

const TRANSPORT_ERROR_CODES = new Set<string>([
  AxiosError.ECONNABORTED,
  AxiosError.ETIMEDOUT,
  AxiosError.ERR_NETWORK,
  "ECONNRESET",
  "ECONNREFUSED",
  "EAI_AGAIN",
]);

// Retries 429/5xx and transport failures (timeouts, resets), honoring
// `Retry-After` when present. Everything else propagates immediately.
export async function withTmdbRetry<T>(
  fn: () => Promise<T>,
  attempts = TMDB_RETRY_ATTEMPTS,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (err instanceof AxiosError) {
        const status = err.response?.status;
        const retryable =
          status === undefined
            ? TRANSPORT_ERROR_CODES.has(err.code ?? "")
            : status === 429 || status >= 500;
        if (retryable && attempt < attempts - 1) {
          const retryAfterRaw = err.response?.headers?.["retry-after"];
          const retryAfter = Number(retryAfterRaw);
          const waitSec =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(30, retryAfter)
              : Math.min(30, 2 ** attempt);
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          continue;
        }
      }
      throw err;
    }
  }
  throw lastErr;
}

export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workerCount = Math.min(concurrency, items.length);
  const tasks = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      const item = items[idx];
      if (item === undefined) return;
      await worker(item);
    }
  });
  await Promise.all(tasks);
}
