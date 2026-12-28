import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";

const edge = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe"
].find(existsSync);
if (!edge) { console.log("Edge unavailable; UI smoke test skipped"); process.exit(0); }

const profile = await mkdtemp(path.join(tmpdir(), "resume-screening-qa-"));
const child = spawn(edge, [
  "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", `--window-size=${process.argv[3] || 1440},900`,
  "--remote-debugging-port=9224", `--user-data-dir=${profile}`, "about:blank"
], {windowsHide: true, stdio: "ignore"});
let socket;
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    try {
      const response = await fetch("http://127.0.0.1:9224/json/version");
      ready = response.ok;
      if (ready) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready, "Edge debugger did not start");
  const targetResponse = await fetch("http://127.0.0.1:9224/json/new?http://127.0.0.1:3000/", {method: "PUT"});
  const target = await targetResponse.json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let nextId = 1;
  const pending = new Map();
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (pending.has(message.id)) {
      const {resolve, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(Error(message.error.message)); else resolve(message.result);
    }
  };
  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => { pending.set(id, {resolve, reject}); socket.send(JSON.stringify({id, method, params})); });
  }
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {expression, returnByValue: true, awaitPromise: true});
    if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
    return result.result.value;
  }
  let loaded = false;
  for (let i = 0; i < 40; i++) {
    loaded = await evaluate("document.readyState === 'complete' && typeof render === 'function' && storage.restoring === false");
    if (loaded) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(loaded, "Client script did not load");
  assert.equal(await evaluate("document.getElementById('add-role').click(); document.querySelectorAll('.role-card').length"), 2);
  const roleLimit = await evaluate(`(()=>{const button=document.getElementById('add-role');for(let i=0;i<3;i++)button.click();const five=document.querySelectorAll('.role-card').length;button.click();const message=document.getElementById('role-count').textContent;document.querySelectorAll('.role-card')[4].querySelector('.remove-role').click();button.click();const addedAgain=document.querySelectorAll('.role-card').length;for(let i=0;i<3;i++)document.querySelectorAll('.role-card')[2].querySelector('.remove-role').click();return {five,message,addedAgain,remaining:document.querySelectorAll('.role-card').length}})()`);
  assert.deepEqual(roleLimit, {five: 5, message: "最多只能添加 5 个岗位；请先移除一个再添加。", addedAgain: 5, remaining: 2});
  const view = await evaluate(`state.roles=[{title:"前端工程师",requirements:"React",hardRequirements:["React 项目经验"]},{title:"产品经理",requirements:"产品规划",hardRequirements:["2027 年毕业"]}];state.results=[{id:1,name:"张三",filename:"zhang.pdf",skills:["React"],processing:{ocrReviewRequired:true},matches:[{score:82,summary:"前端开发",strengths:["React"],strengthEvidence:[{claim:"React",quote:"React 项目经验",page:1}],gaps:["测试待核实"],evidence:[],interview_questions:["请介绍 React 项目"],criteria:[{requirement:"React 项目经验",status:"met",evidence:"React",page:1,reason:"简历提及"}],reviewStatus:"pending",reviewNote:""},{score:30,summary:"产品经历待核实",strengths:[],gaps:["产品规划待核实"],evidence:[],interview_questions:["如何做需求分析"],criteria:[{requirement:"2027 年毕业",status:"unmet",evidence:"2026 年毕业",reason:"毕业年份不符"}],reviewStatus:"pending",reviewNote:""}]}];render();({sections:document.querySelectorAll('.role-section').length,rows:document.querySelectorAll('.candidate').length,question:document.getElementById('result-body').textContent.includes('请介绍 React 项目'),scores:[...document.querySelectorAll('.score')].map(x=>x.textContent.trim()),criteria:document.querySelectorAll('.criterion').length,unmet:document.getElementById('result-body').textContent.includes('硬性条件不符'),average:document.getElementById('result-body').textContent.includes('平均分'),ocr:document.getElementById('result-body').textContent.includes('OCR 待复核'),evidence:document.getElementById('result-body').textContent.includes('已核对的优势证据')})`);
  assert.equal(view.sections, 2);
  assert.equal(view.rows, 2);
  assert.equal(view.question, true);
  assert.deepEqual(view.scores, ["82 / 100", "30 / 100"]);
  assert.equal(view.criteria, 2);
  assert.equal(view.unmet, true);
  assert.equal(view.average, false);
  assert.equal(view.ocr, true);
  assert.equal(view.evidence, true);
  const transfer = await evaluate(`(()=>{const match=state.results[0].matches[0];const oldCriteria=match.criteria;match.criteria=[];match.strengthEvidence[0].kind="transferable";render();const result={tag:!!document.querySelector('.transfer-tag'),label:document.querySelector('.role-section .candidate .badge').textContent.includes('可迁移经验待沟通')};match.criteria=oldCriteria;match.strengthEvidence[0].kind="direct";render();return result})()`);
  assert.deepEqual(transfer, {tag: true, label: true});
  assert.equal(await evaluate(`state.results.push({id:2,name:"李四",filename:"li.pdf",skills:[],matches:[{score:95,summary:"",strengths:[],gaps:[],evidence:[],interview_questions:[],criteria:[{requirement:"React 项目经验",status:"unmet",evidence:"",reason:""}],reviewStatus:"pending",reviewNote:""},{score:20,summary:"",strengths:[],gaps:[],evidence:[],interview_questions:[],criteria:[{requirement:"2027 年毕业",status:"unknown",evidence:"",reason:""}],reviewStatus:"pending",reviewNote:""}]});render();const first=document.querySelector('.role-section .candidate-name b').textContent;state.results.pop();render();first`), "张三");
  assert.equal(await evaluate("document.getElementById('search').value='不存在';document.getElementById('search').dispatchEvent(new Event('input'));document.querySelectorAll('.filter-empty').length"), 2);
  assert.deepEqual(await evaluate("document.getElementById('search').value='张三';document.getElementById('search').dispatchEvent(new Event('input'));document.querySelector('.candidate-head').click();document.querySelector('[data-review-status]').value='invite';document.querySelector('[data-review-status]').dispatchEvent(new Event('change',{bubbles:true}));state.results[0].matches.map(x=>x.reviewStatus)"), ["invite", "pending"]);
  assert.equal(await evaluate("document.querySelector('[data-review-note]').value='下周安排面试';document.querySelector('[data-review-note]').dispatchEvent(new Event('input',{bubbles:true}));state.results[0].matches[0].reviewNote"), "下周安排面试");
  if (process.argv[2]) {
    await evaluate("document.querySelector('.role-overview').scrollIntoView()");
    const screenshot = await send("Page.captureScreenshot", {format: "png", captureBeyondViewport: true});
    await writeFile(process.argv[2], Buffer.from(screenshot.data, "base64"));
  }
  await evaluate(`(async()=>{const cards=document.querySelectorAll('.role-card');cards[0].querySelector('.role-title').value='前端工程师';cards[0].querySelector('.role-requirements').value='React';cards[0].querySelector('.role-hard-requirements').value='React 项目经验';cards[1].querySelector('.role-title').value='产品经理';cards[1].querySelector('.role-requirements').value='产品规划';cards[1].querySelector('.role-hard-requirements').value='2027 年毕业';await addFiles([new File(['简历测试内容'],'saved.txt',{type:'text/plain',lastModified:123})]);document.getElementById('key').value='test-session-key';document.getElementById('key').dispatchEvent(new Event('input'));scheduleSave();return true})()`);
  await send("Page.reload", {ignoreCache: true});
  for (let i = 0; i < 40; i++) {
    try {
      loaded = await evaluate("document.readyState === 'complete' && typeof render === 'function' && storage.restoring === false");
      if (loaded) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(loaded, "Reloaded page did not finish restoring");
  const restored = await evaluate(`({titles:[...document.querySelectorAll('.role-title')].map(x=>x.value),hard:[...document.querySelectorAll('.role-hard-requirements')].map(x=>x.value),files:state.files.map(x=>x.name),results:state.results.length,statuses:state.results[0]?.matches.map(x=>x.reviewStatus),note:state.results[0]?.matches[0].reviewNote,key:document.getElementById('key').value})`);
  assert.deepEqual(restored, {titles: ["前端工程师", "产品经理"], hard: ["React 项目经验", "2027 年毕业"], files: ["saved.txt"], results: 1, statuses: ["invite", "pending"], note: "下周安排面试", key: "test-session-key"});
  await new Promise(resolve => setTimeout(resolve, 600));
  await evaluate("sessionStorage.clear()");
  await send("Page.reload", {ignoreCache: true});
  for (let i = 0; i < 40; i++) {
    try {
      loaded = await evaluate("document.readyState === 'complete' && typeof render === 'function' && storage.restoring === false");
      if (loaded) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.deepEqual(await evaluate("({files:state.files.map(x=>x.name),results:state.results.length,key:document.getElementById('key').value})"), {files: ["saved.txt"], results: 1, key: ""});
  const retry = await evaluate(`(async()=>{const original=window.fetch;let calls=0;window.fetch=async()=>{calls++;return calls===1?Response.json({error:"OCR 识别网络连接失败（ECONNRESET）"},{status:502}):Response.json({filename:"retry.txt",name:"李四",skills:[],matches:[{score:60,summary:"待核实",strengths:[],gaps:[],evidence:[],interview_questions:[]},{score:25,summary:"待核实",strengths:[],gaps:[],evidence:[],interview_questions:[]}]})};try{await processFiles([new File(["简历测试文字内容"],"retry.txt")],state.roles,"test",true);const shown=!document.getElementById("retry").hidden;await processFiles([...state.failedFiles],state.roles,"test",false);return {shown,hidden:document.getElementById("retry").hidden,count:state.results.length,calls}}finally{window.fetch=original}})()`);
  assert.deepEqual(retry, {shown: true, hidden: true, count: 1, calls: 2});
  await evaluate("window.confirm=()=>true;document.getElementById('reset-all').click()");
  for (let i = 0; i < 20; i++) {
    if (await evaluate("document.getElementById('save-status').textContent === '本地数据已清空'")) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  await send("Page.reload", {ignoreCache: true});
  for (let i = 0; i < 40; i++) {
    try {
      loaded = await evaluate("document.readyState === 'complete' && typeof render === 'function' && storage.restoring === false");
      if (loaded) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.deepEqual(await evaluate("({files:state.files.length,results:state.results.length,key:document.getElementById('key').value,title:document.querySelector('.role-title').value,hard:document.querySelector('.role-hard-requirements').value})"), {files: 0, results: 0, key: "", title: "", hard: ""});
  console.log("UI smoke test passed");
} finally {
  socket?.close();
  child.kill();
  if (path.basename(profile).startsWith("resume-screening-qa-") && path.dirname(profile) === tmpdir()) {
    await rm(profile, {recursive: true, force: true}).catch(() => {});
  }
}
