#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { megaplanGet } from "./client.js";
import { getTasksSchema, handleGetTasks, createTaskSchema, handleCreateTask } from "./tools/tasks.js";
import { getDealsSchema, handleGetDeals, createDealSchema, handleCreateDeal } from "./tools/deals.js";
import { getProjectsSchema, handleGetProjects } from "./tools/projects.js";
import { getEmployeesSchema, handleGetEmployees } from "./tools/employees.js";
import { getCommentsSchema, handleGetComments, createCommentSchema, handleCreateComment } from "./tools/comments.js";
import { registerCrmTools } from "./tools/crm.js";

export function createServer(): McpServer {
  const server = new McpServer({
    name: "megaplan-mcp",
    version: "1.2.0",
  }, { instructions: [
    "Проверка связи: вызови list_clients с limit 1. Не создавай записи для проверки.",
    "Для поиска клиента используй find_clients, затем get_client и list_client_deals с id клиента.",
    "Для сделки используй get_deals с номером в search, затем get_deal с внутренним id. Для списка опусти search.",
    "Пустая выдача поиска означает отсутствие совпадений по запросу. Не делай вывод о всей базе.",
    "При 422 исправь параметры. При паузе Hermes сообщи о временной паузе и дождись её окончания.",
    "Об оплате сообщай только при явном подтверждении сервиса. После сбоя записи сначала проверь результат.",
  ].join(" ") });
  registerCrmTools(server);

  // ── Tasks ──
  server.tool(
    "get_tasks",
    "Показать задачи Мегаплана. Для поиска укажите часть названия в search. Для карточки передайте id в get_task.",
    getTasksSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleGetTasks(params) }] }),
  );

  server.tool(
    "create_task",
    "Создать задачу. Сначала найдите ответственного через get_employees, затем передайте его id.",
    createTaskSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleCreateTask(params) }] }),
  );

  // ── Deals ──
  server.tool(
    "get_deals",
    "Список сделок. В search укажите номер сделки. Для сделок клиента используйте list_client_deals с id клиента.",
    getDealsSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleGetDeals(params) }] }),
  );

  server.tool(
    "create_deal",
    "Создать сделку. Укажите название и id схемы сделки. Проверяйте клиента и ответственного перед записью.",
    createDealSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleCreateDeal(params) }] }),
  );

  // ── Projects ──
  server.tool(
    "get_projects",
    "Показать проекты Мегаплана или найти проект по названию.",
    getProjectsSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleGetProjects(params) }] }),
  );

  // ── Employees ──
  server.tool(
    "get_employees",
    "Показать сотрудников или найти сотрудника по фамилии. Для назначения задачи используйте его id.",
    getEmployeesSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleGetEmployees(params) }] }),
  );

  // ── Comments ──
  server.tool(
    "get_comments",
    "Прочитать комментарии к клиенту, сделке, задаче, делу или проекту.",
    getCommentsSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleGetComments(params) }] }),
  );

  server.tool(
    "create_comment",
    "Добавить комментарий в карточку клиента, сделки, задачи, дела или проекта.",
    createCommentSchema.shape,
    async (params) => ({ content: [{ type: "text", text: await handleCreateComment(params) }] }),
  );

  // ── Skills (prompts) ──
  server.prompt(
    "my-tasks-today",
    "Мои задачи на сегодня — shows your tasks due today or overdue",
    {},
    async () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: "Используй get_tasks, проверь ответственных и сроки. Покажи активные задачи на сегодня и просроченные. Укажи, если просмотрел не все страницы.",
          },
        },
      ],
    }),
  );

  server.prompt(
    "create-deal-wizard",
    "Создай сделку — guided deal creation wizard",
    {},
    async () => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: "Помоги создать новую сделку в Мегаплане. Спроси у меня: 1) Название сделки, 2) ID программы (pipeline), 3) Ответственный (опционально), 4) Сумма (опционально), 5) Описание (опционально). После сбора данных вызови create_deal.",
          },
        },
      ],
    }),
  );

  return server;
}

async function main() {
  const args = process.argv.slice(2);
  await megaplanGet("/accountInfo");

  if (args.includes("--http")) {
    const { startHttpServer } = await import("./http.js");
    const port = parseInt(process.env.PORT ?? "3000", 10);
    await startHttpServer(createServer(), port);
  } else {
    const server = createServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[megaplan-mcp] Server started via stdio.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((error) => {
    console.error("[megaplan-mcp] Error:", error);
    process.exitCode = 1;
  });
}
