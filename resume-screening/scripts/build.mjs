import {readFile, mkdir, writeFile, copyFile} from "node:fs/promises";
const worker = await readFile("worker/index.js", "utf8");
const html = await readFile("page.html", "utf8");
const client = await readFile("app.js", "utf8");
if (!worker.includes("__PAGE_HTML__") || !worker.includes("__APP_JS__")) throw Error("Missing build placeholders");
await mkdir("dist/server", {recursive: true});
await mkdir("dist/.openai", {recursive: true});
await writeFile("dist/server/index.js", worker.replace("__PAGE_HTML__", JSON.stringify(html)).replace("__APP_JS__", JSON.stringify(client)));
await copyFile(".openai/hosting.json", "dist/.openai/hosting.json");
