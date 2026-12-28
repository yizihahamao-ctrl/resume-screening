import assert from "node:assert/strict";
import app from "./api.mjs";

const originalFetch = globalThis.fetch;
const endpoint = "https://example.test/api/analyze";
function request(roles, text, filename = "resume.txt") {
  const form = new FormData();
  form.append("roles", JSON.stringify(roles));
  form.append("file", new File([text], filename));
  return new Request(endpoint, {method: "POST", headers: {"x-deepseek-api-key": "test-key"}, body: form});
}
const role = {title: "测试工程师", requirements: "Python 自动化测试", hardRequirements: ["2027 年毕业", "Python 项目经验"]};
const responseData = {
  name: "张三", skills: ["Python"],
  matches: [{
    summary: "有测试经历", score: 82, strengths: [{claim: "Python 测试", quote: "使用 Python 参与自动化测试"}], gaps: ["项目深度待核实"],
    evidence: ["2027 年毕业"], interview_questions: ["请介绍测试项目"],
    criteria: [
      {requirement: "2027 年毕业", status: "met", evidence: "2027 年毕业", reason: "简历明确写出"},
      {requirement: "Python 项目经验", status: "unmet", evidence: "简历不存在的引文", reason: "模型误判"}
    ]
  }]
};
try {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({choices: [{finish_reason: "stop", message: {content: calls === 1 ? "   " : JSON.stringify(responseData)}}]});
  };
  const hard = await app.fetch(request([role], "张三，2027 年毕业，使用 Python 参与自动化测试。"), {});
  assert.equal(hard.status, 200);
  const hardResult = await hard.json();
  assert.equal(calls, 2, "blank JSON output should be retried once");
  assert.deepEqual(hardResult.matches[0].criteria.map(item => item.status), ["met", "unknown"]);
  assert.equal(hardResult.matches[0].criteria[1].evidence, "");
  assert.equal(hardResult.processing.segments, 1);

  let finalSawTail = false;
  let factCalls = 0;
  const tail = "末尾独特经历：参与自动化测试平台开发";
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    const body = JSON.parse(options.body);
    const user = body.messages[1].content;
    if (body.messages[0].content.includes("从一段简历中抽取")) {
      factCalls++;
      const chunk = user.split("简历片段：\n")[1];
      const quote = chunk.includes(tail) ? tail : chunk.slice(0, 8);
      return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify({name: "张三", skills: ["Python"], facts: [{quote}]})}}]});
    }
    finalSawTail = user.includes(tail);
    return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify({...responseData, matches: [{...responseData.matches[0], criteria: []}]})}}]});
  };
  const longText = "张三有 Python 自动化测试经验。\n" + "负责项目测试与记录。".repeat(4000) + "\n" + tail;
  const long = await app.fetch(request([{title: role.title, requirements: role.requirements}], longText), {});
  assert.equal(long.status, 200);
  const longResult = await long.json();
  assert.ok(longResult.processing.segments > 1);
  assert.equal(factCalls, longResult.processing.segments);
  assert.equal(finalSawTail, true, "facts from the end of a long resume must reach final analysis");
  assert.match(longResult.warnings.join(" "), /分.*段/);

  globalThis.fetch = async (url, options) => {
    if (String(url).includes("/tools/ocr")) {
      return Response.json({page_count: 2, pages: [
        {text: "张三，2027 年毕业，Python 自动化测试项目。", finish_reason: "length"},
        {text: "", finish_reason: "stop"}
      ]});
    }
    return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify(responseData)}}]});
  };
  const ocr = await app.fetch(request([role], "fake pdf", "resume.pdf"), {});
  assert.equal(ocr.status, 200);
  const ocrResult = await ocr.json();
  assert.match(ocrResult.warnings.join(" "), /第 1 页 OCR 文字可能不完整/);
  assert.match(ocrResult.warnings.join(" "), /第 2 页未识别到文字/);
  assert.equal(ocrResult.processing.ocrReviewRequired, true);

  globalThis.fetch = async (url) => {
    if (String(url).includes("/tools/ocr")) return Response.json({page_count: 1, pages: [
      {index: 0, text: "<｜ref｜>张三，2027 年毕业，使用 Python 参与自动化测试。参与测试平台开发，负责用例设计和缺陷跟踪。<｜/ref｜><｜box｜>[[1, 2, 3, 4]]<｜/box｜>", finish_reason: "stop"}
    ]});
    return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify(responseData)}}]});
  };
  const cleanOcr = await app.fetch(request([role], "fake pdf", "resume.pdf"), {});
  const cleanResult = await cleanOcr.json();
  assert.equal(cleanResult.matches[0].strengthEvidence[0].page, 1);
  assert.equal(cleanResult.processing.ocrReviewRequired, false);
  assert.deepEqual(cleanResult.matches[0].criteria.map(item => item.status), ["met", "unknown"]);

  globalThis.fetch = async () => Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify({
    ...responseData, skills: ["Python", "Rust"], matches: [{...responseData.matches[0], strengths: [{claim: "虚构优势", quote: "简历不存在的文字"}], criteria: []}]
  })}}]});
  const unsupported = await app.fetch(request([{title: role.title, requirements: role.requirements}], "张三，2027 年毕业，使用 Python 参与自动化测试。"), {});
  const unsupportedResult = await unsupported.json();
  assert.deepEqual(unsupportedResult.matches[0].strengths, []);
  assert.deepEqual(unsupportedResult.skills, ["Python"]);
  assert.equal(unsupportedResult.matches[0].scoreReviewRequired, true);
  assert.match(unsupportedResult.warnings.join(" "), /岗位优势证据/);

  let broadPromptSeen = false;
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    broadPromptSeen = body.messages[0].content.includes("可迁移能力") && body.messages[0].content.includes("相近技术栈");
    return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify({
      name: "李四", skills: ["Flask"], matches: [{
        summary: "具备可迁移的后端开发经验", score: 68,
        strengths: [{claim: "使用 Flask 实现后端接口，可迁移至相近框架", quote: "使用 Flask 开发后端接口", kind: "transferable"}],
        gaps: ["FastAPI 实操经验待核实"], interview_questions: ["如何将 Flask 项目迁移到 FastAPI？"],
        criteria: [{requirement: "FastAPI 项目经验", status: "unknown", evidence: "", reason: "仅有相近框架经验"}]
      }]
    })}}]});
  };
  const broad = await app.fetch(request([{
    title: "FastAPI 后端工程师", requirements: "FastAPI 接口开发，Python 后端经验", hardRequirements: ["FastAPI 项目经验"]
  }], "李四，使用 Flask 开发后端接口，并完成数据库设计与接口测试。"), {});
  const broadResult = await broad.json();
  assert.equal(broadPromptSeen, true);
  assert.equal(broadResult.matches[0].strengthEvidence[0].kind, "transferable");
  assert.match(broadResult.matches[0].strengths[0], /可迁移经验/);
  assert.equal(broadResult.matches[0].criteria[0].status, "unknown");
  assert.equal(broadResult.matches[0].scoreReviewRequired, false);

  const fiveRoles = Array.from({length: 5}, (_, index) => ({title: "岗位 " + (index + 1), requirements: "Python 项目经验"}));
  let requestedTokens = 0;
  globalThis.fetch = async (_url, options) => {
    requestedTokens = JSON.parse(options.body).max_tokens;
    return Response.json({choices: [{finish_reason: "stop", message: {content: JSON.stringify({
      name: "王五", skills: ["Python"],
      matches: fiveRoles.map(() => ({summary: "相关经历待复核", score: 60,
        strengths: [{claim: "Python 开发", quote: "使用 Python 开发工具", kind: "direct"}],
        gaps: [], interview_questions: [], criteria: []}))
    })}}]});
  };
  const five = await app.fetch(request(fiveRoles, "王五，使用 Python 开发工具，参与团队项目开发。"), {});
  assert.equal(five.status, 200);
  assert.equal((await five.json()).matches.length, 5);
  assert.ok(requestedTokens > 5500);
} finally {
  globalThis.fetch = originalFetch;
}
console.log("Analysis test passed");
