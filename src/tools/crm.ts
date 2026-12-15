import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { megaplanGet, megaplanPost } from "../client.js";

const id = z.string().regex(/^[1-9]\d{0,18}$/);
const page = {
  limit: z.number().int().min(1).max(50).default(20),
  page_after: z.object({ id, contentType: z.string().max(80) }).optional(),
};
const recordTypes = { contractorCompany: "ContractorCompany", contractorHuman: "ContractorHuman", todo: "Todo" } as const;

export function registerCrmTools(server: McpServer): void {
  server.tool("find_clients", "Find people and companies by name in Megaplan.", {
    query: z.string().trim().min(1).max(200), ...page,
  }, async ({ query, limit, page_after }) => text(await megaplanGet("/contractor", { q: query, limit, pageAfter: page_after })));
  server.tool("get_client", "Read all fields of a client.", { id },
    async ({ id }) => text(await megaplanGet(`/contractor/${id}`)));
  server.tool("list_client_deals", "List deals for a client.", { id, ...page },
    async ({ id, limit, page_after }) => text(await megaplanGet(`/contractor/${id}/deals`, { limit, pageAfter: page_after })));
  server.tool("get_deal", "Read all fields of a deal.", { id },
    async ({ id }) => text(await megaplanGet(`/deal/${id}`)));
  server.tool("get_task", "Read all fields of a task.", { id },
    async ({ id }) => text(await megaplanGet(`/task/${id}`)));
  server.tool("list_activities", "List activities in Megaplan.", { ...page, query: z.string().max(200).optional() },
    async ({ query, limit, page_after }) => text(await megaplanGet("/todo", { q: query, limit, pageAfter: page_after })));
  server.tool("get_activity", "Read all fields of an activity.", { id },
    async ({ id }) => text(await megaplanGet(`/todo/${id}`)));
  server.tool("create_client_or_activity", "Create a person, company or activity using API v3 record fields.", {
    resource: z.enum(["contractorCompany", "contractorHuman", "todo"]), fields: z.record(z.string(), z.unknown()),
  }, async ({ resource, fields }) => text(await megaplanPost(`/${resource}`, { ...fields, contentType: recordTypes[resource] })));
  registerDocumentTools(server);
}

function registerDocumentTools(server: McpServer): void {
  server.tool("list_deal_document_templates", "List the document templates available for a deal.", { deal_id: id, ...page },
    async ({ deal_id, limit, page_after }) => text(await megaplanGet(`/deal/${deal_id}/docTemplates`, { limit, pageAfter: page_after })));
  server.tool("get_deal_document_fields", "Read the template field values for a deal contract or acceptance certificate.", {
    deal_id: id, template_id: id, ...page,
  }, async ({ deal_id, template_id, limit, page_after }) => text(await megaplanGet(
    `/deal/${deal_id}/templateFields/${template_id}`, { limit, pageAfter: page_after },
  )));
}

function text(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}
