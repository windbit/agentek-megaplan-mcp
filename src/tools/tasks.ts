import { z } from "zod";
import { megaplanPost } from "../client.js";
import { listRecords, listSchema } from "./lists.js";

export const getTasksSchema = listSchema;

export async function handleGetTasks(params: z.infer<typeof getTasksSchema>): Promise<string> {
  return listRecords("task", params);
}

export const createTaskSchema = z.object({
  name: z.string().describe("Task name/title"),
  description: z.string().optional().describe("Task description"),
  responsible_id: z.string().describe("Responsible employee ID"),
  deadline: z.string().optional().describe("Deadline in ISO format (e.g. 2025-12-31T23:59:59+03:00)"),
  parent_id: z.string().optional().describe("Parent task ID (for subtasks)"),
});

export async function handleCreateTask(params: z.infer<typeof createTaskSchema>): Promise<string> {
  const body: Record<string, unknown> = {
    contentType: "Task",
    name: params.name,
    responsible: { id: params.responsible_id, contentType: "Employee" },
  };
  if (params.description) {
    body.subject = params.description;
  }
  if (params.deadline) {
    body.deadline = { contentType: "DateTime", value: params.deadline };
  }
  if (params.parent_id) {
    body.parent = { id: params.parent_id, contentType: "Task" };
  }

  const result = await megaplanPost("/task", body);
  return JSON.stringify(result, null, 2);
}
