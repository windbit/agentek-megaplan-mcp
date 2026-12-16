import { z } from "zod";
import { listRecords, listSchema } from "./lists.js";

export const getProjectsSchema = listSchema;

export async function handleGetProjects(params: z.infer<typeof getProjectsSchema>): Promise<string> {
  return listRecords("project", params);
}
