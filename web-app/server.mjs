import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import app from "./api.mjs";

// Optional local configuration. Process environment values take precedence.
try {
  const lines = (await readFile(new URL("./.env", import.meta.url), "utf8")).split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*(DEEPSEEK_API_KEY|PORT|HOST)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3000);
const maxRequestBytes = 16 * 1024 * 1024;

const server = createServer(async (req, res) => {
  try {
    const parts = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxRequestBytes) {
        res.writeHead(413, {"content-type": "application/json; charset=utf-8"});
        res.end(JSON.stringify({error: "请求文件过大"}));
        return;
      }
      parts.push(chunk);
    }
    const url = new URL(req.url || "/", `http://${host}:${port}`);
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      body: parts.length ? Buffer.concat(parts) : undefined,
    });
    const response = await app.fetch(request, {DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.writeHead(500, {"content-type": "application/json; charset=utf-8"});
    res.end(JSON.stringify({error: error.message || "服务器错误"}));
  }
});
server.requestTimeout = 5 * 60 * 1000;
server.listen(port, host, () => console.log(`简历智筛已启动：http://${host}:${port}`));
