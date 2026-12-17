import { z } from "zod";
import { megaplanGet, megaplanPost } from "../client.js";
import { listRecords, listSchema } from "./lists.js";

export const getDealsSchema = listSchema;

export async function handleGetDeals(params: z.infer<typeof getDealsSchema>): Promise<string> {
  return listRecords("deal", params);
}

export const createDealSchema = z.object({
  name: z.string().describe("Deal name/title"),
  program_id: z.string().describe("Deal program (pipeline) ID"),
  responsible_id: z.string().optional().describe("Responsible employee ID"),
  contact_id: z.string().regex(/^[1-9]\d*$/).optional().describe("Внутренний id клиента из find_clients"),
  amount: z.number().optional().describe("Сумма сделки"),
  currency: z.string().regex(/^[A-Z]{3}$/).optional().describe("Валюта суммы, например RUB"),
  description: z.string().optional().describe("Deal description"),
});

export async function handleCreateDeal(params: z.infer<typeof createDealSchema>): Promise<string> {
  const body: Record<string, unknown> = {
    contentType: "Deal",
    name: params.name,
    program: { id: params.program_id, contentType: "Program" },
  };
  if (params.responsible_id) {
    body.manager = { id: params.responsible_id, contentType: "Employee" };
  }
  if (params.amount !== undefined) {
    if (!params.currency) {
      throw new Error("Укажите валюту суммы сделки, например RUB.");
    }
    body.price = { contentType: "Money", value: params.amount, currency: params.currency };
  }
  if (params.contact_id) {
    const client = z.object({ data: z.object({ contentType: z.enum(["ContractorCompany", "ContractorHuman"]) }) })
      .parse(await megaplanGet(`/contractor/${params.contact_id}`));
    body.contractor = { id: params.contact_id, contentType: client.data.contentType };
  }
  if (params.description) {
    body.description = params.description;
  }

  const result = await megaplanPost("/deal", body);
  return JSON.stringify(result, null, 2);
}
