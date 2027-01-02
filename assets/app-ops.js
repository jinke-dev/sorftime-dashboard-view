/* Tab: 自动化与定时任务（极简业务中文版，隐藏内部 ID 与底层运维细节）. */
(function () {
  "use strict";
  const S = window.SorftimeOS;
  const { state, $, escapeHtml, fmtTime, showToast, setGlobalError, api } = S;

  let schedView = "core";
  let lastRows = [];

  const MANAGED_MAP = {
    "wechat-daily-auto-draft": { title: "公众号写作与发布", tag: "公众号", cls: "badge-brand", core: true, order: 10 },
    "viral-daily-auto-publish": { title: "小红书 / 抖音写作与发布", tag: "SEO", cls: "badge-red", core: true, order: 20 },
    "viral-metrics-evolve": { title: "小红书 / 抖音数据复盘", tag: "SEO", cls: "badge-slate", core: true, order: 25 },
    "geo-nightly-guard": { title: "GEO 夜间漏发巡检", tag: "GEO", cls: "badge-blue", core: true, order: 35 },
    "workflow-daily-live": { title: "选品工作流自动跑品", tag: "选品", cls: "badge-green", core: true, order: 40 },
    "jinke-agent-poll": { title: "绩效与 KPI 数据同步", tag: "数据", cls: "badge-slate", core: true, order: 50 },
    "sync-deliveries": { title: "后台交付记录同步", tag: "系统", cls: "badge-slate", core: false, order: 170 },
    "ai-audit-nightly-all": { title: "夜间全项目代码体检", tag: "系统", cls: "badge-slate", core: false, order: 180 },
  };

  const WIN_MAP = {
    "SorftimeGEO": { title: "GEO 20 账号写作与发布", tag: "GEO", cls: "badge-blue", core: true, order: 30, freq: "每天 00:00" },
    "SorftimeGEO-Drip": { title: "GEO 白天错峰发文", tag: "GEO", cls: "badge-blue", core: true, order: 32, freq: "每小时自动" },
    "SorftimeGEO-DripStall": { title: "GEO 错峰卡顿检测", tag: "系统", cls: "badge-slate", core: false, order: 210, freq: "定时巡检" },
    "SorftimeGEO-Watchdog": { title: "GEO 任务看门狗", tag: "系统", cls: "badge-slate", core: false, order: 220, freq: "每小时巡检" },
    "SorftimeHeartbeat": { title: "系统每日心跳", tag: "系统", cls: "badge-slate", core: false, order: 230, freq: "每天 09:00" },
    "SorftimeMCPSync": { title: "MCP 接口清单同步", tag: "系统", cls: "badge-slate", core: false, order: 240, freq: "每周定时" },
    "SorftimeOS-ControlPlane": { title: "总控网页后台服务", tag: "系统", cls: "badge-slate", core: false, order: 250, freq: "常驻运行" },
    "Qwen4-LlamaServer": { title: "本地大模型服务", tag: "系统", cls: "badge-slate", core: false, order: 260, freq: "常驻运行" },
    "SkillBridge-AutoHeal": { title: "技能桥接自动修复", tag: "系统", cls: "badge-slate", core: false, order: 270, freq: "每小时检查" },
  };

  function mapOrcaTask(a) {
    const raw = String(a.name || a.title || "");
    if (raw.includes("公众号") || raw.includes("草稿")) {
      return { title: "公众号异常自动补发", tag: "公众号", cls: "badge-brand", core: true, order: 12 };
    }
    if (raw.includes("SEO") || raw.includes("自媒体")) {
      return { title: "SEO 夜间配方复盘", tag: "SEO", cls: "badge-red", core: true, order: 28 };
    }
    if (raw.includes("GEO")) {
      return { title: "GEO 夜间补写巡检", tag: "GEO", cls: "badge-blue", core: true, order: 36 };
    }
    if (raw.includes("简报") || raw.includes("作战")) {
      return { title: "市场部夜间汇总简报", tag: "汇总", cls: "badge-green", core: true, order: 60 };
    }
    if (raw.includes("ai-audit") || raw.includes("审核")) {
      return { title: "夜间跨项目独立体检", tag: "系统", cls: "badge-slate", core: false, order: 190 };
    }
    const cleanTitle = raw.replace(/^\[\d{2}:\d{2}\]\s*/, "").trim() || "定时任务";
    return { title: cleanTitle, tag: "其他", cls: "badge-slate", core: a.enabled !== false, order: 90 };
  }

  function formatRrule(rrule) {
    const s = String(typeof rrule === "object" ? JSON.stringify(rrule) : (rrule || "")).toUpperCase();
    const h = s.match(/BYHOUR=(\d{1,2})/);
    const m = s.match(/BYMINUTE=(\d{1,2})/);
    if (s.includes("FREQ=DAILY") && h) {
      const hh = String(h[1]).padStart(2, "0");
      const mm = String(m ? m[1] : 0).padStart(2, "0");
      return `每天 ${hh}:${mm}`;
    }
    if (s.includes("FREQ=HOURLY")) return "每小时自动";
    return "定时执行";
  }

  function formatShortTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      const txt = fmtTime(iso);
      return txt && txt !== "—" ? txt.slice(5, 16) : "";
    }
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function buildRows() {
    const rows = [];
    const managed = Array.isArray(state.schedules) ? state.schedules : [];
    for (const s of managed) {
      const meta = MANAGED_MAP[s.job_id] || {
        title: String(s.name || "定时任务").replace(/^\[\d{2}:\d{2}\]\s*/, "").replace(/\s*\([^)]*\)/g, "").trim(),
        tag: "自动",
        cls: "badge-slate",
        core: Boolean(s.enabled),
        order: 95,
      };
      const freq = s.daily_time ? `每天 ${s.daily_time}` : (s.interval_minutes ? `每 ${s.interval_minutes} 分钟` : "手动");
      const stRaw = String(s.last_status || "").toLowerCase();
      const ok = stRaw === "ok" || stRaw === "succeeded" || stRaw === "completed";
      const failed = stRaw === "failed" || stRaw === "error";
      rows.push({
        source: "managed",
        id: s.job_id,
        title: meta.title,
        tag: meta.tag,
        cls: meta.cls,
        core: meta.core,
        order: meta.order,
        enabled: Boolean(s.enabled),
        toggleable: true,
        runnable: true,
        freq,
        statusKind: failed ? "fail" : (ok ? "ok" : "idle"),
        statusText: failed ? "失败" : (ok ? "成功" : "待执行"),
        lastTime: formatShortTime(s.last_run_at),
      });
    }

    const orcaAutos = (state.overview && state.overview.orca && Array.isArray(state.overview.orca.automations))
      ? state.overview.orca.automations
      : [];
    for (const a of orcaAutos) {
      const meta = mapOrcaTask(a);
      rows.push({
        source: "orca",
        id: a.id,
        title: meta.title,
        tag: meta.tag,
        cls: meta.cls,
        core: meta.core,
        order: meta.order,
        enabled: a.enabled !== false,
        toggleable: false,
        runnable: true,
        freq: formatRrule(a.rrule || a.trigger || a.schedule || a.cron),
        statusKind: a.enabled !== false ? "auto" : "idle",
        statusText: a.enabled !== false ? "正常待跑" : "已暂停",
        lastTime: "",
      });
    }

    const winTasks = (state.overview && Array.isArray(state.overview.windows_tasks)) ? state.overview.windows_tasks : [];
    for (const t of winTasks) {
      const meta = WIN_MAP[t.name];
      if (!meta) continue;
      const stText = String(t.state || "");
      const running = /running/i.test(stText);
      const rc = t.last_result;
      const okRc = rc === 0 || rc === 267009 || rc === 267014 || rc === 2147946720 || rc === null || rc === undefined;
      rows.push({
        source: "windows",
        id: t.name,
        title: meta.title,
        tag: meta.tag,
        cls: meta.cls,
        core: meta.core,
        order: meta.order,
        enabled: /ready|running/i.test(stText),
        toggleable: false,
        runnable: false,
        freq: meta.freq,
        statusKind: running ? "ok" : (okRc ? "ok" : "fail"),
        statusText: running ? "运行中" : (okRc ? "成功" : "异常"),
        lastTime: formatShortTime(t.last_run),
      });
    }

    rows.sort((a, b) => a.order - b.order);
    return rows;
  }

  function updateSchedBadge(count) {
    state.coreSchedCount = count;
    const badge = $("tab-sched-badge");
    if (badge) badge.textContent = String(count);
  }

  function renderScheduler() {
    const hero = $("daemon-hero");
    const wrap = $("sched-content-wrap");
    if (!hero || !wrap) return;

    lastRows = buildRows();
    const coreRows = lastRows.filter((r) => r.core);
    const activeCore = coreRows.filter((r) => r.enabled).length;
    const failedList = coreRows.filter((r) => r.statusKind === "fail");
    const failedNames = failedList.slice(0, 3).map((r) => r.title).join("、");
    const failedText = failedList.length > 3 ? `${failedNames} 等 ${failedList.length} 项` : failedNames;
    updateSchedBadge(activeCore);

    hero.innerHTML = `<div class="kpi-ribbon" style="grid-template-columns:repeat(3,minmax(0,1fr));">
      <div class="kpi-cell">
        <div class="kpi-label">核心自动化任务</div>
        <div class="kpi-val mono" style="font-weight:400;">${escapeHtml(activeCore)}<span class="num-dec"> / ${escapeHtml(coreRows.length)} 个开启</span></div>
        <div class="kpi-sub">覆盖公众号、小红书、抖音、GEO 与选品</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">最近运行状态</div>
        <div class="kpi-val" style="display:flex;align-items:center;gap:8px;font-weight:400;">
          <span class="dot dot-${failedList.length > 0 ? "amber" : "green"}" aria-hidden="true"></span>
          <span>${failedList.length > 0 ? `${escapeHtml(failedList.length)} 项需补跑` : "全部正常"}</span>
        </div>
        <div class="kpi-sub">${failedList.length > 0 ? `${escapeHtml(failedText)} · 点击右侧「立即运行」补跑` : "定时到点自动执行"}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-label">总急停状态</div>
        <div class="kpi-val" style="display:flex;align-items:center;gap:8px;font-weight:400;color:${state.killSwitch ? "#B83B32" : "#181816"};">
          <span class="dot dot-${state.killSwitch ? "red" : "green"}" aria-hidden="true"></span>
          <span>${state.killSwitch ? "已暂停" : "正常放行"}</span>
        </div>
        <div class="kpi-sub">${state.killSwitch ? "全部自动发布已被拦截" : "左下角可随时一键急停"}</div>
      </div>
    </div>`;

    document.querySelectorAll("#sched-view-tabs [data-sched-view]").forEach((b) => {
      b.classList.toggle("active", b.dataset.schedView === schedView);
    });

    const rawVisible = schedView === "system" ? lastRows.filter((r) => !r.core) : coreRows;
    const visible = [...rawVisible].sort((a, b) => {
      const af = a.statusKind === "fail" ? 0 : 1;
      const bf = b.statusKind === "fail" ? 0 : 1;
      return af - bf || a.order - b.order;
    });
    wrap.innerHTML = visible.length
      ? `<table class="ramp-table data-table"><thead><tr><th style="width:78px;">开关</th><th>自动化任务</th><th style="width:140px;">定时时间</th><th style="width:170px;">上次结果</th><th style="width:110px;text-align:right;">操作</th></tr></thead><tbody>
        ${visible.map((r) => {
          const switchCell = r.toggleable
            ? `<label class="switch" title="${r.enabled ? "点击停用" : "点击启用"}"><input type="checkbox" data-toggle-job="${escapeHtml(r.id)}" ${r.enabled ? "checked" : ""}><span class="switch-track"></span></label>`
            : `<span class="inline-row" style="gap:6px;flex-wrap:nowrap;color:#8A8982;font-size:12px;"><span class="dot dot-${r.enabled ? "green" : "muted"}" aria-hidden="true"></span>${r.enabled ? "自动" : "暂停"}</span>`;
          const resBadge = r.statusKind === "fail"
            ? `<span class="badge badge-amber">失败</span>`
            : (r.statusKind === "ok"
              ? `<span class="badge badge-green">成功</span>`
              : `<span class="badge badge-slate">${escapeHtml(r.statusText)}</span>`);
          const actionCell = r.runnable
            ? `<button class="btn btn-ghost btn-sm" type="button" data-run-src="${escapeHtml(r.source)}" data-run-id="${escapeHtml(r.id)}">立即运行</button>`
            : `<span style="color:#8A8982;font-size:12px;">系统自动</span>`;
          return `<tr class="${r.statusKind === "fail" ? "row-escalated" : ""}">
            <td>${switchCell}</td>
            <td><span class="inline-row" style="gap:8px;flex-wrap:nowrap;"><span style="font-weight:500;color:${r.enabled ? "#181816" : "#8A8982"};">${escapeHtml(r.title)}</span><span class="badge ${escapeHtml(r.cls)}">${escapeHtml(r.tag)}</span></span></td>
            <td class="mono" style="font-size:12.5px;color:#5E5D57;">${escapeHtml(r.freq)}</td>
            <td><span class="inline-row" style="gap:8px;flex-wrap:nowrap;">${resBadge}${r.lastTime ? `<span class="mono" style="font-size:12px;color:#8A8982;">${escapeHtml(r.lastTime)}</span>` : ""}</span></td>
            <td style="text-align:right;">${actionCell}</td>
          </tr>`;
        }).join("")}</tbody></table>`
      : `<div class="empty-state"><p class="empty-title">暂无任务</p></div>`;

    wrap.querySelectorAll("[data-toggle-job]").forEach((inp) => {
      inp.addEventListener("change", async () => {
        try {
          await api(`/api/schedules/${encodeURIComponent(inp.dataset.toggleJob)}/toggle`, { method: "POST", body: { enabled: inp.checked } });
          showToast(inp.checked ? "已开启自动任务" : "已停用自动任务", "ok");
          await loadScheduler();
        } catch (err) {
          inp.checked = !inp.checked;
          showToast(err.message, "err");
        }
      });
    });
    wrap.querySelectorAll("[data-run-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const src = btn.dataset.runSrc;
        const id = btn.dataset.runId;
        btn.disabled = true;
        btn.textContent = "运行中…";
        try {
          const url = src === "orca"
            ? `/api/orca/automations/${encodeURIComponent(id)}/run`
            : `/api/schedules/${encodeURIComponent(id)}/run-now`;
          await api(url, { method: "POST", body: {} });
          showToast("已触发执行，稍后刷新查看结果", "ok");
          await loadScheduler();
        } catch (err) {
          showToast(err.message, "err");
          btn.disabled = false;
          btn.textContent = "立即运行";
        }
      });
    });
  }

  async function loadScheduler() {
    const wrap = $("sched-content-wrap");
    if (wrap && !wrap.children.length) {
      wrap.innerHTML = `<div class="empty-state"><p class="empty-sub">正在读取自动化任务...</p></div>`;
    }
    const [schedData, ovData] = await Promise.all([api("/api/schedules"), api("/api/overview")]);
    state.schedules = Array.isArray(schedData.items) ? schedData.items : [];
    state.overview = ovData;
    S.updateHeader();
    renderScheduler();
  }

  async function loadObservability() {
    return null;
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("#sched-view-tabs [data-sched-view]").forEach((b) => {
      b.addEventListener("click", () => {
        schedView = b.dataset.schedView;
        renderScheduler();
      });
    });
    $("btn-sched-refresh")?.addEventListener("click", () => {
      loadScheduler().then(() => showToast("已刷新任务状态", "ok")).catch((e) => setGlobalError(e.message));
    });
  });

  Object.assign(S, { loadScheduler, loadObservability });
})();
