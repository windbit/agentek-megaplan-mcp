import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("HERMES_HOME", undefined);
  vi.stubEnv("MEGAPLAN_AUTH_MODE", "password");
  vi.stubEnv("MEGAPLAN_DOMAIN", "https://example.megaplan.ru/");
  vi.stubEnv("MEGAPLAN_LOGIN", "agent@example.test");
  vi.stubEnv("MEGAPLAN_PASSWORD", "test+password&1");
  vi.stubEnv("MEGAPLAN_TOKEN", "previous-configuration");
});

it("keeps rotated tokens encrypted across restarts and isolates changed credentials", async () => {
  const home = await mkdtemp(join(tmpdir(), "megaplan-test-"));
  vi.stubEnv("HERMES_HOME", home);
  const grants: FormData[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (init.body instanceof FormData) {
      grants.push(init.body);
      return Response.json({ access_token: `access-${grants.length}`, refresh_token: `refresh-${grants.length}`, expires_in: 60 });
    }
    return Response.json({ data: { id: "1" } });
  });
  async function restart() {
    vi.resetModules();
    const { megaplanGet } = await import("../src/client.js");
    await megaplanGet("/accountInfo");
  }
  try {
    await restart();
    await restart();
    expect(grants).toHaveLength(1);
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 61_000);
    await restart();
    expect(grants[1].get("refresh_token")).toBe("refresh-1");
    vi.mocked(Date.now).mockReturnValue(now + 122_000);
    await restart();
    expect(grants[2].get("refresh_token")).toBe("refresh-2");
    const path = join(home, ".env.megaplan-session");
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    expect((await readFile(path)).toString()).not.toMatch(/access-3|refresh-3|test\+password/);
    vi.stubEnv("MEGAPLAN_PASSWORD", "different");
    await restart();
    expect(grants[3].get("grant_type")).toBe("password");
  } finally {
    vi.restoreAllMocks();
    await rm(home, { recursive: true, force: true });
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("logs in once, refreshes before an expired write and rotates the refresh token", async () => {
  vi.useFakeTimers();
  const { megaplanGet, megaplanPost } = await import("../src/client.js");
  const grants: Record<string, FormDataEntryValue>[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.body instanceof FormData) {
      expect(url).toBe("https://example.megaplan.ru/api/v3/auth/access_token");
      expect(init.redirect).toBe("error");
      grants.push(Object.fromEntries(init.body));
      return Response.json({ access_token: `access${grants.length}`, refresh_token: `refresh${grants.length}`, expires_in: 60 });
    }
    expect(init.headers).toMatchObject({ Authorization: `Bearer access${grants.length}` });
    return Response.json({ data: { id: "1" } });
  });
  await Promise.all([megaplanGet("/accountInfo"), megaplanGet("/deal")]);
  vi.advanceTimersByTime(61_000);
  await megaplanPost("/task", { name: "Test" });
  vi.advanceTimersByTime(61_000);
  await megaplanGet("/deal");
  expect(grants).toEqual([
    { grant_type: "password", username: "agent@example.test", password: "test+password&1" },
    { grant_type: "refresh_token", refresh_token: "refresh1" },
    { grant_type: "refresh_token", refresh_token: "refresh2" },
  ]);
});

it("recovers a rejected refresh grant with a single sign-in and retries a read", async () => {
  const { megaplanGet } = await import("../src/client.js");
  const upstream = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "old", refresh_token: "stale" }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ error: "invalid_grant" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ access_token: "new" }))
    .mockResolvedValueOnce(Response.json({ data: { id: "42" } }));
  vi.stubGlobal("fetch", upstream);
  await expect(megaplanGet("/deal/42")).resolves.toEqual({ data: { id: "42" } });
  expect(upstream.mock.calls[2][1].body.get("grant_type")).toBe("refresh_token");
  expect(upstream.mock.calls[3][1].body.get("grant_type")).toBe("password");
  expect(upstream.mock.calls[4][1].headers.Authorization).toBe("Bearer new");
});

it("does not repeat a write after an authorization failure", async () => {
  const { megaplanPost } = await import("../src/client.js");
  const upstream = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "old", refresh_token: "refresh" }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal("fetch", upstream);
  await expect(megaplanPost("/task", { name: "Test" })).rejects.toThrow("401");
  expect(upstream).toHaveBeenCalledTimes(2);
});
