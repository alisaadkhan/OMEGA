import { ApiError } from "../api/http";

/**
 * How the sign-in state loads `/v1/me` (TEST-008, 25 Dec 2026): with its own retry and a time limit, so the state always
 * settles. The query library pauses its retries while the tab counts as hidden (TanStack focusManager), so one unusable
 * answer in a hidden tab left the page on "Checking your sign-in…" for as long as the tab stayed hidden. Reproduced
 * with a hidden page and one unusable answer: exactly one request, then waiting forever.
 * A refusal (4xx) is not retried: the answer will not change. When every attempt fails the error reaches the query,
 * the state leaves "loading", and the app goes on with the session's own name and email (as for any `/v1/me` error).
 */
export async function loadWithRetry<T>(
  load: () => Promise<T>,
  { attempts = 2, delayMs = 800, timeoutMs = 12_000, sleep = defaultSleep }: { attempts?: number; delayMs?: number; timeoutMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  let last: unknown = new ApiError("NETWORK", "Can't reach the server. Check your connection and try again.", 0, null);
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(delayMs);
    try {
      return await withTimeout(load(), timeoutMs);
    } catch (e) {
      last = e;
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) break;
    }
  }
  throw last;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError("NETWORK", "The server took too long to answer. Please try again.", 0, null)), ms);
  });
  return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
