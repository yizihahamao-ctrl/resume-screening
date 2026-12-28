import assert from "node:assert/strict";
import worker from "../dist/server/index.js";

const home = await worker.fetch(new Request("https://example.test/"), {});
assert.equal(home.status, 200);
assert.match(await home.text(), /简历智能筛选/);
const client = await worker.fetch(new Request("https://example.test/app.js"), {});
assert.equal(client.status, 200);
assert.match(await client.text(), /开始智能筛选|state/);

const missingKeyForm = new FormData();
missingKeyForm.append("title", "前端工程师");
missingKeyForm.append("requirements", "React");
missingKeyForm.append("file", new File(["React 开发经验 3 年。负责项目交付。"], "resume.txt"));
const missingKey = await worker.fetch(new Request("https://example.test/api/analyze", {method: "POST", body: missingKeyForm}), {});
assert.equal(missingKey.status, 400);

const originalFetch = globalThis.fetch;
let ocrCalled = false;
globalThis.fetch = async (url, options) => {
  if (String(url).includes("/tools/ocr")) {
    ocrCalled = true;
    assert.equal(options.body.get("purpose"), "text_recognition");
    return Response.json({pages: [{text: "张三。3 年 React 开发经验，负责招聘系统的前端开发。"}]});
  }
  assert.equal(url, "https://api.deepseek.com/chat/completions");
  const body = JSON.parse(options.body);
  assert.equal(body.model, "deepseek-flash");
  return Response.json({choices: [{message: {content: JSON.stringify({
    name: "张三", skills: ["React"], summary: "具备前端开发经历",
    score: 82, strengths: ["3 年 React 开发经验"], gaps: ["测试能力待核实"],
    evidence: ["3 年 React 开发经验", "简历中不存在的引文"]
  })}}]});
};
try {
  const form = new FormData();
  form.append("title", "前端工程师");
  form.append("requirements", "React 开发经验");
  form.append("file", new File(["fake pdf"], "resume.pdf", {type: "application/pdf"}));
  const response = await worker.fetch(new Request("https://example.test/api/analyze", {method: "POST", headers: {"x-deepseek-api-key": "test-key"}, body: form}), {});
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.score, 82);
  assert.deepEqual(result.evidence, ["3 年 React 开发经验"]);
  assert.equal(ocrCalled, true);
} finally { globalThis.fetch = originalFetch; }
console.log("Smoke test passed");
