import { describe, expect, it } from "vitest";
import { ApiError } from "../api/http";
import { loadWithRetry } from "./load-me";

const instant = () => Promise.resolve();

describe("loading /v1/me for the sign-in state (TEST-008)", () => {
  it("recovers when the first answer is unusable, without waiting for the tab to be shown", async () => {
    let calls = 0;
    const load = () => (++calls === 1 ? Promise.reject(new ApiError("INTERNAL", "Unexpected response from the server.", 200, null)) : Promise.resolve("me"));
    await expect(loadWithRetry(load, { sleep: instant })).resolves.toBe("me");
    expect(calls).toBe(2);
  });

  it("settles with the error when every attempt fails, so the page leaves the waiting message", async () => {
    let calls = 0;
    const load = () => { calls++; return Promise.reject(new ApiError("NETWORK", "offline", 0, null)); };
    await expect(loadWithRetry(load, { sleep: instant })).rejects.toMatchObject({ code: "NETWORK" });
    expect(calls).toBe(2);
  });

  it("gives up on an answer that never comes", async () => {
    const never = () => new Promise<string>(() => {});
    await expect(loadWithRetry(never, { attempts: 1, timeoutMs: 20 })).rejects.toMatchObject({ code: "NETWORK", status: 0 });
  });

  it("does not retry a refusal", async () => {
    let calls = 0;
    const load = () => { calls++; return Promise.reject(new ApiError("FORBIDDEN", "no", 403, null)); };
    await expect(loadWithRetry(load, { sleep: instant })).rejects.toMatchObject({ status: 403 });
    expect(calls).toBe(1);
  });
});
