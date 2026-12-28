const state = {files: [], results: [], running: false};
const el = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
function showError(message) { el("error").innerHTML = message ? '<div class="error">' + esc(message) + "</div>" : ""; }
function addFiles(list) {
  for (const file of list) {
    if (!/\.(pdf|doc|docx|png|jpe?g|webp|txt)$/i.test(file.name)) { showError("不支持的格式：" + file.name); continue; }
    if (file.size > 15 * 1024 * 1024) { showError("文件超过 15 MB：" + file.name); continue; }
    if (state.files.length >= 10) { showError("最多上传 10 份简历"); break; }
    if (!state.files.some(x => x.name === file.name && x.size === file.size)) state.files.push(file);
  }
  renderFiles();
}
function renderFiles() {
  el("file-list").innerHTML = state.files.map((file, index) => '<div class="file"><span>▤ ' + esc(file.name) + '</span><button data-i="' + index + '" aria-label="移除文件">×</button></div>').join("");
}
el("pick").onclick = () => el("files").click();
el("files").onchange = event => { addFiles(event.target.files); event.target.value = ""; };
el("file-list").onclick = event => { if (event.target.dataset.i !== undefined) { state.files.splice(Number(event.target.dataset.i), 1); renderFiles(); } };
const drop = el("drop");
drop.ondragover = event => { event.preventDefault(); drop.classList.add("drag"); };
drop.ondragleave = () => drop.classList.remove("drag");
drop.ondrop = event => { event.preventDefault(); drop.classList.remove("drag"); addFiles(event.dataTransfer.files); };

function list(items) {
  return "<ul>" + (items?.length ? items.map(x => "<li>" + esc(x) + "</li>").join("") : "<li>暂无明确证据</li>") + "</ul>";
}
function render() {
  const rows = [...state.results].sort((a, b) => b.score - a.score);
  el("count").textContent = rows.length;
  el("export").disabled = !rows.length;
  el("clear").disabled = !rows.length;
  if (!rows.length) {
    el("result-body").innerHTML = '<div class="empty"><div class="illustration"><div class="paper"></div><div class="paper second"></div><div class="glass"></div></div><h3>筛选结果将在这里呈现</h3><p>填写岗位要求并上传简历后，查看匹配度、优势与待核实项。</p></div>';
    return;
  }
  const average = Math.round(rows.reduce((sum, row) => sum + row.score, 0) / rows.length);
  const high = rows.filter(row => row.score >= 75).length;
  el("result-body").innerHTML = '<div class="stats"><div class="stat"><b>' + rows.length + '</b><span>已分析简历</span></div><div class="stat"><b>' + high + '</b><span>高匹配候选人</span></div><div class="stat"><b>' + average + '</b><span>平均匹配分</span></div></div><div class="results">' + rows.map((row, index) => {
    const cls = row.score >= 75 ? "" : row.score >= 50 ? "mid" : "low";
    const label = row.score >= 75 ? "建议优先沟通" : row.score >= 50 ? "建议进一步核实" : "匹配证据较少";
    return '<article class="candidate"><div class="candidate-head" role="button" tabindex="0" aria-expanded="false"><span class="rank">' + (index + 1) + '</span><div class="candidate-name"><b>' + esc(row.name || row.filename) + '</b><small>' + esc(row.filename) + ' · ' + esc(row.skills?.slice(0, 4).join(" / ") || "暂无技能信息") + '</small></div><span class="badge ' + cls + '">' + label + '</span><div class="score">' + row.score + '<small> / 100</small></div></div><div class="detail"><p class="summary">' + esc(row.summary) + '</p><div class="detail-cols"><div><h4>匹配优势</h4>' + list(row.strengths) + '</div><div><h4>待核实项</h4>' + list(row.gaps) + '</div></div>' + (row.evidence?.length ? '<div class="evidence"><b>简历原文证据</b><br>' + row.evidence.map(x => "“" + esc(x) + "”").join("<br>") + "</div>" : "") + (row.truncated ? '<div class="evidence">简历较长，仅分析了前 3 万字。</div>' : "") + "</div></article>";
  }).join("") + "</div>";
}
render();
el("result-body").onclick = event => {
  const head = event.target.closest(".candidate-head");
  if (head) { head.parentElement.classList.toggle("open"); head.setAttribute("aria-expanded", head.parentElement.classList.contains("open")); }
};
el("result-body").onkeydown = event => {
  if ((event.key === "Enter" || event.key === " ") && event.target.classList.contains("candidate-head")) { event.preventDefault(); event.target.click(); }
};
el("clear").onclick = () => { state.results = []; render(); el("progress").innerHTML = ""; };
el("export").onclick = () => {
  const quote = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  const rows = [...state.results].sort((a, b) => b.score - a.score);
  const csv = "\ufeff" + [["排序","候选人","文件","匹配分","摘要","优势","待核实项"], ...rows.map((row, index) => [index + 1, row.name, row.filename, row.score, row.summary, row.strengths?.join("；"), row.gaps?.join("；")])].map(row => row.map(quote).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
  link.download = "简历筛选结果.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
el("run").onclick = async () => {
  if (state.running) return;
  showError("");
  const title = el("title").value.trim();
  const requirements = el("requirements").value.trim();
  const key = el("key").value.trim();
  if (!title || !requirements) { showError("请填写招聘岗位和岗位要求"); return; }
  if (!state.files.length) { showError("请至少上传一份简历"); return; }
  state.running = true;
  el("run").disabled = true;
  const files = [...state.files];
  let failed = 0;
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    el("progress").innerHTML = '<div class="progress">正在分析 ' + (index + 1) + " / " + files.length + "：" + esc(file.name) + "</div>";
    const data = new FormData();
    data.append("title", title);
    data.append("requirements", requirements);
    data.append("file", file, file.name);
    try {
      const response = await fetch("/api/analyze", {method: "POST", headers: key ? {"x-deepseek-api-key": key} : {}, body: data});
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "分析失败");
      state.results.push(body);
      render();
    } catch (error) { failed++; showError(file.name + "：" + error.message); }
  }
  el("progress").innerHTML = '<div class="progress">分析完成：成功 ' + (files.length - failed) + " 份，失败 " + failed + " 份。点击候选人查看依据。</div>";
  state.running = false;
  el("run").disabled = false;
};
