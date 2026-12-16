import { z } from "zod";
import { listRecords, listSchema } from "./lists.js";

export const getEmployeesSchema = listSchema;

export async function handleGetEmployees(params: z.infer<typeof getEmployeesSchema>): Promise<string> {
  return listRecords("employee", params);
}
