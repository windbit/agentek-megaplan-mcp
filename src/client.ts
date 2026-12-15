const TIMEOUT = 60_000;
const MAX_RETRIES = 3;

let cachedToken: string | null = null;

function getDomain(): string {
  const domain = process.env.MEGAPLAN_DOMAIN;
  const host = domain?.trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/$/, "");
  if (!host) {
    throw new Error("Set MEGAPLAN_DOMAIN to your cloud portal address.");
  }
  const cloudHost = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (cloudHost.test(host)) {
    return `${host}.megaplan.ru`;
  }
  if (!host.endsWith(".megaplan.ru") || !cloudHost.test(host.slice(0, -".megaplan.ru".length))) {
    throw new Error("Enter a cloud Megaplan portal such as company.megaplan.ru.");
  }
  return host;
}

function getBaseUrl(): string {
  return `https://${getDomain()}/api/v3`;
}

async function authenticate(): Promise<string> {
  const login = process.env.MEGAPLAN_LOGIN;
  const password = process.env.MEGAPLAN_PASSWORD;
  if (!login || !password) {
    throw new Error("Either MEGAPLAN_TOKEN or (MEGAPLAN_LOGIN + MEGAPLAN_PASSWORD) must be set");
  }

  const form = new FormData();
  form.set("username", login);
  form.set("password", password);
  form.set("grant_type", "password");
  const response = await fetch(`${getBaseUrl()}/auth/access_token`, {
    method: "POST",
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT),
    body: form,
  });

  if (!response.ok) {
    throw new Error(`Megaplan auth failed (${response.status})`);
  }

  const data = (await response.json()) as { access_token?: string; data?: { access_token?: string } };
  const token = data.access_token ?? data.data?.access_token;
  if (!token) throw new Error("Megaplan auth: no access_token in response");
  return token;
}

async function getToken(): Promise<string> {
  const envToken = process.env.MEGAPLAN_TOKEN;
  if (envToken) return envToken;

  if (cachedToken) return cachedToken;

  cachedToken = await authenticate();
  return cachedToken;
}

export async function megaplanGet(path: string, params?: Record<string, unknown>): Promise<unknown> {
  const query = params ? `?${encodeURIComponent(JSON.stringify(params))}` : "";
  return megaplanRequest("GET", `${path}${query}`);
}

export async function megaplanPost(path: string, body: unknown): Promise<unknown> {
  return megaplanRequest("POST", path, body);
}

async function megaplanRequest(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
  const maxAttempts = method === "GET" ? MAX_RETRIES : 1;
  const url = `${getBaseUrl()}${path}`;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const token = await getToken();
    const response = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (response.ok) {
      return readApiResponse(response);
    }
    const { status } = response;
    await response.body?.cancel();
    const renewToken = status === 401 && cachedToken !== null;
    if (renewToken) {
      cachedToken = null;
    }
    if (attempt === maxAttempts || (!renewToken && status !== 429 && status < 500)) {
      throw new Error(`Megaplan HTTP ${status}`);
    }
    if (!renewToken) {
      await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
    }
  }
  throw new Error("Megaplan: all retries exhausted");
}

async function readApiResponse(response: Response): Promise<unknown> {
  const result = await response.json() as { meta?: { status?: number } };
  const status = result?.meta?.status;
  if (typeof status === "number" && status >= 400) {
    throw new Error(`Megaplan API error (${status})`);
  }
  return result;
}
