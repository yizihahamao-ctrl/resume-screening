import assert from "node:assert/strict";
import worker from "./api.mjs";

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
let ocrCalls = 0;
globalThis.fetch = async (url, options) => {
  if (String(url).includes("/tools/ocr")) {
    ocrCalls++;
    assert.equal(options.body.get("purpose"), "text_recognition");
    return Response.json({pages: [{text: "张三。3 年 React 开发经验，负责招聘系统的前端开发。"}]});
  }
  assert.equal(url, "https://api.deepseek.com/chat/completions");
  const body = JSON.parse(options.body);
  assert.equal(body.model, "deepseek-flash");
  return Response.json({choices: [{message: {content: JSON.stringify({
    name: "张三", skills: ["React"],
    matches: [
      {summary: "具备前端开发经历", score: 82, strengths: [{claim: "3 年 React 开发经验", quote: "3 年 React 开发经验"}], gaps: ["测试能力待核实"],
       evidence: ["3 年 React 开发经验", "简历中不存在的引文"], interview_questions: ["请介绍招聘系统的前端实现"]},
      {summary: "产品经验待核实", score: 28, strengths: [], gaps: ["产品规划经历待核实"],
       evidence: [], interview_questions: ["你如何梳理产品需求？"]}
    ]
  })}}]});
};
try {
  const form = new FormData();
  form.append("roles", JSON.stringify([
    {title: "前端工程师", requirements: "React 开发经验"},
    {title: "产品经理", requirements: "产品规划经验"}
  ]));
  form.append("file", new File(["fake pdf"], "resume.pdf", {type: "application/pdf"}));
  const response = await worker.fetch(new Request("https://example.test/api/analyze", {method: "POST", headers: {"x-deepseek-api-key": "test-key"}, body: form}), {});
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.deepEqual(result.matches.map(match => match.score), [82, 28]);
  assert.deepEqual(result.matches[0].strengths, ["3 年 React 开发经验"]);
  assert.equal(result.matches[0].strengthEvidence[0].page, 1);
  assert.deepEqual(result.matches[1].interview_questions, ["你如何梳理产品需求？"]);
  assert.equal(ocrCalls, 1);

  const txtForm = new FormData();
  txtForm.append("roles", form.get("roles"));
  txtForm.append("file", new File(["张三。3 年 React 开发经验，负责招聘系统的前端开发。"], "resume.txt"));
  const txtResponse = await worker.fetch(new Request("https://example.test/api/analyze", {method: "POST", headers: {"x-deepseek-api-key": "test-key"}, body: txtForm}), {});
  assert.equal(txtResponse.status, 200);
  assert.equal(ocrCalls, 1, "TXT should not call OCR");

  const invalidForm = new FormData();
  invalidForm.append("roles", JSON.stringify(Array.from({length: 6}, () => ({title: "岗位", requirements: "要求"}))));
  invalidForm.append("file", new File(["简历"], "resume.txt"));
  const invalid = await worker.fetch(new Request("https://example.test/api/analyze", {method: "POST", headers: {"x-deepseek-api-key": "test-key"}, body: invalidForm}), {});
  assert.equal(invalid.status, 400);

  globalThis.fetch = async () => {
    throw new TypeError("fetch failed", {cause: Object.assign(new Error("connection reset"), {code: "ECONNRESET"})});
  };
  const networkForm = new FormData();
  networkForm.append("roles", form.get("roles"));
  networkForm.append("file", new File(["fake pdf"], "resume.pdf", {type: "application/pdf"}));
  const network = await worker.fetch(new Request("https://example.test/api/analyze", {method: "POST", headers: {"x-deepseek-api-key": "test-key"}, body: networkForm}), {});
  assert.equal(network.status, 502);
  assert.match((await network.json()).error, /OCR 识别网络连接失败（ECONNRESET）/);
} finally { globalThis.fetch = originalFetch; }
console.log("Smoke test passed");

