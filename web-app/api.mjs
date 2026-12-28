import {readFile} from "node:fs/promises";
import {analyze} from "./analysis.mjs";

const PAGE = await readFile(new URL("./index.html", import.meta.url), "utf8");
const APP_JS = await readFile(new URL("./app.js", import.meta.url), "utf8");
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: {"content-type": "application/json; charset=utf-8", "cache-control": "no-store"}
});

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/") {
      return new Response(PAGE, {headers: {"content-type": "text/html; charset=utf-8", "cache-control": "no-store"}});
    }
    if (request.method === "GET" && path === "/app.js") {
      return new Response(APP_JS, {headers: {"content-type": "application/javascript; charset=utf-8", "cache-control": "no-store"}});
    }
    if (request.method === "POST" && path === "/api/analyze") {
      try { return await analyze(request, env); }
      catch (error) { return json({error: String(error?.message || "分析失败").slice(0, 300)}, 502); }
    }
    return new Response("Not found", {status: 404});
  }
};
