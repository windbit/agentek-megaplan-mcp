import { z } from "zod";

import { profileSession, type Session } from "./session.js";

const TIMEOUT = 60_000;
const MAX_RETRIES = 3;
const TOKEN_RESPONSE = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.coerce.number().positive().optional(),
});

let session: Session | undefined;
let pendingLogin: Promise<Session> | undefined;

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

async function getToken(): Promise<string> {
  if (process.env.MEGAPLAN_AUTH_MODE !== "password" && process.env.MEGAPLAN_TOKEN) {
    return process.env.MEGAPLAN_TOKEN;
  }
  if (session && session.expiresAt > Date.now()) {
    return session.accessToken;
  }
  pendingLogin ??= restoreSession().finally(() => {
    pendingLogin = undefined;
  });
  session = await pendingLogin;
  return session.accessToken;
}

async function restoreSession(): Promise<Session> {
  if (!process.env.HERMES_HOME) {
    return authenticate(session?.refreshToken);
  }
  return profileSession({ portal: getDomain(), ...credentials() }, session?.accessToken, authenticate);
}

function credentials() {
  const login = process.env.MEGAPLAN_LOGIN?.trim();
  const password = process.env.MEGAPLAN_PASSWORD;
  if (!login || !password) {
    throw new Error("Megaplan requires a username and password.");
  }
  return { login, password };
}

async function authenticate(refreshToken?: string): Promise<Session> {
  const form = new FormData();
  if (refreshToken) {
    form.set("grant_type", "refresh_token");
    form.set("refresh_token", refreshToken);
  } else {
    const { login, password } = credentials();
    form.set("grant_type", "password");
    form.set("username", login);
    form.set("password", password);
  }
  return exchangeCredentials(form);
}

async function exchangeCredentials(form: FormData): Promise<Session> {
  const response = await fetch(`${getBaseUrl()}/auth/access_token`, {
    method: "POST",
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(TIMEOUT),
    body: form,
  });

  if (!response.ok) {
    if (form.has("refresh_token") && [400, 401].includes(response.status)) {
      await response.body?.cancel();
      return authenticate();
    }
    throw new Error(`Megaplan auth failed (${response.status})`);
  }
  const payload = await response.json().catch((error: unknown) => {
    if (error instanceof SyntaxError) {
      throw new Error("Invalid Megaplan authentication response.");
    }
    throw error;
  }) as { data?: unknown };
  const parsed = TOKEN_RESPONSE.safeParse(payload?.data ?? payload);
  if (!parsed.success) {
    throw new Error("Invalid Megaplan authentication response.");
  }
  const { access_token, refresh_token, expires_in } = parsed.data;
  const previous = form.get("refresh_token");
  return {
    accessToken: access_token,
    refreshToken: refresh_token ?? (typeof previous === "string" ? previous : undefined),
    expiresAt: expires_in ? Date.now() + expires_in * 1000 : Number.MAX_SAFE_INTEGER,
  };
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
    const renewToken = status === 401 && session !== undefined;
    if (renewToken && session?.accessToken === token) {
      session.expiresAt = 0;
    }
    if (attempt === maxAttempts || (renewToken && attempt > 1) || (!renewToken && status !== 429 && status < 500)) {
      const problem = status === 422 ? await response.json().catch(() => undefined) : undefined;
      throw apiError(status, problem, method);
    }
    await response.body?.cancel();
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
    throw apiError(status, result);
  }
  return result;
}

function apiError(status: number, payload: unknown, method?: string): Error {
  const hints: Record<number, string> = {
    400: "Проверьте параметры запроса.",
    401: "Войдите в Мегаплан заново в настройках подключения.",
    402: "Мегаплан запросил оплату. Уточните условия доступа у администратора портала.",
    403: "Мегаплан отказал в доступе. Проверьте права сотрудника на раздел или карточку.",
    404: "Проверьте тип карточки и её внутренний id.",
    429: "Мегаплан ограничил частоту запросов. Сделайте паузу перед следующим чтением.",
  };
  const fallback = method === "POST"
    ? "Результат записи неизвестен. Проверьте карточку перед повтором."
    : "Мегаплан не смог обработать запрос. Повторите чтение позже.";
  const hint = status === 422 ? validationHint(payload) : hints[status] ?? fallback;
  return new Error(`Megaplan HTTP ${status}. ${hint}`);
}

function validationHint(payload: unknown): string {
  const parsed = z.object({ meta: z.object({ errors: z.array(z.object({
    field: z.string().nullish(), message: z.string().optional(),
  })) }) }).safeParse(payload);
  const issue = parsed.success ? parsed.data.meta.errors[0] : undefined;
  const field = issue?.field ?? / at [\w\\]+\.(\w+)/.exec(issue?.message ?? "")?.[1];
  if (field === "limit") {
    return "Мегаплан отклонил размер страницы. Передайте limit целым числом от 1 до 100.";
  }
  const parameter = field && /^[a-zA-Z][a-zA-Z0-9_.]{0,48}$/.test(field) ? ` «${field}»` : "";
  return `Мегаплан отклонил параметры${parameter}. Проверьте типы полей и id. Не повторяйте запрос без изменений.`;
}
