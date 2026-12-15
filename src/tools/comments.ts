import { z } from "zod";
import { megaplanGet, megaplanPost } from "../client.js";

const subjectTypes = { task: "Task", deal: "Deal", project: "Project", contractorCompany: "ContractorCompany",
  contractorHuman: "ContractorHuman", todo: "Todo" } as const;
const commentSubjects = z.enum(["task", "deal", "project", "contractorCompany", "contractorHuman", "todo"]);

export const getCommentsSchema = z.object({
  subject_type: commentSubjects.describe("Entity type to get comments for"),
  subject_id: z.string().describe("Entity ID to get comments for"),
  limit: z.number().int().min(1).max(100).default(25).describe("Results per page"),
  offset: z.number().int().default(0).describe("Offset for pagination"),
});

export async function handleGetComments(params: z.infer<typeof getCommentsSchema>): Promise<string> {
  const query: Record<string, string> = {
    limit: String(params.limit),
    offset: String(params.offset),
  };
  const result = await megaplanGet(`/${params.subject_type}/${encodeURIComponent(params.subject_id)}/comments`, query);
  return JSON.stringify(result, null, 2);
}

export const createCommentSchema = z.object({
  subject_type: commentSubjects.describe("Entity type to comment on"),
  subject_id: z.string().describe("Entity ID to comment on"),
  text: z.string().describe("Comment text (supports HTML)"),
});

export async function handleCreateComment(params: z.infer<typeof createCommentSchema>): Promise<string> {
  const body = {
    contentType: "Comment",
    content: params.text,
    subject: {
      id: params.subject_id,
      contentType: subjectTypes[params.subject_type],
    },
  };
  const result = await megaplanPost(`/${params.subject_type}/${encodeURIComponent(params.subject_id)}/comments`, body);
  return JSON.stringify(result, null, 2);
}
