import express from "express";
import type { Server } from "http";
import type { AddressInfo } from "net";
import { createEmbedRouter } from "../routes/embedRoutes";
import { embedPages } from "../embeds/pages";

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(createEmbedRouter(embedPages));
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("Wrapped link preview", () => {
  it.each(["/wrapped-2026", "/wrapped-2026/"])("gives %s its own card", async (path) => {
    const html = await (await fetch(`${baseUrl}${path}`)).text();
    expect(html).toContain('<meta property="og:title" content="The Big Picture Discord Wrapped 2026" />');
    expect(html).toContain(`<meta property="og:image" content="${baseUrl}/logo512.png" />`);
  });
});
