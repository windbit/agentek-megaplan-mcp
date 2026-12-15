import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, expect, it, vi } from "vitest";

import { megaplanPost } from "../src/client.js";
import { createServer } from "../src/index.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("finds a client, reads their deal and creates a task", async () => {
  const portal = "https://company.megaplan.ru";
  vi.stubEnv("MEGAPLAN_DOMAIN", portal);
  vi.stubEnv("MEGAPLAN_TOKEN", "test-token");
  const endpoints = {
    "/api/v3/contractor": [{ id: "11" }],
    "/api/v3/contractor/11/deals": [{ id: "22" }],
    "/api/v3/deal/22": { id: "22", name: "Pilot deal" },
    "/api/v3/task": { id: "33" },
  };
  vi.stubGlobal("fetch", (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe(portal);
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-token" });
    if (url.pathname === "/api/v3/contractor") {
      expect(JSON.parse(decodeURIComponent(url.search.slice(1)))).toEqual({ q: "Pilot", limit: 20 });
    }
    if (url.pathname === "/api/v3/task") {
      expect(init.method).toBe("POST");
      expect(init.body).toBe(JSON.stringify({
        contentType: "Task", name: "Prepare certificate", responsible: { id: "44", contentType: "Employee" },
      }));
    }
    return Promise.resolve(Response.json({ meta: { status: 200 }, data: endpoints[url.pathname as keyof typeof endpoints] }));
  });

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: "pilot-test", version: "1" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    const results = [
      await client.callTool({ name: "find_clients", arguments: { query: "Pilot" } }),
      await client.callTool({ name: "list_client_deals", arguments: { id: "11" } }),
      await client.callTool({ name: "get_deal", arguments: { id: "22" } }),
      await client.callTool({ name: "create_task", arguments: { name: "Prepare certificate", responsible_id: "44" } }),
    ];
    expect(results.map(({ content }) => content)).toEqual(Object.values(endpoints).map(data => [
      { type: "text", text: expect.stringMatching(new RegExp(`"id"\\s*:\\s*"${Array.isArray(data) ? data[0].id : data.id}"`)) },
    ]));
  } finally {
    await client.close();
    await server.close();
  }
});

it("reports a failed write without submitting it again", async () => {
  vi.stubEnv("MEGAPLAN_DOMAIN", "company");
  vi.stubEnv("MEGAPLAN_TOKEN", "test-token");
  const upstream = vi.fn().mockResolvedValue(Response.json({ message: "Try again" }, { status: 503 }));
  vi.stubGlobal("fetch", upstream);

  await expect(megaplanPost("/task", { contentType: "Task" })).rejects.toThrow("Megaplan HTTP 503");
  expect(upstream).toHaveBeenCalledTimes(1);
});
