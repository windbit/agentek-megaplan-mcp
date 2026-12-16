import { z } from "zod";
import { megaplanGet } from "../client.js";

export const entityId = z.string().regex(/^[1-9]\d{0,18}$/);
export const pagination = {
  limit: z.number().int().min(1).max(100).default(20).describe("Число записей на странице. Для проверки подключения достаточно одной."),
  page_after: z.object({ id: entityId, contentType: z.string().min(1).max(80) }).optional()
    .describe("Для следующей страницы передайте id и contentType последней записи предыдущей страницы."),
};
export const listSchema = z.object({
  ...pagination,
  search: z.string().trim().max(200).optional().describe("Строка поиска. Для общего списка пропустите поле."),
});

type ListParams = z.infer<typeof listSchema>;

export async function listRecords(resource: string, { search, limit, page_after }: ListParams) {
  // The concrete search route returns both people and companies. The abstract route fails with HTTP 500.
  const searchResource = resource === "contractor" ? "contractorCompany" : resource;
  const path = search ? `/${searchResource}/search` : `/${resource}`;
  const response = await megaplanGet(path, { limit, pageAfter: page_after, q: search || undefined });
  const page = z.object({
    data: z.array(z.record(z.unknown())),
    meta: z.object({ pagination: z.object({ hasMoreNext: z.boolean().optional(), count: z.number().optional() }).optional() }).optional(),
  }).parse(response);
  const last = page.data.at(-1);
  const next = page.meta?.pagination?.hasMoreNext && last ? { id: last.id, contentType: last.contentType } : undefined;
  const message = search && !page.data.length
    ? "По этому запросу совпадений нет. Уточните запрос или проверьте список без поиска."
    : undefined;
  return JSON.stringify({ data: page.data, pagination: page.meta?.pagination, next_page_after: next, message });
}
