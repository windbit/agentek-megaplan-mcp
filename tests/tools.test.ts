import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the client module before importing tools
vi.mock("../src/client.js", () => ({
  megaplanGet: vi.fn(),
  megaplanPost: vi.fn(),
}));

import { megaplanGet, megaplanPost } from "../src/client.js";
import { handleGetTasks, handleCreateTask } from "../src/tools/tasks.js";
import { handleGetDeals, handleCreateDeal } from "../src/tools/deals.js";
import { handleGetProjects } from "../src/tools/projects.js";
import { handleGetEmployees } from "../src/tools/employees.js";
import { handleGetComments, handleCreateComment } from "../src/tools/comments.js";

const mockGet = vi.mocked(megaplanGet);
const mockPost = vi.mocked(megaplanPost);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("create_task", () => {
  it("posts task with required fields", async () => {
    mockPost.mockResolvedValue({ data: { id: "123" } });
    const result = await handleCreateTask({
      name: "Test task",
      responsible_id: "emp1",
    });
    expect(mockPost).toHaveBeenCalledWith("/task", expect.objectContaining({
      contentType: "Task",
      name: "Test task",
      responsible: { id: "emp1", contentType: "Employee" },
    }));
    const parsed = JSON.parse(result);
    expect(parsed.data.id).toBe("123");
  });

  it("includes optional fields when provided", async () => {
    mockPost.mockResolvedValue({ data: { id: "456" } });
    await handleCreateTask({
      name: "With deadline",
      responsible_id: "emp2",
      description: "Do stuff",
      deadline: "2025-12-31T23:59:59+03:00",
      parent_id: "task0",
    });
    expect(mockPost).toHaveBeenCalledWith("/task", expect.objectContaining({
      subject: "Do stuff",
      deadline: { contentType: "DateTime", value: "2025-12-31T23:59:59+03:00" },
      parent: { id: "task0", contentType: "Task" },
    }));
  });
});

describe("create_deal", () => {
  it("posts deal with pipeline", async () => {
    mockPost.mockResolvedValue({ data: { id: "d1" } });
    mockGet.mockResolvedValue({ data: { contentType: "ContractorHuman", id: "12" } });
    const result = await handleCreateDeal({
      name: "New deal",
      program_id: "prog1",
      currency: "RUB",
      contact_id: "12",
      responsible_id: "15",
      amount: 50000,
    });
    expect(mockPost).toHaveBeenCalledWith("/deal", expect.objectContaining({
      contentType: "Deal",
      name: "New deal",
      program: { id: "prog1", contentType: "Program" },
      price: { contentType: "Money", value: 50000, currency: "RUB" },
      contractor: { id: "12", contentType: "ContractorHuman" },
      manager: { id: "15", contentType: "Employee" },
    }));
    expect(JSON.parse(result).data.id).toBe("d1");
  });
});

describe("create_comment", () => {
  it("posts comment on deal", async () => {
    mockPost.mockResolvedValue({ data: { id: "c1" } });
    await handleCreateComment({ subject_type: "deal", subject_id: "d1", text: "Hello" });
    expect(mockPost).toHaveBeenCalledWith("/deal/d1/comments", expect.objectContaining({
      contentType: "Comment",
      content: "Hello",
      subject: { id: "d1", contentType: "Deal" },
    }));
  });
});

const searchCases = [
  ["task", handleGetTasks], ["deal", handleGetDeals], ["employee", handleGetEmployees], ["project", handleGetProjects],
] as const;

it.each(searchCases)("uses the %s search route and cursor", async (resource, search) => {
  mockGet.mockResolvedValue({ data: [] });
  const cursor = { id: "9", contentType: "Task" };
  await search({ limit: 10, page_after: cursor, search: "example" });
  expect(mockGet).toHaveBeenCalledWith(`/${resource}/search`, { limit: 10, q: "example", pageAfter: cursor });
});

it("uses the comment cursor and a numeric limit", async () => {
  const page_after = { id: "5", contentType: "Comment" };
  mockGet.mockResolvedValue({ data: [] });
  await handleGetComments({ subject_type: "task", subject_id: "8", limit: 25, page_after });
  expect(mockGet).toHaveBeenCalledWith("/task/8/comments", { limit: 25, pageAfter: page_after });
});
