/* Core state, CSRF client, Ramp slide-over drawer, tab router, and Matrix overview view. */
(function () {
  "use strict";

  const state = {
    csrfToken: "",
    killSwitch: false,
    activeTab: "matrix",
    activeSubtab: "traces",
    matrix: null,
    matrixGroup: "all",
    geo: null,
    geoView: "cited",
    geoSearch: "",
    seo: null,
    seoView: "notes",
    seoPlatform: "all",
    seoSearch: "",
    wechat: null,
    wechatView: "drafts",
    wechatDay: "",
    wechatSlot: "",
    wechatPreviewMode: "phone",
    approvalStatus: "all",
    approvalSource: "",
    selectedApprovalId: null,
    approvals: [],
    previewMode: "phone",
    overview: null,
    schedules: [],
    runs: [],
    traces: [],
    traceRunFilter: "",
    memory: { facts: [], semantic: [] },
    handoffs: [],
    evals: null,
    daemon: {},
    counts: {},
  };

  let modalKeyHandler = null;
  let modalCloseHandler = null;
  let prefetchStarted = false;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(val) {
    if (val === null || val === undefined) return "";
    return String(val)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(raw) {
    if (!raw) return "";
    const s = String(raw).trim();
    if (s.startsWith("/api/")) return s;
    if (window.__SORFTIME_SHOWCASE__ && (s.startsWith("data:image/") || s.startsWith("blob:"))) return s;
    try {
      const u = new URL(s);
      if (u.protocol === "http:" || u.protocol === "https:") return s;
    } catch {
      return "";
    }
    return "";
  }

  function safeJson(obj) {
    try {
      return JSON.stringify(obj ?? {}, null, 2);
    } catch {
      return String(obj);
    }
  }

  function fmtTime(iso) {
    if (!iso) return "—";
    return String(iso).replace("T", " ").replace(/\+00:00|Z$/, "").slice(0, 19);
  }

  function fmtNum(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return "—";
    return Math.round(n).toLocaleString("zh-CN");
  }

  function fmtNumDec(val, digits = 1, suffix = "") {
    const n = Number(val);
    if (!Number.isFinite(n)) return "—";
    const fixed = n.toFixed(digits);
    const parts = fixed.split(".");
    const intPart = Number(parts[0]).toLocaleString("zh-CN");
    const decPart = parts[1] !== undefined ? `.${parts[1]}` : "";
    return `${intPart}<span class="num-dec">${escapeHtml(decPart + suffix)}</span>`;
  }

  function fmtPctDec(val, digits = 1) {
    return fmtNumDec(val, digits, "%");
  }

  function monogram(name) {
    const s = String(name || "").trim();
    if (!s) return "S";
    const chars = Array.from(s.replace(/^[@#]/, ""));
    return chars.slice(0, /[A-Za-z0-9]/.test(chars[0]) ? 2 : 1).join("").toUpperCase();
  }

  function bindImgFallbacks(root) {
    if (!root) return;
    root.querySelectorAll("img[data-fallback]").forEach((img) => {
      if (img.dataset.fbBound === "1") return;
      img.dataset.fbBound = "1";
      img.addEventListener("error", () => {
        const mode = img.dataset.fallback;
        if (mode === "hide") {
          img.classList.add("hidden");
          const next = img.nextElementSibling;
          if (next && next.dataset.fallbackSlot === "1") next.classList.remove("hidden");
          return;
        }
        const span = document.createElement("span");
        span.className = img.dataset.fbClass || "avatar-sm avatar-mono";
        span.textContent = mode || "S";
        img.replaceWith(span);
      });
    });
  }

  function showToast(msg, kind = "info") {
    const stack = $("toast-stack");
    if (!stack) return;
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = msg;
    stack.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }

  function setGlobalError(msg) {
    const box = $("global-error");
    if (!box) return;
    if (!msg) {
      box.classList.add("hidden");
      box.innerHTML = "";
      return;
    }
    box.classList.remove("hidden");
    box.innerHTML = `<span>${escapeHtml(msg)}</span><button class="btn btn-sm btn-ghost" type="button" id="btn-dismiss-err">关闭</button>`;
    const btn = $("btn-dismiss-err");
    if (btn) btn.addEventListener("click", () => setGlobalError(""));
  }

  async function api(path, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = Object.assign({}, options.headers || {});
    if (method !== "GET" && method !== "HEAD") {
      headers["X-CSRF-Token"] = state.csrfToken;
      if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
      }
    }
    const resp = await fetch(path, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "same-origin",
    });
    const text = await resp.text();
    let data = {};
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }
    if (!resp.ok) {
      const detail = data.error || data.reason || text || `HTTP ${resp.status}`;
      const err = new Error(`HTTP ${resp.status}: ${detail}`);
      err.status = resp.status;
      err.payload = data;
      throw err;
    }
    return data;
  }

  function openModal(title, bodyHtml, footHtml = "", opts = {}) {
    const card = $("modal-card");
    const backdrop = $("modal-backdrop");
    if (!card || !backdrop) return;
    modalKeyHandler = typeof opts.onKeyDown === "function" ? opts.onKeyDown : null;
    modalCloseHandler = typeof opts.onClose === "function" ? opts.onClose : null;
    card.classList.toggle("wide", Boolean(opts.wide));
    $("modal-title").textContent = title || "";
    $("modal-body").innerHTML = bodyHtml || "";
    $("modal-foot").innerHTML =
      footHtml || `<button class="btn btn-secondary btn-sm" type="button" data-close-modal="1">关闭</button>`;
    backdrop.classList.remove("hidden");
    $("modal-foot")
      .querySelectorAll("[data-close-modal]")
      .forEach((b) => b.addEventListener("click", closeModal));
    bindImgFallbacks($("modal-body"));
    const focusEl = $("modal-body").querySelector("[data-autofocus]");
    if (focusEl) setTimeout(() => focusEl.focus(), 20);
  }

  function closeModal() {
    const card = $("modal-card");
    const backdrop = $("modal-backdrop");
    const onClose = modalCloseHandler;
    modalKeyHandler = null;
    modalCloseHandler = null;
    if (card) card.classList.remove("wide");
    if (backdrop) backdrop.classList.add("hidden");
    if ($("modal-body")) $("modal-body").innerHTML = "";
    if ($("modal-foot")) $("modal-foot").innerHTML = "";
    if (onClose) onClose();
  }

  function renderStatusBadge(status) {
    const key = String(status || "").toLowerCase();
    const map = {
      ok: ["badge-green", "运行正常"],
      healthy: ["badge-green", "健康"],
      online: ["badge-green", "在线"],
      ready: ["badge-green", "已就绪"],
      pass: ["badge-green", "通过"],
      passed: ["badge-green", "通过"],
      clean: ["badge-green", "通过"],
      unique: ["badge-green", "话题唯一"],
      approved: ["badge-green", "已放行"],
      published: ["badge-green", "已发布"],
      submitted: ["badge-green", "已提交"],
      completed: ["badge-green", "已完成"],
      succeeded: ["badge-green", "已成功"],
      already_delivered: ["badge-brand", "已送达跳过"],
      waiting_approval: ["badge-blue", "自动直推中"],
      pending: ["badge-blue", "待重试"],
      warn: ["badge-amber", "需关注"],
      warning: ["badge-amber", "告警"],
      similar: ["badge-amber", "话题相似"],
      duplicate: ["badge-amber", "疑似重复"],
      uncertain: ["badge-amber", "待核查"],
      revise: ["badge-amber", "返工中"],
      rejected: ["badge-red", "已打回重写"],
      fail: ["badge-red", "未通过"],
      failed: ["badge-red", "失败"],
      blocked: ["badge-red", "已拦截"],
      error: ["badge-red", "异常"],
      escalated: ["badge-red", "已升级"],
      cancelled: ["badge-slate", "已取消"],
      offline: ["badge-slate", "离线"],
      frozen: ["badge-red", "已冻结"],
      locked: ["badge-red", "已锁定"],
    };
    const [cls, label] = map[key] || ["badge-slate", status || "未知"];
    return `<span class="badge ${cls}">${escapeHtml(label)}</span>`;
  }

  function badgeFromObj(obj, labelPrefix) {
    if (!obj || Object.keys(obj).length === 0) {
      return `<span class="badge badge-slate">${escapeHtml(labelPrefix)}：未提供</span>`;
    }
    const v = String(
      obj.verdict || obj.status || (obj.passed === true ? "pass" : obj.passed === false ? "fail" : "")
    ).toLowerCase();
    if (["pass", "passed", "ok", "approved", "clean"].includes(v)) {
      return `<span class="badge badge-green">${escapeHtml(labelPrefix)}：通过</span>`;
    }
    if (["fail", "failed", "blocked", "error", "reject"].includes(v)) {
      return `<span class="badge badge-red">${escapeHtml(labelPrefix)}：未过</span>`;
    }
    return `<span class="badge badge-amber">${escapeHtml(labelPrefix)}：${escapeHtml(v || "待查")}</span>`;
  }

  function sourceLabel(src) {
    if (src === "wechat_official") return "官方号";
    if (src === "wechat_hatcher") return "孵化器号";
    return src || "未知来源";
  }

  function platformBadge(plat) {
    const p = String(plat || "").trim();
    const low = p.toLowerCase();
    if (p.includes("小红书") || low === "xhs" || low === "xiaohongshu") {
      return `<span class="badge badge-red">${escapeHtml(p || "小红书")}</span>`;
    }
    if (p.includes("抖音") || low === "dy" || low === "douyin") {
      return `<span class="badge badge-slate">${escapeHtml(p || "抖音")}</span>`;
    }
    if (p.includes("微信") || p.includes("公众号") || low === "wechat" || low === "wx") {
      return `<span class="badge badge-brand">${escapeHtml(p || "公众号")}</span>`;
    }
    if (["知乎", "头条号", "百家号", "搜狐号", "网易号", "CSDN", "企鹅号"].some((k) => p.includes(k))) {
      return `<span class="badge badge-blue">${escapeHtml(p)}</span>`;
    }
    return `<span class="badge badge-slate">${escapeHtml(p || "其他")}</span>`;
  }

  function groupLabel(g) {
    const map = { geo: "GEO 矩阵", seo: "SEO 矩阵", wechat: "公众号", other: "其他" };
    return map[g] || g || "其他";
  }

  function updateSidebarBadges() {
    const mTotal = state.matrix?.summary?.total_accounts;
    if ($("nav-matrix-badge") && mTotal !== undefined) {
      $("nav-matrix-badge").textContent = String(mTotal);
    }
    const gCited = state.geo?.summary?.our_cited_articles;
    if ($("nav-geo-badge") && gCited !== undefined) {
      $("nav-geo-badge").textContent = String(gCited);
    }
    const sNotes = Array.isArray(state.seo?.notes) ? state.seo.notes.length : undefined;
    if ($("nav-seo-badge") && sNotes !== undefined) {
      $("nav-seo-badge").textContent = String(sNotes);
    }
    const wxLatest = state.wechat?.batches?.[0]?.articles?.length;
    const waitCnt = state.counts?.waiting_approvals ?? 0;
    if ($("waiting-count")) $("waiting-count").textContent = String(waitCnt);
    if ($("tab-waiting-badge")) {
      $("tab-waiting-badge").textContent = String(wxLatest !== undefined ? wxLatest : waitCnt);
    }
    const schedCnt = state.coreSchedCount ?? state.counts?.schedules_enabled;
    if ($("tab-sched-badge") && schedCnt !== undefined) {
      $("tab-sched-badge").textContent = String(schedCnt);
    }
  }

  function updateHeader() {
    const daemon = state.daemon || {};
    const fresh = Boolean(daemon.running || daemon.heartbeat_fresh);
    if ($("daemon-dot")) $("daemon-dot").className = `dot ${fresh ? "dot-green" : "dot-amber"}`;
    if ($("daemon-text")) {
      $("daemon-text").textContent = fresh
        ? "24/7 值守在线"
        : daemon.mode === "no-daemon"
          ? "守护未挂载"
          : "守护待机";
    }
    const orca = (state.overview && (state.overview.orca || state.overview.orca_status)) || {};
    const orcaOk = Boolean(orca.running || (orca.available && orca.runtime_state === "ready"));
    const harnessCnt = Array.isArray(orca.agents) ? orca.agents.length : 0;
    const autoCnt = Number(orca.automations_count ?? (orca.automations ? orca.automations.length : 0));
    if ($("orca-dot")) $("orca-dot").className = `dot ${orcaOk ? "dot-green" : "dot-muted"}`;
    if ($("orca-text")) {
      $("orca-text").textContent = orcaOk ? `Orca · ${harnessCnt}H / ${autoCnt} 定时` : "Orca 未连接";
    }
    if ($("btn-kill-switch")) $("btn-kill-switch").classList.toggle("active", state.killSwitch);
    if ($("kill-switch-label")) {
      $("kill-switch-label").textContent = state.killSwitch ? "急停：已启用" : "总急停：安全";
    }
    if ($("kill-banner")) $("kill-banner").classList.toggle("hidden", !state.killSwitch);
    updateSidebarBadges();
  }

  async function loadBootstrap() {
    const data = await api("/api/bootstrap");
    state.csrfToken = data.csrf_token || "";
    state.killSwitch = Boolean(data.kill_switch);
    state.daemon = data.daemon || {};
    state.counts = data.counts || {};
    if (data.orca && !state.overview) state.overview = { orca: data.orca };
    updateHeader();
  }

  async function toggleKillSwitch(forceState) {
    const target = typeof forceState === "boolean" ? forceState : !state.killSwitch;
    try {
      const res = await api("/api/kill-switch", { method: "POST", body: { enabled: target } });
      state.killSwitch = Boolean(res.kill_switch);
      updateHeader();
      showToast(
        state.killSwitch ? "总急停开关已启用：所有写入与发布操作被拦截" : "已解除急停开关，自动任务恢复运行",
        state.killSwitch ? "warn" : "ok"
      );
    } catch (err) {
      showToast(err.message, "err");
      setGlobalError(err.message);
    }
  }

  function syncNavHighlight(tab) {
    document.querySelectorAll(".nav-item[data-tab], .tab-btn[data-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `panel-${tab}`);
    });
  }

  function switchTab(tab) {
    const nextTab = ["matrix", "geo", "seo", "wechat", "scheduler"].includes(tab) ? tab : "matrix";
    state.activeTab = nextTab;
    syncNavHighlight(nextTab);
    const S = window.SorftimeOS;
    const onErr = (e) => setGlobalError(e.message);
    if (nextTab === "matrix") loadMatrix(false).catch(onErr);
    if (nextTab === "geo" && S.loadGeo) S.loadGeo(false).catch(onErr);
    if (nextTab === "seo" && S.loadSeo) S.loadSeo(false).catch(onErr);
    if (nextTab === "wechat" && S.loadWechat) S.loadWechat(false).catch(onErr);
    if (nextTab === "scheduler" && S.loadScheduler) S.loadScheduler().catch(onErr);
  }

  function openQuickCmd() {
    const items = [
      { id: "go-matrix", label: "市场部矩阵总览", meta: "矩阵账号 · 日/周/月产能", tab: "matrix" },
      { id: "go-geo", label: "GEO 引用成果", meta: "Excel 引用核验 · 台账", tab: "geo" },
      { id: "go-seo", label: "SEO 笔记矩阵", meta: "47 题 · 小红书/抖音管线", tab: "seo" },
      { id: "go-wechat", label: "公众号草稿箱", meta: "多图文卡片 · 话题查重", tab: "wechat" },
      { id: "go-scheduler", label: "自动化与定时任务", meta: "启停开关 · 立即补跑", tab: "scheduler" },
      { id: "act-recap", label: "打开月度大事记生成器", meta: "7 条硬规范检查", action: "recap" },
      { id: "act-kpi", label: "打开月度 KPI 更新器", meta: "默认 Dry-Run 预演", action: "kpi" },
      { id: "act-refresh", label: "刷新当前页面实时数据", meta: "强制重新拉取", action: "refresh" },
    ];
    const renderList = (q) => {
      const kw = String(q || "").trim().toLowerCase();
      const filtered = kw
        ? items.filter((it) => `${it.label} ${it.meta} ${it.tab || ""}`.toLowerCase().includes(kw))
        : items;
      if (!filtered.length) return `<div class="empty-state"><p class="empty-sub">未找到匹配指令</p></div>`;
      return filtered.map((it) => `
        <button class="cmd-item" type="button" data-qcmd-id="${escapeHtml(it.id)}">
          <span>${escapeHtml(it.label)}</span>
          <span class="cmd-item-hint">${escapeHtml(it.meta)}</span>
        </button>`).join("");
    };
    openModal(
      "快速跳转 (Ctrl / ⌘ + K)",
      `<div class="form-grid">
        <input class="input" id="qcmd-input" data-autofocus="1" type="text" placeholder="搜索页面、子模块或工具（按 Enter 直达）">
        <div class="cmd-list" id="qcmd-list">${renderList("")}</div>
      </div>`,
      `<span class="section-meta">Enter 跳转 · Esc 关闭</span><button class="btn btn-secondary btn-sm" type="button" data-close-modal="1">关闭</button>`
    );
    const runItem = (it) => {
      if (!it) return;
      closeModal();
      if (it.action === "recap" && window.SorftimeOS.openRecapModal) return window.SorftimeOS.openRecapModal();
      if (it.action === "kpi" && window.SorftimeOS.openKpiModal) return window.SorftimeOS.openKpiModal();
      if (it.action === "refresh") {
        setGlobalError("");
        loadBootstrap().catch(() => {});
        if (state.activeTab === "matrix") return loadMatrix(true).catch((e) => setGlobalError(e.message));
        if (state.activeTab === "geo") return window.SorftimeOS.loadGeo(true).catch((e) => setGlobalError(e.message));
        if (state.activeTab === "seo") return window.SorftimeOS.loadSeo(true).catch((e) => setGlobalError(e.message));
        if (state.activeTab === "wechat") return window.SorftimeOS.loadWechat(true).catch((e) => setGlobalError(e.message));
        return switchTab(state.activeTab);
      }
      switchTab(it.tab, it.sub);
    };
    const bindList = () => {
      $("qcmd-list")?.querySelectorAll("[data-qcmd-id]").forEach((btn) => {
        btn.addEventListener("click", () => runItem(items.find((x) => x.id === btn.dataset.qcmdId)));
      });
    };
    bindList();
    const inp = $("qcmd-input");
    if (inp) {
      inp.addEventListener("input", () => {
        $("qcmd-list").innerHTML = renderList(inp.value);
        bindList();
      });
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          const first = $("qcmd-list")?.querySelector("[data-qcmd-id]");
          if (first) runItem(items.find((x) => x.id === first.dataset.qcmdId));
        }
      });
    }
  }

  /* ── Matrix View (Default Landing) ── */
  async function loadMatrix(forceRefresh = false) {
    const btn = $("btn-matrix-refresh");
    if (forceRefresh && btn) {
      btn.disabled = true;
      btn.textContent = "刷新中…";
    }
    try {
      const qs = forceRefresh ? "?refresh=1" : "";
      const data = await api(`/api/console/matrix${qs}`);
      state.matrix = data;
      updateSidebarBadges();
      renderMatrix();
      if (forceRefresh) showToast("矩阵账号与产能已实时刷新", "ok");
    } finally {
      if (forceRefresh && btn) {
        btn.disabled = false;
        btn.textContent = "刷新实时数据";
      }
    }
  }

  function renderMatrixTrend(series) {
    const host = $("matrix-trend-box") || document.createElement("div");
    const rows = Array.isArray(series) ? series : [];
    if (rows.length < 2) {
      host.innerHTML = `<div class="trend-empty">暂无足够日期序列（当前 ${rows.length} 天）</div>`;
      return host;
    }
    const totals = {
      geo: rows.reduce((a, r) => a + Number(r.geo || 0), 0),
      seo: rows.reduce((a, r) => a + Number(r.seo || 0), 0),
      wechat: rows.reduce((a, r) => a + Number(r.wechat || 0), 0),
    };
    const w = 780;
    const h = 168;
    const padL = 34;
    const padR = 14;
    const padT = 14;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxY = Math.max(
      1,
      ...rows.map((r) => Math.max(Number(r.geo || 0), Number(r.seo || 0), Number(r.wechat || 0)))
    );
    const xAt = (i) => padL + (i * plotW) / Math.max(1, rows.length - 1);
    const yAt = (v) => padT + plotH - (Number(v || 0) * plotH) / maxY;
    const seriesMeta = [
      { key: "geo", label: "GEO", stroke: "#4E7E63", fill: "rgba(78,126,99,0.12)" },
      { key: "seo", label: "SEO", stroke: "#3B6284", fill: "rgba(59,98,132,0.11)" },
      { key: "wechat", label: "公众号", stroke: "#0D7C66", fill: "rgba(13,124,102,0.10)" },
    ];
    const gridVals = [0, Math.round(maxY / 2), maxY];
    const gridSvg = gridVals.map((gv) => {
      const y = yAt(gv).toFixed(1);
      return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#E5E4DF" stroke-width="1"/>
              <text x="${padL - 8}" y="${(yAt(gv) + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="#8A8982">${gv}</text>`;
    }).join("");
    const xIdx = [0, Math.floor((rows.length - 1) / 2), rows.length - 1].filter((v, i, a) => a.indexOf(v) === i);
    const xLabels = xIdx.map((i) => `<text x="${xAt(i).toFixed(1)}" y="${h - 7}" text-anchor="${i === 0 ? "start" : i === rows.length - 1 ? "end" : "middle"}" font-size="10" fill="#8A8982">${escapeHtml(String(rows[i].date || "").slice(5))}</text>`).join("");
    const paths = seriesMeta.map((sm) => {
      const pts = rows.map((r, i) => `${xAt(i).toFixed(1)},${yAt(r[sm.key]).toFixed(1)}`);
      const area = `${padL},${padT + plotH} ${pts.join(" ")} ${xAt(rows.length - 1).toFixed(1)},${padT + plotH}`;
      return `<polygon points="${area}" fill="${sm.fill}"/>
              <polyline points="${pts.join(" ")}" fill="none" stroke="${sm.stroke}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>`;
    }).join("");

    host.innerHTML = `
      <div class="trend-head">
        <div>
          <span class="trend-title">近 ${rows.length} 日发布产能趋势</span>
          <span class="section-meta">去重合并蚁小二与三线本地台账</span>
        </div>
        <div class="trend-legend">
          ${seriesMeta.map((sm) => `<span class="trend-legend-item"><i class="trend-swatch" style="background:${sm.stroke}"></i>${sm.label} <strong class="mono">${fmtNum(totals[sm.key])}</strong></span>`).join("")}
        </div>
      </div>
      <svg class="trend-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="矩阵产能趋势图">
        ${gridSvg}
        ${paths}
        <line id="mt-crosshair" x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" stroke="#8A8982" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>
        ${seriesMeta.map((sm) => `<circle id="mt-dot-${sm.key}" cx="0" cy="0" r="3.5" fill="${sm.stroke}" stroke="#FFFFFF" stroke-width="1.5" opacity="0"/>`).join("")}
        ${xLabels}
      </svg>
      <div class="trend-tooltip hidden" id="mt-tooltip"></div>`;

    const svg = host.querySelector("svg");
    const line = host.querySelector("#mt-crosshair");
    const tip = host.querySelector("#mt-tooltip");
    if (svg && line && tip && host.dataset.trendBound !== "1") {
      host.dataset.trendBound = "1";
      host.addEventListener("mousemove", (e) => {
        const curRows = Array.isArray(state.matrix?.daily_series) ? state.matrix.daily_series : [];
        const curSvg = host.querySelector("svg");
        const curLine = host.querySelector("#mt-crosshair");
        const curTip = host.querySelector("#mt-tooltip");
        if (!curRows.length || curRows.length < 2 || !curSvg || !curLine || !curTip) return;
        const cMaxY = Math.max(1, ...curRows.map((r) => Math.max(Number(r.geo || 0), Number(r.seo || 0), Number(r.wechat || 0))));
        const cXAt = (i) => padL + (i * plotW) / Math.max(1, curRows.length - 1);
        const cYAt = (v) => padT + plotH - (Number(v || 0) * plotH) / cMaxY;
        const rect = curSvg.getBoundingClientRect();
        const hostRect = host.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * w;
        const rawIdx = Math.round(((relX - padL) / Math.max(1, plotW)) * (curRows.length - 1));
        const idx = Math.max(0, Math.min(curRows.length - 1, rawIdx));
        const row = curRows[idx];
        const cx = cXAt(idx);
        curLine.setAttribute("x1", cx.toFixed(1));
        curLine.setAttribute("x2", cx.toFixed(1));
        curLine.setAttribute("opacity", "1");
        seriesMeta.forEach((sm) => {
          const dot = host.querySelector(`#mt-dot-${sm.key}`);
          if (dot) {
            dot.setAttribute("cx", cx.toFixed(1));
            dot.setAttribute("cy", cYAt(row[sm.key]).toFixed(1));
            dot.setAttribute("opacity", "1");
          }
        });
        const total = Number(row.geo || 0) + Number(row.seo || 0) + Number(row.wechat || 0);
        curTip.innerHTML = `<div class="trend-tooltip-date mono">${escapeHtml(row.date)}</div>
          <div class="trend-tooltip-row"><span>GEO</span><strong class="mono">${fmtNum(row.geo)}</strong></div>
          <div class="trend-tooltip-row"><span>SEO</span><strong class="mono">${fmtNum(row.seo)}</strong></div>
          <div class="trend-tooltip-row"><span>公众号</span><strong class="mono">${fmtNum(row.wechat)}</strong></div>
          <div class="trend-tooltip-row" style="border-top:1px solid #353531;margin-top:3px;padding-top:3px;"><span>合计</span><strong class="mono">${fmtNum(total)}</strong></div>`;
        curTip.classList.remove("hidden");
        const px = e.clientX - hostRect.left;
        const rightEdge = px > hostRect.width * 0.68;
        curTip.style.left = rightEdge ? `${Math.max(8, px - 142)}px` : `${Math.min(hostRect.width - 134, px + 14)}px`;
        curTip.style.top = "36px";
      });
      host.addEventListener("mouseleave", () => {
        host.querySelector("#mt-crosshair")?.setAttribute("opacity", "0");
        seriesMeta.forEach((sm) => host.querySelector(`#mt-dot-${sm.key}`)?.setAttribute("opacity", "0"));
        host.querySelector("#mt-tooltip")?.classList.add("hidden");
      });
    }
    return host;
  }

  function renderMatrixAccounts() {
    const wrap = $("matrix-accounts-wrap");
    if (!wrap) return;
    const all = state.matrix?.accounts || [];
    const group = state.matrixGroup || "all";
    const rows = group === "all" ? all : all.filter((a) => a.group === group);
    const counts = { all: all.length, geo: 0, seo: 0, wechat: 0, other: 0 };
    all.forEach((a) => { counts[a.group] = (counts[a.group] || 0) + 1; });

    document.querySelectorAll("#matrix-group-tabs [data-mgroup]").forEach((b) => {
      const g = b.dataset.mgroup;
      b.classList.toggle("active", g === group);
      const labels = { all: "全部账号", geo: "GEO 矩阵", seo: "SEO 矩阵", wechat: "公众号", other: "其他" };
      if (labels[g]) b.textContent = `${labels[g]} (${counts[g] || 0})`;
    });

    if (!rows.length) {
      wrap.innerHTML = `<div class="empty-state"><p class="empty-title">当前分组暂无绑定账号</p><p class="empty-sub">点击右上角「刷新实时数据」同步蚁小二账号列表。</p></div>`;
      return;
    }
    wrap.innerHTML = `<table class="ramp-table">
      <thead><tr>
        <th>账号</th>
        <th>平台</th>
        <th>矩阵分组</th>
        <th>状态</th>
        <th class="num">粉丝数</th>
        <th class="num">日发文</th>
        <th class="num">周发文</th>
        <th class="num">月发文</th>
        <th>管线接入</th>
      </tr></thead>
      <tbody>
        ${rows.map((a) => {
          const av = safeUrl(a.avatar);
          const mono = monogram(a.name || a.platform);
          const avHtml = av
            ? `<img class="avatar-sm" src="${escapeHtml(av)}" alt="" data-fallback="${escapeHtml(mono)}" data-fb-class="avatar-sm">`
            : `<span class="avatar-sm">${escapeHtml(mono)}</span>`;
          const dotCls = a.frozen || a.locked ? "dot-red" : a.online ? "dot-green" : "dot-muted";
          const stText = a.frozen ? "已冻结" : a.locked ? "已锁定" : a.online ? "在线" : "离线";
          const pipeBadge = a.in_pipeline
            ? `<span class="badge badge-brand">已入管线</span>`
            : `<span class="badge badge-slate">仅绑定</span>`;
          return `<tr>
            <td><div class="cell-entity">${avHtml}<div><div>${escapeHtml(a.name || a.id)}</div><div class="pipeline-item-id">${escapeHtml(a.operator ? `${a.operator} · ` : "")}${escapeHtml(a.id || "")}</div></div></div></td>
            <td>${platformBadge(a.platform)}</td>
            <td><span class="badge badge-slate">${escapeHtml(groupLabel(a.group))}</span></td>
            <td><span class="inline-row"><span class="dot ${dotCls}"></span>${escapeHtml(stText)}</span></td>
            <td class="num mono">${fmtNum(a.fans)}</td>
            <td class="num mono">${fmtNum(a.daily_posts)}</td>
            <td class="num mono">${fmtNum(a.weekly_posts)}</td>
            <td class="num mono">${fmtNum(a.monthly_posts)}</td>
            <td>${pipeBadge}</td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>`;
    bindImgFallbacks(wrap);
  }

  function renderMatrix() {
    const data = state.matrix;
    if (!data) return;
    const sum = data.summary || {};
    const groups = sum.groups || {};
    const gGeo = groups.geo || {};
    const gSeo = groups.seo || {};
    const gWx = groups.wechat || {};
    const gOth = groups.other || {};
    const dailyTotal = Number(gGeo.daily || 0) + Number(gSeo.daily || 0) + Number(gWx.daily || 0) + Number(gOth.daily || 0);
    const weeklyTotal = Number(gGeo.weekly || 0) + Number(gSeo.weekly || 0) + Number(gWx.weekly || 0) + Number(gOth.weekly || 0);
    const monthlyTotal = Number(gGeo.monthly || 0) + Number(gSeo.monthly || 0) + Number(gWx.monthly || 0) + Number(gOth.monthly || 0);
    const onlinePct = sum.total_accounts ? ((sum.online_accounts || 0) / sum.total_accounts) * 100 : 0;

    if ($("matrix-updated-at")) {
      $("matrix-updated-at").textContent = `${data.source_note || "蚁小二实时绑定"} · 统计日 ${data.daily_date || "—"} · ${fmtTime(data.generated_at)}`;
    }
    if ($("matrix-kpi-strip")) {
      const fansHtml = Number(sum.total_fans || 0) >= 10000
        ? fmtNumDec(Number(sum.total_fans || 0) / 10000, 2, " 万")
        : fmtNum(sum.total_fans || 0);
      $("matrix-kpi-strip").innerHTML = `
        <div class="kpi-cell">
          <div class="kpi-label">蚁小二绑定账号</div>
          <div class="kpi-val mono">${fmtNum(sum.online_accounts || 0)}<span class="num-dec"> / ${fmtNum(sum.total_accounts || 0)}</span></div>
          <div class="kpi-sub">在线率 ${fmtNumDec(onlinePct, 1, "%")}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">矩阵总粉丝数</div>
          <div class="kpi-val mono">${fansHtml}</div>
          <div class="kpi-sub">精确 ${fmtNum(sum.total_fans || 0)} 粉丝</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">日总产能（${escapeHtml(data.daily_date || "今日")}）</div>
          <div class="kpi-val mono">${fmtNum(dailyTotal)}<span class="num-dec"> 篇</span></div>
          <div class="kpi-sub">GEO ${fmtNum(gGeo.daily || 0)} · SEO ${fmtNum(gSeo.daily || 0)} · 公众号 ${fmtNum(gWx.daily || 0)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">月总产能（近 30 天）</div>
          <div class="kpi-val mono">${fmtNum(monthlyTotal)}<span class="num-dec"> 篇</span></div>
          <div class="kpi-sub">近 7 天周产能 ${fmtNum(weeklyTotal)} 篇</div>
        </div>`;
    }

    const capGrid = $("matrix-capacity-grid");
    if (capGrid) {
      const cards = [
        { key: "geo", title: "GEO 矩阵", desc: "头条 · 知乎 · 百家 · 搜狐 · 网易 · CSDN · 企鹅", g: gGeo, barCls: "bar-fill-sage" },
        { key: "seo", title: "SEO 矩阵", desc: "小红书 · 抖音双端搜索拦截", g: gSeo, barCls: "bar-fill-slate" },
        { key: "wechat", title: "公众号矩阵", desc: "官方号 + 孵化器多图文", g: gWx, barCls: "bar-fill-brand" },
      ];
      const maxM = Math.max(1, monthlyTotal);
      capGrid.innerHTML = cards.map((c) => {
        const share = Math.min(100, Math.round((Number(c.g.monthly || 0) / maxM) * 100));
        return `<div class="cap-card">
          <div class="cap-head">
            <div>
              <h3 class="cap-title">${escapeHtml(c.title)}</h3>
              <div class="section-meta">${escapeHtml(c.desc)}</div>
            </div>
            <span class="cap-meta mono">${fmtNum(c.g.account_count || 0)} 号 · ${fmtNum(c.g.online_count || 0)} 在线</span>
          </div>
          <div class="section-meta" style="margin-bottom:10px;">总粉丝 <strong class="mono">${fmtNum(c.g.total_fans || 0)}</strong></div>
          <div class="cap-triplet" style="margin-bottom:12px;">
            <div><div class="cap-stat-label">日产能</div><div class="cap-stat-val mono">${fmtNum(c.g.daily || 0)}</div></div>
            <div><div class="cap-stat-label">周产能</div><div class="cap-stat-val mono">${fmtNum(c.g.weekly || 0)}</div></div>
            <div><div class="cap-stat-label">月产能</div><div class="cap-stat-val mono">${fmtNum(c.g.monthly || 0)}</div></div>
          </div>
          <div class="bar-track thin" title="月产能占比 ${share}%"><div class="bar-fill ${c.barCls}" style="width:${share}%"></div></div>
        </div>`;
      }).join("");
    }
    renderMatrixTrend(data.daily_series || []);
    renderMatrixAccounts();
  }

  function prefetchSecondaryBadges() {
    if (prefetchStarted) return;
    prefetchStarted = true;
    const S = window.SorftimeOS;
    Promise.allSettled([
      api("/api/console/geo").then((d) => { if (!state.geo) state.geo = d; }),
      api("/api/console/seo").then((d) => { if (!state.seo) state.seo = d; }),
      api("/api/console/wechat").then((d) => { if (!state.wechat) state.wechat = d; }),
    ]).then(() => {
      updateSidebarBadges();
      if (state.activeTab === "geo" && S.loadGeo) S.loadGeo(false).catch(() => {});
    });
  }

  function bindEvents() {
    document.querySelectorAll(".nav-item[data-tab], .tab-btn[data-tab]").forEach((b) => {
      b.addEventListener("click", () => switchTab(b.dataset.tab));
    });
    document.querySelectorAll("#matrix-group-tabs [data-mgroup]").forEach((b) => {
      b.addEventListener("click", () => {
        state.matrixGroup = b.dataset.mgroup;
        renderMatrixAccounts();
      });
    });
    $("sb-quick-cmd")?.addEventListener("click", openQuickCmd);
    $("btn-kill-switch")?.addEventListener("click", () => toggleKillSwitch());
    $("btn-kill-reset")?.addEventListener("click", () => toggleKillSwitch(false));
    $("btn-matrix-refresh")?.addEventListener("click", () => {
      loadMatrix(true).catch((e) => setGlobalError(e.message));
    });
    $("btn-refresh-all")?.addEventListener("click", () => {
      setGlobalError("");
      loadBootstrap()
        .then(() => {
          if (state.activeTab === "matrix") return loadMatrix(true);
          if (state.activeTab === "geo") return window.SorftimeOS.loadGeo(true);
          if (state.activeTab === "seo") return window.SorftimeOS.loadSeo(true);
          if (state.activeTab === "wechat") return window.SorftimeOS.loadWechat(true);
          return switchTab(state.activeTab);
        })
        .catch((e) => setGlobalError(e.message));
    });
    $("btn-open-recap")?.addEventListener("click", () => window.SorftimeOS.openRecapModal?.());
    $("btn-open-kpi")?.addEventListener("click", () => window.SorftimeOS.openKpiModal?.());
    $("modal-close")?.addEventListener("click", closeModal);
    $("modal-backdrop")?.addEventListener("click", (e) => {
      if (e.target === $("modal-backdrop")) closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openQuickCmd();
        return;
      }
      if (e.key === "Escape" && !$("modal-backdrop")?.classList.contains("hidden")) {
        e.preventDefault();
        closeModal();
        return;
      }
      if (modalKeyHandler && !$("modal-backdrop")?.classList.contains("hidden")) {
        modalKeyHandler(e);
      }
    });
  }

  window.SorftimeOS = {
    state,
    $,
    escapeHtml,
    safeUrl,
    safeJson,
    fmtTime,
    fmtNum,
    fmtNumDec,
    fmtPctDec,
    monogram,
    bindImgFallbacks,
    showToast,
    setGlobalError,
    api,
    openModal,
    closeModal,
    renderStatusBadge,
    badgeFromObj,
    sourceLabel,
    platformBadge,
    updateHeader,
    updateSidebarBadges,
    loadBootstrap,
    switchTab,
    loadMatrix,
  };

  document.addEventListener("DOMContentLoaded", async () => {
    bindEvents();
    window.SorftimeOS.bindDeliveryEvents?.();
    syncNavHighlight(state.activeTab);
    try {
      await loadBootstrap();
      await loadMatrix(false);
      prefetchSecondaryBadges();
    } catch (err) {
      setGlobalError(`初始化失败：${err.message}`);
    }
  });
})();
