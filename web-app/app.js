const state = {files: [], results: [], roles: [], failedFiles: [], running: false, nextId: 1, openIds: new Set()};
const el = id => document.getElementById(id);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const statusNames = {pending: "待处理", invite: "拟邀约", hold: "暂缓"};
const matchFor = (row, roleIndex) => row.matches[roleIndex];
const openKey = (row, roleIndex) => row.id + ":" + roleIndex;
function showError(message) { el("error").innerHTML = message ? '<div class="error">' + esc(message) + "</div>" : ""; }

const workspaceKey = "resume-screening-workspace-v1";
const keySessionKey = "resume-screening-api-key";
const storage = {restoring: true, timer: null, db: null};
function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("resume-screening-local-v1", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("meta", {keyPath: "id"});
      request.result.createObjectStore("files", {keyPath: "id"});
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}
const fileId = file => [file.name, file.size, file.lastModified].join("::");
function draftRoles() {
  return [...document.querySelectorAll(".role-card")].map(card => ({
    title: card.querySelector(".role-title").value,
    requirements: card.querySelector(".role-requirements").value,
    hardRequirements: card.querySelector(".role-hard-requirements").value
  }));
}
function snapshot() {
  return {
    updatedAt: Date.now(),
    draftRoles: draftRoles(),
    roles: state.roles,
    results: state.results,
    fileIds: state.files.map(fileId),
    failedFileIds: state.failedFiles.map(fileId),
    nextId: state.nextId,
    openIds: [...state.openIds],
    filters: {search: el("search").value, minScore: el("min-score").value, status: el("status-filter").value}
  };
}
async function writeSnapshot(value) {
  if (!storage.db) return;
  const transaction = storage.db.transaction("meta", "readwrite");
  transaction.objectStore("meta").put({id: workspaceKey, value});
  await transactionDone(transaction);
  el("save-status").textContent = "已保存到此浏览器";
}
function scheduleSave() {
  if (storage.restoring) return;
  const value = snapshot();
  try { sessionStorage.setItem(workspaceKey, JSON.stringify(value)); } catch {}
  el("save-status").textContent = "正在保存…";
  clearTimeout(storage.timer);
  storage.timer = setTimeout(() => writeSnapshot(value).catch(() => {
    el("save-status").textContent = "本地保存失败，请检查浏览器存储空间";
  }), 400);
}
async function saveFile(file) {
  if (!storage.db) throw Error("浏览器未开放文件存储");
  const transaction = storage.db.transaction("files", "readwrite");
  transaction.objectStore("files").put({id: fileId(file), file});
  await transactionDone(transaction);
}
async function deleteFile(file) {
  if (!storage.db) return;
  const transaction = storage.db.transaction("files", "readwrite");
  transaction.objectStore("files").delete(fileId(file));
  await transactionDone(transaction);
}

function getRoles() {
  return [...document.querySelectorAll(".role-card")].map(card => ({
    title: card.querySelector(".role-title").value.trim(),
    requirements: card.querySelector(".role-requirements").value.trim(),
    hardRequirements: card.querySelector(".role-hard-requirements").value.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
  }));
}
function refreshRoleLabels() {
  const cards = document.querySelectorAll(".role-card");
  cards.forEach((card, index) => {
    card.querySelector(".role-heading").firstChild.textContent = "岗位 " + (index + 1);
  });
  el("role-count").textContent = cards.length >= 5
    ? "已达到 5 个岗位上限；移除一个岗位后可继续添加。"
    : "当前 " + cards.length + " / 5 个岗位";
}
el("add-role").onclick = () => {
  if (document.querySelectorAll(".role-card").length >= 5) {
    el("role-count").textContent = "最多只能添加 5 个岗位；请先移除一个再添加。";
    return;
  }
  const index = document.querySelectorAll(".role-card").length + 1;
  const card = document.createElement("div");
  card.className = "role-card";
  card.innerHTML = '<div class="role-heading">岗位 ' + index + '<button type="button" class="remove-role">移除</button></div><div class="field"><label>招聘岗位</label><input class="role-title" placeholder="例如：产品经理"></div><div class="field"><label>岗位要求</label><textarea class="role-requirements" placeholder="描述该岗位的必备技能、经验要求和加分项。"></textarea></div><div class="field"><label>硬性条件（可选，每行一条）</label><textarea class="role-hard-requirements" placeholder="例如：2027 年毕业"></textarea><div class="hint">最多 8 条；结果会逐条显示证据。</div></div>';
  el("roles").append(card);
  refreshRoleLabels();
  scheduleSave();
};
el("roles").onclick = event => {
  if (event.target.classList.contains("remove-role")) {
    event.target.closest(".role-card").remove();
    refreshRoleLabels();
    scheduleSave();
  }
};
el("roles").addEventListener("input", scheduleSave);

async function addFiles(list) {
  for (const file of list) {
    if (!/\.(pdf|doc|docx|png|jpe?g|webp|txt)$/i.test(file.name)) { showError("不支持的格式：" + file.name); continue; }
    if (file.size > 15 * 1024 * 1024) { showError("文件超过 15 MB：" + file.name); continue; }
    if (state.files.length >= 10) { showError("最多上传 10 份简历"); break; }
    if (!state.files.some(x => x.name === file.name && x.size === file.size)) {
      try { await saveFile(file); }
      catch { showError("文件可用于本次分析，但未能保存到浏览器；刷新后需要重新选择：" + file.name); }
      state.files.push(file);
    }
  }
  renderFiles();
  scheduleSave();
}
function renderFiles() {
  el("file-list").innerHTML = state.files.map((file, index) => '<div class="file"><span>▤ ' + esc(file.name) + '</span><button data-i="' + index + '" aria-label="移除文件">×</button></div>').join("");
}
el("pick").onclick = () => el("files").click();
el("files").onchange = event => { const files = [...event.target.files]; event.target.value = ""; void addFiles(files); };
el("file-list").onclick = event => {
  if (event.target.dataset.i !== undefined) {
    const [file] = state.files.splice(Number(event.target.dataset.i), 1);
    if (file) void deleteFile(file).catch(() => {});
    renderFiles();
    scheduleSave();
  }
};
const drop = el("drop");
drop.ondragover = event => { event.preventDefault(); drop.classList.add("drag"); };
drop.ondragleave = () => drop.classList.remove("drag");
drop.ondrop = event => { event.preventDefault(); drop.classList.remove("drag"); void addFiles([...event.dataTransfer.files]); };

function list(items) {
  return "<ul>" + (items?.length ? items.map(x => "<li>" + esc(x) + "</li>").join("") : "<li>暂无明确证据</li>") + "</ul>";
}
function hardRank(match) {
  if (match.criteria?.some(item => item.status === "unmet")) return 2;
  if (match.criteria?.some(item => item.status === "unknown") || match.scoreReviewRequired) return 1;
  return 0;
}
function transferableOnly(match) {
  return !!match.strengthEvidence?.length &&
    match.strengthEvidence.every(item => item.kind === "transferable") &&
    !match.criteria?.some(item => item.status === "met");
}
function filteredRows(roleIndex) {
  const query = el("search").value.trim().toLocaleLowerCase();
  const minScore = Number(el("min-score").value);
  const status = el("status-filter").value;
  return [...state.results].filter(row => {
    const match = matchFor(row, roleIndex);
    const haystack = [row.name, row.filename, ...(row.skills || []), match.summary].join(" ").toLocaleLowerCase();
    return (!query || haystack.includes(query)) && match.score >= minScore && (status === "all" || match.reviewStatus === status);
  }).sort((a, b) => hardRank(matchFor(a, roleIndex)) - hardRank(matchFor(b, roleIndex)) ||
    matchFor(b, roleIndex).score - matchFor(a, roleIndex).score);
}
function candidateHtml(row, roleIndex, rank) {
  const match = matchFor(row, roleIndex);
  const key = openKey(row, roleIndex);
  const isOpen = state.openIds.has(key);
  const cls = hardRank(match) === 2 ? "low" : match.score >= 75 ? "" : match.score >= 50 ? "mid" : "low";
  const label = hardRank(match) === 2 ? "硬性条件不符" : match.scoreReviewRequired ? "优势证据待核实" : hardRank(match) === 1 ? "硬性条件待核实" : transferableOnly(match) ? "可迁移经验待沟通" : match.score >= 75 ? "建议优先沟通" : match.score >= 50 ? "建议进一步核实" : "匹配证据较少";
  return '<article class="candidate' + (isOpen ? " open" : "") + '" data-id="' + row.id + '" data-role="' + roleIndex + '"><div class="candidate-head" role="button" tabindex="0" aria-expanded="' + isOpen + '"><span class="rank">' + rank + '</span><div class="candidate-name"><b>' + esc(row.name || row.filename) + '</b><small>' + esc(row.filename) + ' · ' + esc(row.skills?.slice(0, 4).join(" / ") || "暂无技能信息") + '</small></div><span class="review-badge ' + esc(match.reviewStatus) + '">' + statusNames[match.reviewStatus] + '</span><span class="badge ' + cls + '">' + label + '</span><div class="score">' + match.score + '<small> / 100</small></div></div><div class="detail"><p class="summary">' + esc(match.summary) + '</p><div class="detail-cols"><div><h4>匹配优势</h4>' + list(match.strengths) + '</div><div><h4>待核实项</h4>' + list(match.gaps) + '</div></div>' + (match.evidence?.length ? '<div class="evidence"><b>简历原文证据</b><br>' + match.evidence.map(x => "“" + esc(x) + "”").join("<br>") + "</div>" : "") + (row.truncated ? '<div class="evidence">简历较长，仅分析了前 3 万字。</div>' : "") + '<div class="questions"><h4>AI 建议的面试问题 · ' + esc(state.roles[roleIndex]?.title) + '</h4>' + list(match.interview_questions) + '</div><div class="review-tools"><div><label>该岗位的人工处理状态</label><select data-review-status><option value="pending"' + (match.reviewStatus === "pending" ? " selected" : "") + '>待处理</option><option value="invite"' + (match.reviewStatus === "invite" ? " selected" : "") + '>拟邀约</option><option value="hold"' + (match.reviewStatus === "hold" ? " selected" : "") + '>暂缓</option></select></div><div><label>该岗位的人工备注（自动保存到本机）</label><textarea data-review-note maxlength="500" placeholder="记录面试反馈或下一步安排">' + esc(match.reviewNote || "") + "</textarea></div></div></div></article>";
}
function candidateWithChecks(row, roleIndex, rank) {
  const match = matchFor(row, roleIndex);
  const statusText = {met: "满足", unmet: "不符", unknown: "待核实"};
  const criteria = match.criteria?.length
    ? '<div class="criteria-list"><h4>硬性条件逐项核对 · AI 判断，请人工复核</h4>' +
      match.criteria.map(item => '<div class="criterion"><div class="criterion-title"><span class="criterion-status ' +
        esc(item.status) + '">' + (statusText[item.status] || "待核实") + '</span>' + esc(item.requirement) +
        '</div>' + (item.evidence ? '<p>简历原文' + (item.page ? ' · 第 ' + item.page + ' 页' : '') + '：“' + esc(item.evidence) + '”</p>' : '') +
        (item.reason ? '<p>' + esc(item.reason) + '</p>' : '') + '</div>').join("") + '</div>'
    : "";
  const warnings = row.warnings?.length
    ? '<div class="warning-list">' + row.warnings.map(item => '<div>' + esc(item) + '</div>').join("") + '</div>'
    : "";
  const strengthEvidence = match.strengthEvidence?.length
    ? '<div class="evidence"><b>已核对的优势证据</b>' + match.strengthEvidence.map(item =>
      '<div>' + (item.kind === 'transferable' ? '<span class="transfer-tag">可迁移</span>' : '') + esc(item.claim) + (item.page ? ' · 第 ' + item.page + ' 页' : '') + '：“' + esc(item.quote) + '”</div>'
    ).join("") + '</div>' : "";
  const qualityBadge = row.processing?.ocrReviewRequired ? '<span class="badge low">OCR 待复核</span>' : "";
  return candidateHtml(row, roleIndex, rank).replace(
    '<div class="detail"><p class="summary">',
    '<div class="detail">' + warnings + criteria + strengthEvidence + '<p class="summary">'
  ).replace('<div class="score">', qualityBadge + '<div class="score">');
}
function render() {
  el("count").textContent = state.results.length;
  el("export").disabled = !state.results.length;
  el("clear").disabled = !state.results.length;
  if (!state.results.length) {
    el("result-body").innerHTML = '<div class="empty"><div class="illustration"><div class="paper"></div><div class="paper second"></div><div class="glass"></div></div><h3>筛选结果将在这里呈现</h3><p>填写岗位要求并上传简历后，按岗位分别查看候选人的匹配分和依据。</p></div>';
    return;
  }
  const overview = state.roles.map((role, roleIndex) => {
    const ranked = [...state.results].sort((a, b) =>
      hardRank(matchFor(a, roleIndex)) - hardRank(matchFor(b, roleIndex)) ||
      matchFor(b, roleIndex).score - matchFor(a, roleIndex).score
    );
    const top = ranked[0];
    const high = ranked.filter(row => matchFor(row, roleIndex).score >= 75 && hardRank(matchFor(row, roleIndex)) === 0 && !transferableOnly(matchFor(row, roleIndex)) && !row.processing?.ocrReviewRequired).length;
    return '<div class="role-summary"><strong>' + esc(role.title) + '</strong><b>首位 ' + matchFor(top, roleIndex).score + ' 分</b><small>' + esc(top.name || top.filename) + ' · 高匹配 ' + high + ' 人</small></div>';
  }).join("");
  const sections = state.roles.map((role, roleIndex) => {
    const rows = filteredRows(roleIndex);
    return '<section class="role-section"><div class="role-section-head"><h3>' + esc(role.title) + '</h3><span>显示 ' + rows.length + ' / ' + state.results.length + ' 位候选人</span></div>' + (rows.length ? '<div class="results">' + rows.map((row, index) => candidateWithChecks(row, roleIndex, index + 1)).join("") + "</div>" : '<div class="filter-empty">此岗位没有符合筛选条件的候选人。</div>') + "</section>";
  }).join("");
  el("result-body").innerHTML = '<div class="role-overview">' + overview + "</div>" + sections;
}
render();
for (const id of ["search", "min-score", "status-filter"]) {
  el(id).addEventListener(id === "search" ? "input" : "change", () => { render(); scheduleSave(); });
}
el("result-body").onclick = event => {
  const head = event.target.closest(".candidate-head");
  if (!head) return;
  const article = head.closest(".candidate");
  const key = article.dataset.id + ":" + article.dataset.role;
  if (state.openIds.has(key)) state.openIds.delete(key); else state.openIds.add(key);
  article.classList.toggle("open");
  head.setAttribute("aria-expanded", String(state.openIds.has(key)));
  scheduleSave();
};
el("result-body").onkeydown = event => {
  if ((event.key === "Enter" || event.key === " ") && event.target.classList.contains("candidate-head")) {
    event.preventDefault();
    event.target.click();
  }
};
function matchFromControl(control) {
  const article = control.closest(".candidate");
  const row = state.results.find(item => item.id === Number(article.dataset.id));
  return row?.matches[Number(article.dataset.role)];
}
el("result-body").onchange = event => {
  if (!event.target.matches("[data-review-status]")) return;
  const match = matchFromControl(event.target);
  if (match) { match.reviewStatus = event.target.value; render(); scheduleSave(); }
};
el("result-body").oninput = event => {
  if (!event.target.matches("[data-review-note]")) return;
  const match = matchFromControl(event.target);
  if (match) { match.reviewNote = event.target.value; scheduleSave(); }
};
el("clear").onclick = () => { state.results = []; state.failedFiles = []; state.openIds.clear(); el("retry").hidden = true; render(); el("progress").innerHTML = ""; scheduleSave(); };
el("export").onclick = () => {
  const quote = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';
  const rows = state.results.flatMap(row => row.matches.map((match, roleIndex) => [
    row.name, row.filename, state.roles[roleIndex]?.title, match.score, match.summary,
    match.strengths?.join("；"), match.gaps?.join("；"), match.interview_questions?.join("；"),
    match.criteria?.map(item => item.requirement + "：" + ({met: "满足", unmet: "不符", unknown: "待核实"}[item.status] || "待核实") + (item.evidence ? "（" + item.evidence + "）" : "")).join("；"),
    row.warnings?.join("；"), statusNames[match.reviewStatus], match.reviewNote
  ]));
  const csv = "\ufeff" + [["候选人","文件","岗位","匹配分","摘要","优势","待核实项","面试问题","硬性条件核对","识别提示","人工状态","人工备注"], ...rows].map(row => row.map(quote).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
  link.download = "按岗位筛选结果.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
async function processFiles(files, roles, key, reset) {
  state.running = true;
  el("run").disabled = true;
  el("reset-all").disabled = true;
  el("retry").disabled = true;
  el("retry").hidden = true;
  showError("");
  if (reset) {
    state.roles = roles;
    state.results = [];
    state.openIds.clear();
    render();
    scheduleSave();
  }
  const failedFiles = [];
  const errors = [];
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    el("progress").innerHTML = '<div class="progress">正在分析 ' + (index + 1) + " / " + files.length + "：" + esc(file.name) + "</div>";
    const data = new FormData();
    data.append("roles", JSON.stringify(roles));
    data.append("file", file, file.name);
    try {
      const response = await fetch("/api/analyze", {method: "POST", headers: key ? {"x-deepseek-api-key": key} : {}, body: data});
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "分析失败");
      const matches = body.matches.map(match => ({...match, reviewStatus: "pending", reviewNote: ""}));
      state.results.push({...body, matches, id: state.nextId++});
      render();
      scheduleSave();
    } catch (error) {
      failedFiles.push(file);
      errors.push(file.name + "：" + error.message);
    }
  }
  state.failedFiles = failedFiles;
  scheduleSave();
  if (errors.length) showError(errors.join("；"));
  el("progress").innerHTML = '<div class="progress">本次分析：成功 ' + (files.length - failedFiles.length) + " 份，失败 " + failedFiles.length + " 份。结果已按岗位分别排序。</div>";
  state.running = false;
  el("run").disabled = false;
  el("reset-all").disabled = false;
  el("retry").disabled = false;
  el("retry").hidden = failedFiles.length === 0;
}
el("run").onclick = async () => {
  if (state.running) return;
  const roles = getRoles();
  const key = el("key").value.trim();
  if (roles.some(role => !role.title || !role.requirements)) { showError("请填写每个岗位的名称和要求"); return; }
  if (roles.some(role => role.hardRequirements.length > 8 || role.hardRequirements.some(item => item.length > 200))) {
    showError("每个岗位最多 8 条硬性条件，每条最多 200 字");
    return;
  }
  if (!state.files.length) { showError("请至少上传一份简历"); return; }
  await processFiles([...state.files], roles, key, true);
};
el("retry").onclick = async () => {
  if (state.running || !state.failedFiles.length) return;
  await processFiles([...state.failedFiles], state.roles, el("key").value.trim(), false);
};

el("key").addEventListener("input", () => {
  try { sessionStorage.setItem(keySessionKey, el("key").value); } catch {}
});
async function restoreWorkspace() {
  el("run").disabled = true;
  let savedFromDb = null;
  let fileRows = [];
  try {
    storage.db = await openDatabase();
    const transaction = storage.db.transaction(["meta", "files"], "readonly");
    const done = transactionDone(transaction);
    [savedFromDb, fileRows] = await Promise.all([
      requestValue(transaction.objectStore("meta").get(workspaceKey)),
      requestValue(transaction.objectStore("files").getAll())
    ]);
    await done;
    savedFromDb = savedFromDb?.value || null;
  } catch {
    storage.db = null;
    el("save-status").textContent = "浏览器文件存储不可用";
  }
  let savedFromSession = null;
  try { savedFromSession = JSON.parse(sessionStorage.getItem(workspaceKey) || "null"); } catch {}
  const sessionIsNewer = (savedFromSession?.updatedAt || 0) > (savedFromDb?.updatedAt || 0);
  const saved = (savedFromSession?.updatedAt || 0) >= (savedFromDb?.updatedAt || 0) ? savedFromSession : savedFromDb;
  if (saved) {
    const roles = Array.isArray(saved.draftRoles) ? saved.draftRoles.slice(0, 5) : [];
    for (let index = 1; index < roles.length; index++) el("add-role").click();
    roles.forEach((role, index) => {
      const card = document.querySelectorAll(".role-card")[index];
      card.querySelector(".role-title").value = role.title || "";
      card.querySelector(".role-requirements").value = role.requirements || "";
      card.querySelector(".role-hard-requirements").value = role.hardRequirements || "";
    });
    state.roles = Array.isArray(saved.roles) ? saved.roles.slice(0, 5) : [];
    state.results = (Array.isArray(saved.results) ? saved.results : []).filter(row =>
      Array.isArray(row.matches) && row.matches.length === state.roles.length
    );
    const fileMap = new Map(fileRows.map(row => [row.id, row.file]));
    state.files = (saved.fileIds || []).map(id => fileMap.get(id)).filter(Boolean);
    state.failedFiles = (saved.failedFileIds || []).map(id => fileMap.get(id)).filter(Boolean);
    state.nextId = Math.max(Number(saved.nextId) || 1, ...state.results.map(row => (Number(row.id) || 0) + 1));
    state.openIds = new Set(Array.isArray(saved.openIds) ? saved.openIds : []);
    el("search").value = saved.filters?.search || "";
    el("min-score").value = saved.filters?.minScore || "0";
    el("status-filter").value = saved.filters?.status || "all";
    renderFiles();
    render();
    el("retry").hidden = state.failedFiles.length === 0;
    if (state.results.length) el("progress").innerHTML = '<div class="progress">已从此浏览器恢复 ' + state.results.length + ' 份筛选结果。</div>';
    el("save-status").textContent = storage.db ? "已从此浏览器恢复" : "只恢复了文字与结果，文件需重新选择";
  } else if (storage.db) {
    el("save-status").textContent = "自动保存已开启";
  }
  try { el("key").value = sessionStorage.getItem(keySessionKey) || ""; } catch {}
  storage.restoring = false;
  el("run").disabled = false;
  if (storage.db && saved && sessionIsNewer) void writeSnapshot(saved).catch(() => {});
}
el("reset-all").onclick = async () => {
  if (state.running || !confirm("清空此浏览器保存的岗位、简历、结果、人工备注和当前标签页的 API Key？")) return;
  clearTimeout(storage.timer);
  storage.restoring = true;
  try {
    if (storage.db) {
      const transaction = storage.db.transaction(["meta", "files"], "readwrite");
      transaction.objectStore("meta").clear();
      transaction.objectStore("files").clear();
      await transactionDone(transaction);
    }
    sessionStorage.removeItem(workspaceKey);
    sessionStorage.removeItem(keySessionKey);
    document.querySelectorAll(".role-card").forEach((card, index) => { if (index) card.remove(); });
    document.querySelector(".role-title").value = "";
    document.querySelector(".role-requirements").value = "";
    document.querySelector(".role-hard-requirements").value = "";
    el("key").value = "";
    el("search").value = "";
    el("min-score").value = "0";
    el("status-filter").value = "all";
    state.files = [];
    state.failedFiles = [];
    state.results = [];
    state.roles = [];
    state.openIds.clear();
    state.nextId = 1;
    refreshRoleLabels();
    renderFiles();
    render();
    el("retry").hidden = true;
    el("progress").innerHTML = "";
    showError("");
    el("save-status").textContent = "本地数据已清空";
  } catch {
    showError("清空本地数据失败，请检查浏览器存储设置");
  } finally {
    storage.restoring = false;
  }
};
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden" && !storage.restoring && storage.timer) {
    clearTimeout(storage.timer);
    storage.timer = null;
    void writeSnapshot(snapshot()).catch(() => {});
  }
});
void restoreWorkspace();

