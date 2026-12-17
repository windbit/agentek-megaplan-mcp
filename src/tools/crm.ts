import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { megaplanGet, megaplanPost } from "../client.js";
import { entityId as id, listRecords, pagination as page } from "./lists.js";
const recordTypes = { contractorCompany: "ContractorCompany", contractorHuman: "ContractorHuman", todo: "Todo" } as const;

export function registerCrmTools(server: McpServer): void {
  server.tool("list_clients", "Список доступных клиентов Мегаплана, включая людей и компании. Для общего списка вызовите без фильтров.", page,
    async (params) => ({ content: [{ type: "text" as const, text: await listRecords("contractor", params) }] }));
  server.tool("find_clients", "Поиск клиентов по фамилии, названию или контакту. Без запроса возвращает список. Если совпадений нет, уточните запрос или вызовите list_clients.", {
    query: z.string().trim().max(200).optional(), ...page,
  }, async ({ query, ...params }) => ({ content: [{ type: "text" as const, text: await listRecords("contractor", { ...params, search: query }) }] }));
  server.tool("get_client", "Открыть карточку клиента по id из списка, поиска или поля contractor сделки.", { id },
    async ({ id }) => text(await megaplanGet(`/contractor/${id}`)));
  server.tool("list_client_deals", "Сделки конкретного клиента. Передайте id клиента из find_clients или list_clients.", { id, ...page },
    async ({ id, limit, page_after }) => text(await megaplanGet(`/contractor/${id}/deals`, { limit, pageAfter: page_after })));
  server.tool("get_deal", "Прочитать сделку по внутреннему id из get_deals или list_client_deals. Номер сделки может отличаться от id.", { id },
    async ({ id }) => text(await megaplanGet(`/deal/${id}`)));
  server.tool("get_task", "Прочитать карточку задачи по её id.", { id },
    async ({ id }) => text(await megaplanGet(`/task/${id}`)));
  server.tool("list_activities", "Показать дела или найти дело по тексту.", { ...page, query: z.string().max(200).optional() },
    async ({ query, ...params }) => ({ content: [{ type: "text" as const, text: await listRecords("todo", { ...params, search: query }) }] }));
  server.tool("get_activity", "Прочитать карточку дела по id.", { id },
    async ({ id }) => text(await megaplanGet(`/todo/${id}`)));
  server.tool("create_client_or_activity", "Создать клиента или дело. Передайте поля карточки API v3. Перед созданием клиента проверьте дубли через find_clients.", {
    resource: z.enum(["contractorCompany", "contractorHuman", "todo"]), fields: z.record(z.string(), z.unknown()),
  }, async ({ resource, fields }) => text(await megaplanPost(`/${resource}`, { ...fields, contentType: recordTypes[resource] })));
  registerDocumentTools(server);
}

function registerDocumentTools(server: McpServer): void {
  server.tool("list_deal_programs", "Получить доступные схемы сделок. Используйте id схемы для создания сделки.", page,
    async ({ limit, page_after }) => text(await megaplanGet("/program", { limit, pageAfter: page_after })));
  server.tool("list_deal_document_templates", "Показать шаблоны документов сделки.", { deal_id: id, ...page },
    async ({ deal_id, limit, page_after }) => text(await megaplanGet(`/deal/${deal_id}/docTemplates`, { limit, pageAfter: page_after })));
  server.tool("get_deal_document_fields", "Получить поля договора или акта из шаблона сделки. Возвращает данные для формирования документа.", {
    deal_id: id, template_id: id, ...page,
  }, async ({ deal_id, template_id, limit, page_after }) => text(await megaplanGet(
    `/deal/${deal_id}/templateFields/${template_id}`, { limit, pageAfter: page_after },
  )));
}

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}
