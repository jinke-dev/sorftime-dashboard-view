/* Runtime Metrics, Retries/Escalations, Auto-Worktrees, Incidents, Skills, Memory Search & CI Gates. */
(function () {
  "use strict";
  const S = window.SorftimeOS;
  const { state, $, escapeHtml, safeJson, fmtTime, showToast, setGlobalError, api, openModal, renderStatusBadge } = S;

  let lastGates = null;
  let retryStatusFilter = "";

  function _splitNum(val, suffix = "") {
    if (val === null || val === undefined || val === "" || val === "—") return "—";
    const s = String(val);
    const idx = s.indexOf(".");
    if (idx === -1) return `${escapeHtml(s)}${suffix ? `<span class="num-dec">${escapeHtml(suffix)}</span>` : ""}`;
    return `${escapeHtml(s.slice(0, idx))}<span class="num-dec">${escapeHtml(s.slice(idx))}${escapeHtml(suffix)}</span>`;
  }

  function _fmtPctParts(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    const fixed = (v <= 1 ? v * 100 : v).toFixed(1);
    return _splitNum(fixed, "%");
  }

  function _fmtCostParts(v) {
    const num = Number(v || 0);
    const fixed = Number.isFinite(num) ? num.toFixed(4) : "0.0000";
    const idx = fixed.indexOf(".");
    return `$${escapeHtml(fixed.slice(0, idx))}<span class="num-dec">${escapeHtml(fixed.slice(idx))}</span>`;
  }

  function _dotHtml(kind) {
    return `<span class="dot dot-${kind}" aria-hidden="true"></span>`;
  }

  function _thinBar(pct, tone = "sage") {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0)).toFixed(1);
    const cls = tone === "amber" ? "bar-fill bar-fill-amber"
      : (tone === "slate" ? "bar-fill bar-fill-slate"
        : (tone === "brand" ? "bar-fill bar-fill-brand" : "bar-fill bar-fill-sage"));
    const style = tone === "red" ? `width:${clamped}%;background:#B83B32;` : `width:${clamped}%;`;
    return `<div class="bar-track" style="height:3px;margin-top:6px;"><div class="${cls}" style="${style}"></div></div>`;
  }

  function _renderVersionTags(mapObj, emptyText) {
    const entries = Object.entries(mapObj || {});
    if (!entries.length) return `<span class="badge badge-slate">${escapeHtml(emptyText)}</span>`;
    const total = entries.reduce((acc, [, c]) => acc + Number(c || 0), 0) || 1;
    return entries.map(([k, cnt]) => {
      const share = ((Number(cnt || 0) / total) * 100).toFixed(0);
      return `<span class="badge badge-slate mono" title="占比 ${escapeHtml(share)}%">${escapeHtml(k)} · ${escapeHtml(cnt)}</span>`;
    }).join(" ");
  }

  async function loadRuntimePanel() {
    const [metrics, incData, skillData] = await Promise.all([
      api("/api/metrics/runtime"),
      api("/api/incidents?limit=50"),
      api("/api/skills"),
    ]);
    state.runtimeMetrics = metrics;
    state.incidents = incData.items || [];
    state.skills = skillData.items || [];
    renderRuntimePanel();
  }

  function renderRuntimePanel() {
    const box = $("subtab-runtime");
    if (!box) return;
    const m = state.runtimeMetrics || {};
    const tok = m.token_totals || {};
    const evEntries = Object.entries(m.event_counts || {});
    const incidents = state.incidents || [];
    const skills = state.skills || [];
    const escCount = Number(m.escalated_retries || 0);
    const openInc = Number(m.open_incidents || 0);
    const passRate = typeof m.pass_rate === "number" ? (m.pass_rate <= 1 ? m.pass_rate * 100 : m.pass_rate) : 0;

    const callout = (escCount > 0 || openInc > 0)
      ? `<div class="callout-amber alert-escalated" role="alert" style="margin-bottom:14px;">
          ${escCount > 0 ? `<strong>存在 ${escapeHtml(escCount)} 条已升级交付重试！</strong> ` : ""}
          ${openInc > 0 ? `当前共有 <strong>${escapeHtml(openInc)}</strong> 条未处理运行时事件。` : ""}
          ${escCount > 0 ? `请切换至「重试与工作树」子标签核查并人工处理。` : ""}
        </div>`
      : "";

    box.innerHTML = `${callout}
      <div class="toolbar">
        <span class="inline-row" style="gap:6px;font-size:12px;color:#5E5D57;">
          ${_dotHtml(openInc === 0 && escCount === 0 ? "green" : "amber")}
          <span>SQLite 实时观测 · ${escapeHtml(fmtTime(m.generated_at))}</span>
        </span>
        <div class="toolbar-spacer"></div>
        <button class="btn btn-secondary btn-sm" id="btn-open-agent-run" type="button">运行智能体 (Dry-Run)</button>
        <button class="btn btn-primary btn-sm" id="btn-refresh-runtime" type="button">刷新指标</button>
      </div>
      <div class="gauge-grid">
        <div class="gauge-card ${passRate >= 95 ? "pass" : ""}">
          <div class="kpi-label">运行通过率</div>
          <div class="kpi-val mono" style="font-weight:400;">${_fmtPctParts(m.pass_rate)}</div>
          <div class="kpi-sub">总运行 ${escapeHtml(m.runs_total ?? 0)}</div>
          ${_thinBar(passRate, passRate >= 95 ? "sage" : "amber")}
        </div>
        <div class="gauge-card">
          <div class="kpi-label">p95 延迟</div>
          <div class="kpi-val mono" style="font-weight:400;">${_splitNum(m.p95_latency_ms ?? 0, " ms")}</div>
          <div class="kpi-sub">样本 ${escapeHtml(m.latency_samples ?? 0)}</div>
        </div>
        <div class="gauge-card">
          <div class="kpi-label">累计 Tokens</div>
          <div class="kpi-val mono" style="font-weight:400;">${escapeHtml(tok.total_tokens ?? 0)}</div>
          <div class="kpi-sub">入 ${escapeHtml(tok.prompt_tokens ?? 0)} · 出 ${escapeHtml(tok.completion_tokens ?? 0)}</div>
        </div>
        <div class="gauge-card">
          <div class="kpi-label">累计成本</div>
          <div class="kpi-val mono" style="font-weight:400;">${_fmtCostParts(m.cost_usd_total)}</div>
          <div class="kpi-sub">去重口径 USD</div>
        </div>
        <div class="gauge-card ${openInc === 0 && escCount === 0 ? "pass" : "fail"}">
          <div class="kpi-label">告警 / 待重试</div>
          <div class="kpi-val mono" style="font-weight:400;">${escapeHtml(openInc)}<span class="num-dec"> / ${escapeHtml(m.pending_retries ?? 0)}</span></div>
          <div class="kpi-sub">已升级 ${escapeHtml(escCount)}</div>
        </div>
      </div>
      <div class="section-block">
        <div class="section-head">
          <h2>版本分布</h2>
          <span class="section-meta">Model · Prompt · Tool</span>
        </div>
        <div class="version-strip" style="padding:12px 0;border-top:1px solid #E5E4DF;border-bottom:1px solid #E5E4DF;">
          <div class="inline-row"><span class="section-meta" style="min-width:60px;">Model</span>${_renderVersionTags(m.model_versions, "暂无")}</div>
          <div class="inline-row"><span class="section-meta" style="min-width:60px;">Prompt</span>${_renderVersionTags(m.prompt_versions, "暂无")}</div>
          <div class="inline-row"><span class="section-meta" style="min-width:60px;">Tool</span>${_renderVersionTags(m.tool_versions, "暂无")}</div>
        </div>
      </div>
      <div class="section-block">
        <div class="section-head">
          <h2>14 类 Trace 事件计数</h2>
          <span class="section-meta">总事件类别 ${escapeHtml(evEntries.length)}</span>
        </div>
        <div class="event-chip-grid">${evEntries.map(([k, v]) => `<div class="event-chip"><span class="mono" style="color:#5E5D57;">${escapeHtml(k)}</span><span class="mono" style="font-weight:400;color:#181816;">${escapeHtml(v)}</span></div>`).join("")}</div>
      </div>
      <div class="section-block">
        <div class="section-head">
          <h2>运行时事件与升级告警（${escapeHtml(incidents.length)}）</h2>
          <span class="section-meta">${openInc > 0 ? `${escapeHtml(openInc)} 条待处理` : "当前无未关闭告警"}</span>
        </div>
        <div class="table-wrap">${incidents.length
          ? `<table class="ramp-table data-table"><thead><tr><th>时间</th><th>级别</th><th>分类</th><th>来源</th><th>摘要</th><th>状态</th></tr></thead><tbody>
            ${incidents.map((inc) => `<tr class="${inc.status === "open" ? "row-escalated" : ""}">
              <td class="mono" style="font-size:12px;color:#5E5D57;">${escapeHtml(fmtTime(inc.created_at))}</td>
              <td><span class="badge ${inc.severity === "error" ? "badge-red" : "badge-amber"}">${escapeHtml(inc.severity)}</span></td>
              <td class="mono" style="font-size:12px;">${escapeHtml(inc.category)}</td>
              <td class="mono" style="font-size:12px;color:#5E5D57;">${escapeHtml(inc.source)}</td>
              <td>${escapeHtml(inc.summary)}</td>
              <td>${renderStatusBadge(inc.status)}</td>
            </tr>`).join("")}</tbody></table>`
          : `<div class="empty-state"><p class="empty-title">暂无运行时事件</p></div>`}</div>
      </div>
      <div class="section-block">
        <div class="section-head">
          <h2>已发现技能（3-Stage Disclosure）</h2>
          <span class="section-meta">${escapeHtml(skills.length)} 项</span>
        </div>
        <div class="table-wrap">${skills.length
          ? `<table class="ramp-table data-table"><thead><tr><th>技能名</th><th>描述</th><th>目录路径</th></tr></thead><tbody>
            ${skills.map((sk) => `<tr>
              <td class="mono" style="font-weight:500;">${escapeHtml(sk.name)}</td>
              <td style="color:#5E5D57;">${escapeHtml(sk.description || "—")}</td>
              <td class="mono" style="font-size:11px;color:#8A8982;">${escapeHtml(sk.path)}</td>
            </tr>`).join("")}</tbody></table>`
          : `<div class="empty-state"><p class="empty-title">未发现技能目录</p></div>`}</div>
      </div>`;

    $("btn-refresh-runtime").addEventListener("click", () => loadRuntimePanel().catch((e) => setGlobalError(e.message)));
    $("btn-open-agent-run").addEventListener("click", openAgentRunModal);
  }

  function openAgentRunModal() {
    openModal(
      "运行协调器智能体 (Dry-Run 默认)",
      `<div class="form-grid">
        <div class="form-row"><label for="agent-task-input">任务描述</label><textarea class="textarea" id="agent-task-input" placeholder="例如：检查 GEO watchdog 状态"></textarea></div>
        <div class="form-row"><label for="agent-proj-input">目标项目（可选）</label><input class="input mono" id="agent-proj-input" placeholder="geo / viral / wechat_official"></div>
        <div class="form-row"><label for="agent-uid-input">User ID</label><input class="input mono" id="agent-uid-input" value="local_ui"></div>
      </div>`,
      `<button class="btn btn-secondary btn-sm" type="button" data-close-modal="1">取消</button><button class="btn btn-primary btn-sm" type="button" id="btn-submit-agent-run">执行（预演）</button>`
    );
    $("btn-submit-agent-run").addEventListener("click", async () => {
      const task = $("agent-task-input").value.trim();
      if (!task) { showToast("请输入任务描述", "warn"); return; }
      try {
        const res = await api("/api/agent/run", {
          method: "POST",
          body: {
            task,
            project_id: $("agent-proj-input").value.trim() || undefined,
            user_id: $("agent-uid-input").value.trim() || "local_ui",
            dry_run: true,
          },
        });
        openModal("智能体执行结果", `<pre class="json-box">${escapeHtml(safeJson(res))}</pre>`);
      } catch (err) {
        showToast(err.message, "err");
      }
    });
  }

  async function loadRetriesPanel() {
    const qs = retryStatusFilter ? `?status=${encodeURIComponent(retryStatusFilter)}` : "";
    const [rData, wData] = await Promise.all([api(`/api/retries${qs}`), api("/api/worktrees?limit=100")]);
    state.retries = rData.items || [];
    state.worktrees = wData.items || [];
    renderRetriesPanel();
  }

  function renderRetriesPanel() {
    const box = $("subtab-retries");
    if (!box) return;
    const retries = state.retries || [];
    const wts = state.worktrees || [];
    const escalated = retries.filter((r) => r.status === "escalated");

    box.innerHTML = `${escalated.length ? `<div class="callout-amber alert-escalated" role="alert" style="margin-bottom:14px;"><strong>升级告警：</strong> 共有 ${escapeHtml(escalated.length)} 条渠道交付在重试 2 次（共 3 次尝试）后仍失败或命中永久错误，已停止自动重试，等待人工处理。</div>` : ""}
      <div class="section-block">
        <div class="section-head">
          <h2>全渠道交付重试队列（15 分钟 / 最多重试 2 次）</h2>
          <div class="inline-row">
            <select class="select" id="retry-status-filter" style="width:150px;">
              <option value="" ${retryStatusFilter === "" ? "selected" : ""}>全部状态</option>
              <option value="pending" ${retryStatusFilter === "pending" ? "selected" : ""}>待重试</option>
              <option value="escalated" ${retryStatusFilter === "escalated" ? "selected" : ""}>已升级</option>
              <option value="already_delivered" ${retryStatusFilter === "already_delivered" ? "selected" : ""}>已送达跳过</option>
              <option value="succeeded" ${retryStatusFilter === "succeeded" ? "selected" : ""}>已成功</option>
              <option value="cancelled" ${retryStatusFilter === "cancelled" ? "selected" : ""}>已取消</option>
            </select>
            <button class="btn btn-secondary btn-sm" id="btn-reload-retries" type="button">刷新队列</button>
          </div>
        </div>
        <div class="table-wrap">${retries.length
          ? `<table class="ramp-table data-table"><thead><tr><th>渠道 / 动作</th><th>幂等键</th><th>状态</th><th style="width:118px;">尝试进度</th><th>下次重试</th><th>最近错误</th><th style="text-align:right;">操作</th></tr></thead><tbody>
            ${retries.map((r) => {
              const totalAttempts = Number(r.attempt_count || 0);
              const maxTotal = Math.max(1, Number(r.max_retries ?? 2) + 1);
              const pct = Math.min(100, (totalAttempts / maxTotal) * 100);
              const barTone = r.status === "escalated" ? "red"
                : (r.status === "succeeded" || r.status === "already_delivered" ? "sage"
                  : (r.status === "cancelled" ? "slate" : "amber"));
              const actionable = r.status === "pending" || r.status === "failed";
              return `<tr class="${r.status === "escalated" ? "row-escalated" : ""}">
                <td class="mono"><span style="font-weight:500;">${escapeHtml(r.project_id)}</span><div style="font-size:11px;color:#8A8982;">${escapeHtml(r.action)}</div></td>
                <td class="mono" style="font-size:11px;color:#5E5D57;max-width:190px;word-break:break-all;">${escapeHtml(r.idempotency_key)}</td>
                <td>${renderStatusBadge(r.status)}</td>
                <td><div class="mono" style="font-size:12px;">${escapeHtml(totalAttempts)}<span class="num-dec"> / ${escapeHtml(maxTotal)}</span></div>${_thinBar(pct, barTone)}</td>
                <td class="mono" style="font-size:12px;color:#5E5D57;">${escapeHtml(fmtTime(r.next_attempt_at))}</td>
                <td style="font-size:12px;color:#5E5D57;max-width:220px;word-break:break-word;">${escapeHtml(r.last_error || "—")}</td>
                <td style="text-align:right;white-space:nowrap;">${actionable
                  ? `<button class="btn btn-primary btn-sm" type="button" data-retry-now="${escapeHtml(r.retry_id)}">立即重试</button> <button class="btn btn-danger-outline btn-sm" type="button" data-retry-cancel="${escapeHtml(r.retry_id)}">取消</button>`
                  : `<span class="badge badge-slate">终态</span>`}</td>
              </tr>`;
            }).join("")}</tbody></table>`
          : `<div class="empty-state"><p class="empty-title">重试队列为空</p></div>`}</div>
      </div>

      <div class="section-block">
        <div class="section-head">
          <h2>多任务自动 Worktree 派发（任务数 &gt; 1 默认开启独立分支）</h2>
          <button class="btn btn-secondary btn-sm" id="btn-dispatch-wt" type="button">派发任务</button>
        </div>
        <div style="padding:12px 0;margin-bottom:12px;border-top:1px solid #E5E4DF;border-bottom:1px solid #E5E4DF;">
          <div class="form-row">
            <label for="wt-tasks-input" style="font-size:12px;color:#5E5D57;">任务列表（每行一个任务标题，超过 1 行自动启用 <code>auto_worktree=true</code>）</label>
            <textarea class="textarea mono" id="wt-tasks-input" placeholder="优化公众号配图审核&#10;修复小红书封面字号"></textarea>
          </div>
          <div class="inline-row" style="margin-top:8px;">
            <label class="inline-row" style="font-size:12.5px;color:#5E5D57;"><input type="checkbox" id="wt-dry-run" checked> 仅预演（Dry-Run）</label>
            <span class="badge badge-slate" id="wt-auto-hint">单任务：按默认规则</span>
          </div>
        </div>
        <div class="table-wrap">${wts.length
          ? `<table class="ramp-table data-table"><thead><tr><th>Task / Batch</th><th>分支</th><th>后端</th><th>自动隔离</th><th>状态</th><th>路径</th></tr></thead><tbody>
            ${wts.map((w) => `<tr>
              <td class="mono"><span style="font-weight:500;">${escapeHtml(w.task_id)}</span><div style="font-size:11px;color:#8A8982;">${escapeHtml(w.batch_id)}</div></td>
              <td class="mono" style="font-size:12px;">${escapeHtml(w.branch_name)}</td>
              <td><span class="badge badge-slate mono">${escapeHtml(w.backend)}</span></td>
              <td>${w.auto_worktree ? `<span class="badge badge-green">已隔离</span>` : `<span class="badge badge-slate">否</span>`}</td>
              <td>${renderStatusBadge(w.status)}</td>
              <td class="mono" style="font-size:11px;color:#8A8982;word-break:break-all;">${escapeHtml(w.worktree_path)}</td>
            </tr>`).join("")}</tbody></table>`
          : `<div class="empty-state"><p class="empty-title">暂无 Worktree 派发记录</p></div>`}</div>
      </div>`;

    $("retry-status-filter").addEventListener("change", (e) => {
      retryStatusFilter = e.target.value;
      loadRetriesPanel().catch((err) => setGlobalError(err.message));
    });
    $("btn-reload-retries").addEventListener("click", () => loadRetriesPanel().catch((err) => setGlobalError(err.message)));
    box.querySelectorAll("[data-retry-now]").forEach((btn) => btn.addEventListener("click", async () => {
      try {
        const res = await api(`/api/retries/${encodeURIComponent(btn.dataset.retryNow)}/retry-now`, { method: "POST", body: {} });
        showToast(`重试结果：${res.outcome || (res.ok ? "ok" : "failed")}`, res.ok ? "ok" : "warn");
        await loadRetriesPanel();
      } catch (err) {
        showToast(err.message, "err");
      }
    }));
    box.querySelectorAll("[data-retry-cancel]").forEach((btn) => btn.addEventListener("click", async () => {
      try {
        await api(`/api/retries/${encodeURIComponent(btn.dataset.retryCancel)}/cancel`, { method: "POST", body: { reason: "cancelled_from_ui" } });
        showToast("已取消重试任务", "ok");
        await loadRetriesPanel();
      } catch (err) {
        showToast(err.message, "err");
      }
    }));

    const wtInput = $("wt-tasks-input");
    const wtHint = $("wt-auto-hint");
    wtInput.addEventListener("input", () => {
      const cnt = wtInput.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).length;
      wtHint.textContent = cnt > 1 ? `${cnt} 个任务：auto_worktree 默认开启` : (cnt === 1 ? "1 个任务：默认同目录执行" : "请输入至少 1 个任务");
      wtHint.className = `badge ${cnt > 1 ? "badge-green" : "badge-slate"}`;
    });
    $("btn-dispatch-wt").addEventListener("click", async () => {
      const lines = wtInput.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!lines.length) { showToast("请输入至少 1 个任务", "warn"); return; }
      const tasks = lines.map((title, i) => ({ task_id: `ui-${Date.now()}-${i + 1}`, title }));
      try {
        const res = await api("/api/worktrees/dispatch", { method: "POST", body: { tasks, dry_run: $("wt-dry-run").checked } });
        showToast(`已派发 ${res.dispatches?.length || 0} 个任务 (auto_worktree=${res.auto_worktree})`, "ok");
        wtInput.value = "";
        await loadRetriesPanel();
      } catch (err) {
        showToast(err.message, "err");
      }
    });
  }

  function mountMemorySearch() {
    const box = $("subtab-memory");
    if (!box || $("mem-search-wrap")) return;
    const wrap = document.createElement("div");
    wrap.id = "mem-search-wrap";
    wrap.className = "section-block";
    wrap.innerHTML = `<div style="padding-bottom:14px;border-bottom:1px solid #E5E4DF;">
      <div class="inline-row">
        <input class="input" id="mem-search-q" placeholder="语义记忆检索（支持中英文 TF-IDF 相似度）" style="flex:1;min-width:220px;">
        <input class="input mono" id="mem-search-uid" value="default" placeholder="user_id" style="width:120px;">
        <input class="input mono" id="mem-search-k" type="number" min="1" max="20" value="5" style="width:76px;">
        <button class="btn btn-secondary btn-sm" id="btn-mem-search" type="button">检索记忆</button>
      </div>
      <div id="mem-search-results" style="margin-top:10px;"></div>
    </div>`;
    box.prepend(wrap);

    const runSearch = async () => {
      const q = $("mem-search-q").value.trim();
      const uid = $("mem-search-uid").value.trim() || "default";
      const k = Number($("mem-search-k").value || 5);
      const out = $("mem-search-results");
      if (!q) { out.innerHTML = ""; return; }
      try {
        const res = await api(`/api/memory/search?q=${encodeURIComponent(q)}&user_id=${encodeURIComponent(uid)}&top_k=${encodeURIComponent(k)}`);
        const items = res.items || [];
        out.innerHTML = items.length
          ? `<div class="table-wrap"><table class="ramp-table data-table"><thead><tr><th>陈述</th><th>相似度</th><th>置信度</th><th>来源</th><th>TTL</th></tr></thead><tbody>
            ${items.map((it) => `<tr>
              <td>${escapeHtml(it.statement)}</td>
              <td class="mono" style="font-size:12px;">${escapeHtml(Number(it.score ?? it.similarity ?? 0).toFixed(3))}</td>
              <td class="mono" style="font-size:12px;">${escapeHtml(it.confidence)}</td>
              <td class="mono" style="font-size:12px;color:#5E5D57;">${escapeHtml(it.provenance || "—")}</td>
              <td class="mono" style="font-size:12px;color:#5E5D57;">${escapeHtml(it.ttl_days ?? it.expires_at ?? "永久")}</td>
            </tr>`).join("")}</tbody></table></div>`
          : `<div class="empty-sub">未检索到匹配记忆</div>`;
      } catch (err) {
        out.innerHTML = `<span class="badge badge-red">${escapeHtml(err.message)}</span>`;
      }
    };

    $("btn-mem-search").addEventListener("click", runSearch);
    $("mem-search-q").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); runSearch(); }
    });
  }

  function _renderGateResults(container) {
    if (!container) return;
    if (!lastGates) {
      container.innerHTML = `<div class="empty-sub">点击「运行 9 阶 CI 门禁」执行确定性静态、安全、防作弊与评估检查。</div>`;
      return;
    }
    const stages = lastGates.stages || [];
    const diags = lastGates.diagnostics || [];
    const passedStages = Number(lastGates.summary?.passed_stages ?? 0);
    const totalStages = Number(lastGates.summary?.total_stages ?? 0);
    const blocking = Number(lastGates.summary?.blocking_diagnostics ?? 0);
    container.innerHTML = `
      <div class="inline-row" style="margin-bottom:10px;">
        ${renderStatusBadge(lastGates.passed ? "pass" : "fail")}
        <span class="mono" style="font-size:12px;color:#5E5D57;">阶段 ${escapeHtml(passedStages)}/${escapeHtml(totalStages)} · 阻断项 ${escapeHtml(blocking)}</span>
      </div>
      <div class="event-chip-grid" style="margin-bottom:12px;">
        ${stages.map((st) => `<div class="event-chip ${st.passed ? "chip-pass" : "chip-fail"}"><span class="mono">${escapeHtml(st.stage)}</span><span class="mono">${st.passed ? "PASS" : "FAIL"}</span></div>`).join("")}
      </div>
      ${diags.length
        ? `<div class="table-wrap"><table class="ramp-table data-table"><thead><tr><th>Rule ID</th><th>File</th><th>Line</th><th>Assertion</th></tr></thead><tbody>
          ${diags.map((d) => `<tr class="row-escalated"><td class="mono" style="font-weight:500;">${escapeHtml(d.rule_id)}</td><td class="mono" style="font-size:12px;">${escapeHtml(d.file)}</td><td class="mono" style="font-size:12px;">${escapeHtml(d.line)}</td><td style="font-size:12px;color:#5E5D57;">${escapeHtml(d.assertion)}</td></tr>`).join("")}
        </tbody></table></div>`
        : `<div class="callout-ok" style="display:inline-flex;align-items:center;gap:6px;padding:6px 10px;font-size:12px;">${_dotHtml("green")}<span>零诊断违规</span></div>`}`;
  }

  function mountGateRunner() {
    const box = $("subtab-evals");
    if (!box || $("ci-gates-wrap")) return;
    const wrap = document.createElement("div");
    wrap.id = "ci-gates-wrap";
    wrap.className = "section-block";
    wrap.innerHTML = `<div style="padding-bottom:16px;margin-bottom:16px;border-bottom:1px solid #E5E4DF;">
      <div class="section-head" style="margin-bottom:10px;">
        <h2>9 阶确定性 CI 门禁（Handbook Sec 11）</h2>
        <button class="btn btn-secondary btn-sm" id="btn-run-ci-gates" type="button">运行 9 阶 CI 门禁</button>
      </div>
      <div id="ci-gates-results"></div>
    </div>`;
    box.prepend(wrap);
    _renderGateResults($("ci-gates-results"));
    $("btn-run-ci-gates").addEventListener("click", async () => {
      const btn = $("btn-run-ci-gates");
      btn.disabled = true;
      btn.textContent = "检查运行中...";
      try {
        lastGates = await api("/api/gates/run", { method: "POST", body: {} });
        showToast("CI 门禁全部通过", "ok");
      } catch (err) {
        if (err.payload && err.payload.stages) {
          lastGates = err.payload;
          showToast("CI 门禁发现阻断项", "warn");
        } else {
          showToast(err.message, "err");
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "运行 9 阶 CI 门禁";
        _renderGateResults($("ci-gates-results"));
      }
    });
  }

  Object.assign(S, { loadRuntimePanel, loadRetriesPanel, mountMemorySearch, mountGateRunner, openAgentRunModal });
})();
