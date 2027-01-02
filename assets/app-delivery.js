/* Marketing views: GEO citations, SEO 47-question matrix & XHS mock modal, WeChat draft box & tools. */
(function () {
  "use strict";
  const S = window.SorftimeOS;
  const {
    state, $, escapeHtml, safeUrl, safeJson, fmtTime, fmtNum, fmtNumDec, fmtPctDec,
    monogram, bindImgFallbacks, showToast, setGlobalError, api, openModal,
    renderStatusBadge, badgeFromObj, sourceLabel, platformBadge, updateSidebarBadges,
  } = S;

  function _matchBadge(type, score) {
    if (type === "url") return `<span class="badge badge-green">URL 精准</span>`;
    if (type === "owned_url") return `<span class="badge badge-green">自有账号/官网</span>`;
    if (type === "exact_title" || type === "prefix_title") return `<span class="badge badge-brand">标题精准</span>`;
    const sc = Number.isFinite(Number(score)) ? Number(score).toFixed(2) : "—";
    return `<span class="badge badge-amber mono">相似度 ${escapeHtml(sc)}</span>`;
  }

  function _prioBadge(prio) {
    const p = String(prio || "").toUpperCase();
    if (p === "P0") return `<span class="badge badge-red mono">P0</span>`;
    if (p === "P1") return `<span class="badge badge-amber mono">P1</span>`;
    if (p === "P2") return `<span class="badge badge-blue mono">P2</span>`;
    return `<span class="badge badge-slate mono">${escapeHtml(p || "P3")}</span>`;
  }

  function _fmtBodyWithTags(text) {
    let raw = String(text || "").replace(/\r\n/g, "\n").trim();
    if (!raw) return `<div class="xhs-body-empty">暂无正文文本</div>`;
    if (raw.includes("【正文】")) {
      const afterBody = raw.split("【正文】").slice(1).join("\n");
      const beforeTags = afterBody.split(/【(?:标签|话题|配图|封面|备注)】/)[0];
      const cleaned = beforeTags.trim();
      if (cleaned) raw = cleaned;
    } else {
      raw = raw
        .replace(/^【标题】[^\n]*(?:\n|$)/, "")
        .replace(/\n*【(?:标签|话题)】[\s\S]*$/, "")
        .replace(/【正文】\s*/g, "")
        .trim();
    }
    raw = raw.replace(/\n{3,}/g, "\n\n").trim();
    if (!raw) return `<div class="xhs-body-empty">暂无正文文本</div>`;
    const escaped = escapeHtml(raw);
    return escaped
      .replace(/(#[^\s#<>&;]{1,28})/g, `<span style="color:#13386C;font-weight:500;">$1</span>`)
      .replace(/\n/g, "<br>");
  }

  function _splitPct(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return "—";
    return fmtPctDec(n, n > 0 && n < 1 ? 2 : 1);
  }

  function _dupLabel(dup) {
    const st = String(dup?.status || (dup?.is_duplicate ? "duplicate" : "unique")).toLowerCase();
    if (st === "duplicate") return { cls: "badge-amber", text: "疑似重复", ok: false };
    if (st === "similar") return { cls: "badge-amber", text: "话题相似", ok: false };
    return { cls: "badge-green", text: "话题唯一", ok: true };
  }

  function _imgAuditBadge(ia) {
    if (!ia || typeof ia !== "object") return `<span class="badge badge-slate">图审：未提供</span>`;
    if (typeof ia.total === "number") {
      if (ia.total === 0) return `<span class="badge badge-slate">图审：无图</span>`;
      if (Number(ia.failed || 0) === 0) {
        return `<span class="badge badge-green">图审：通过 ${escapeHtml(ia.passed)}/${escapeHtml(ia.total)}</span>`;
      }
      return `<span class="badge badge-red">图审：异常 ${escapeHtml(ia.failed)}/${escapeHtml(ia.total)}</span>`;
    }
    return badgeFromObj(ia, "图审");
  }

  /* ── 1. GEO Citations View ── */
  async function loadGeo(forceRefresh = false) {
    const btn = $("btn-geo-refresh");
    if (forceRefresh && btn) {
      btn.disabled = true;
      btn.textContent = "核算中…";
    }
    try {
      const data = await api(`/api/console/geo${forceRefresh ? "?refresh=1" : ""}`);
      state.geo = data;
      updateSidebarBadges();
      renderGeo();
      if (forceRefresh) showToast("GEO 引用成果已重新核算", "ok");
    } finally {
      if (forceRefresh && btn) {
        btn.disabled = false;
        btn.textContent = "重新核算";
      }
    }
  }

  function renderGeoTable() {
    const wrap = $("geo-table-wrap");
    if (!wrap || !state.geo) return;
    const kw = (state.geoSearch || "").trim().toLowerCase();
    document.querySelectorAll("#geo-view-tabs [data-gview]").forEach((b) => {
      b.classList.toggle("active", b.dataset.gview === state.geoView);
    });

    if (state.geoView === "cited") {
      const all = state.geo.cited_articles || [];
      const rows = kw
        ? all.filter((r) => `${r.title} ${r.matched_excel_title} ${r.platform} ${r.account} ${(r.models || []).join(" ")} ${(r.questions || []).join(" ")}`.toLowerCase().includes(kw))
        : all;
      if (!rows.length) {
        wrap.innerHTML = `<div class="empty-state"><p class="empty-title">${kw ? "无匹配引用文章" : "暂无命中的自有 GEO 引用"}</p><p class="empty-sub">核验规则：精准 URL、精准标题或同主题高相似 ≥0.78。</p></div>`;
        return;
      }
      wrap.innerHTML = `<table class="ramp-table">
        <thead><tr>
          <th>文章标题</th>
          <th>平台 / 账号</th>
          <th>引用 AI</th>
          <th class="num">引用次数</th>
          <th class="num">平均排名</th>
        </tr></thead>
        <tbody>
          ${rows.map((r, i) => {
            const href = safeUrl(r.url);
            const titleEl = href
              ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener" data-stop-row="1">${escapeHtml(r.title || r.matched_excel_title)}</a>`
              : escapeHtml(r.title || r.matched_excel_title);
            const pos = Number.isFinite(Number(r.avg_position)) && Number(r.avg_position) > 0 ? Number(r.avg_position).toFixed(1) : "—";
            return `<tr class="clickable" data-geo-idx="${i}">
              <td><div>${titleEl}</div></td>
              <td><div>${platformBadge(r.platform)}</div><div class="section-meta">${escapeHtml(r.account || "—")}</div></td>
              <td><div class="inline-row">${(r.models || []).slice(0, 4).map((m) => `<span class="badge badge-slate">${escapeHtml(m)}</span>`).join("") || "—"}</div></td>
              <td class="num mono">${fmtNum(r.citations)} 次</td>
              <td class="num mono">${escapeHtml(pos)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>`;
      wrap.querySelectorAll("[data-stop-row]").forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
      wrap.querySelectorAll("[data-geo-idx]").forEach((tr) => {
        tr.addEventListener("click", () => {
          const item = rows[Number(tr.dataset.geoIdx)];
          if (item) openGeoDetailModal(item);
        });
      });
      return;
    }

    const allLedger = state.geo.ledger_articles || [];
    const rows = kw
      ? allLedger.filter((r) => `${r.title} ${r.platform} ${r.account_name} ${r.account_id} ${r.published_at}`.toLowerCase().includes(kw))
      : allLedger;
    if (!rows.length) {
      wrap.innerHTML = `<div class="empty-state"><p class="empty-title">暂无 GEO 台账记录</p></div>`;
      return;
    }
    wrap.innerHTML = `<table class="ramp-table">
      <thead><tr>
        <th>文章标题</th>
        <th>平台 / 账号</th>
        <th>发布日期</th>
        <th class="num">引用结果</th>
      </tr></thead>
      <tbody>
        ${rows.map((r) => {
          const href = safeUrl(r.page_url);
          const tHtml = href
            ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(r.title)}</a>`
            : escapeHtml(r.title || "—");
          const resultBadge = r.cited
            ? `<span class="badge badge-green">已引用 · ${fmtNum(r.citations || 0)} 次</span>`
            : r.cohort === "pending_index"
              ? `<span class="badge badge-amber">刚发待收录</span>`
              : `<span class="badge badge-slate">未引用</span>`;
          return `<tr>
            <td><div>${tHtml}</div></td>
            <td><div>${platformBadge(r.platform)}</div><div class="section-meta">${escapeHtml(r.account_name || r.account_id || "—")}</div></td>
            <td class="mono">${escapeHtml(fmtTime(r.published_at))}</td>
            <td class="num">${resultBadge}</td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>`;
  }

  function openGeoDetailModal(r) {
    const href = safeUrl(r.url);
    const qs = Array.isArray(r.questions) ? r.questions : [];
    openModal(
      "GEO 引用命中详情",
      `<div class="kv-list">
        <div class="kv-row"><span>我方标题</span><strong>${escapeHtml(r.title || "—")}</strong></div>
        <div class="kv-row"><span>Excel 标题</span><span>${escapeHtml(r.matched_excel_title || "—")}</span></div>
        <div class="kv-row"><span>匹配方式</span><span>${_matchBadge(r.match_type, r.match_score)}</span></div>
        <div class="kv-row"><span>平台 / 账号</span><span>${escapeHtml(r.platform || "—")} · ${escapeHtml(r.account || "—")}</span></div>
        <div class="kv-row"><span>发布时间</span><span class="mono">${escapeHtml(fmtTime(r.published_at))}</span></div>
        <div class="kv-row"><span>引用次数 / 均排</span><span class="mono">${fmtNum(r.citations)} 次 · 第 ${r.avg_position ? Number(r.avg_position).toFixed(1) : "—"} 位</span></div>
        <div class="kv-row"><span>引用模型</span><span class="inline-row">${(r.models || []).map((m) => `<span class="badge badge-slate">${escapeHtml(m)}</span>`).join("") || "—"}</span></div>
        ${href ? `<div class="kv-row"><span>原文链接</span><a class="mono" href="${escapeHtml(href)}" target="_blank" rel="noopener">${escapeHtml(href)}</a></div>` : ""}
      </div>
      <div class="section-block" style="margin-top:16px;">
        <div class="section-head"><h2>命中的 AI 对话问题 (${qs.length})</h2></div>
        ${qs.length ? `<ul class="issue-list">${qs.map((q) => `<li>${escapeHtml(q)}</li>`).join("")}</ul>` : `<div class="empty-sub">Excel 未记录具体问题文本</div>`}
      </div>`
    );
  }

  function renderGeoCadence(data) {
    const host = $("geo-cadence-wrap");
    if (!host) return;
    const cad = (data && data.cadence) || null;
    if (!cad) {
      host.innerHTML = "";
      return;
    }
    const mode = state.geoCadence || "daily";
    const td = cad.today || {};
    const wk = cad.week || {};
    const mo = cad.month || {};
    const rows = mode === "weekly" ? (cad.weekly || []) : mode === "monthly" ? (cad.monthly || []) : (cad.daily || []);
    const sub = mode === "weekly"
      ? `近 8 周 · 周均 ${wk.avg_weekly_published ?? 0} 篇 · 周均引用率 ${_splitPct(wk.avg_weekly_hit_rate_pct)}`
      : mode === "monthly"
        ? `近 9 个月 · 月均 ${mo.avg_monthly_published ?? 0} 篇 · 月均引用率 ${_splitPct(mo.avg_monthly_hit_rate_pct)}`
        : `近 14 天 · 日均 ${td.avg_daily_7d ?? 0} 篇（近7天）· 成熟日均引用率 ${_splitPct(td.avg_hit_rate_pct)}`;
    const maxPub = Math.max(1, ...rows.map((r) => Number(r.published || 0)));
    const bodyRows = rows.length ? rows.map((r) => {
      const w = r.published > 0 ? Math.max(3, Math.round((Number(r.published || 0) / maxPub) * 100)) : 0;
      const citedCell = r.is_pending ? "—" : `${fmtNum(r.cited || 0)} 篇`;
      let rateCell = "—";
      if (r.is_pending) {
        rateCell = `<span class="badge badge-amber">待收录</span>`;
      } else if (r.hit_rate_pct !== null && r.hit_rate_pct !== undefined) {
        const rv = Number(r.hit_rate_pct);
        rateCell = rv >= 20
          ? `<span class="badge badge-green mono">${rv.toFixed(1)}%</span>`
          : `<strong class="mono">${rv.toFixed(1)}%</strong>`;
      }
      const citsCell = r.is_pending ? "—" : `${fmtNum(r.citations || 0)} 次`;
      return `<tr>
        <td class="mono">${escapeHtml(r.label || r.key || "—")}</td>
        <td><div class="breakdown-row" style="gap:10px;"><div class="bar-track thin" style="min-width:80px;"><div class="bar-fill bar-fill-brand" style="width:${w}%"></div></div><span class="mono" style="min-width:58px;text-align:right;">${fmtNum(r.published || 0)} 篇</span></div></td>
        <td class="num mono">${citedCell}</td>
        <td class="num">${rateCell}</td>
        <td class="num mono">${citsCell}</td>
      </tr>`;
    }).join("") : `<tr><td colspan="5" class="empty-sub">暂无周期数据</td></tr>`;
    host.innerHTML = `
      <div class="section-head">
        <div><h2>日 / 周 / 月 产出与引用率</h2><span class="section-meta">${escapeHtml(sub)}</span></div>
        <div class="pill-group" id="geo-cadence-tabs" role="group" aria-label="统计周期">
          <button class="filter-pill ${mode === "daily" ? "active" : ""}" data-gcad="daily" type="button">按日（14天）</button>
          <button class="filter-pill ${mode === "weekly" ? "active" : ""}" data-gcad="weekly" type="button">按周（8周）</button>
          <button class="filter-pill ${mode === "monthly" ? "active" : ""}" data-gcad="monthly" type="button">按月（9月）</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="ramp-table">
          <thead><tr><th>周期</th><th>发文量</th><th class="num">被 AI 引用</th><th class="num">引用比例</th><th class="num">AI 引用次数</th></tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>`;
    host.querySelectorAll("[data-gcad]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.geoCadence = btn.dataset.gcad;
        renderGeoCadence(state.geo);
      });
    });
  }

  function renderGeo() {
    const data = state.geo;
    if (!data) return;
    const sum = data.summary || {};
    const cad = data.cadence || {};
    const td = cad.today || {};
    const wk = cad.week || {};
    const mo = cad.month || {};
    if ($("geo-meta")) {
      const warn = data.excel_exists === false ? " · 未找到 Excel 文件" : "";
      $("geo-meta").textContent = `${data.excel_file || "—"}${warn} · 更新于 ${fmtTime(data.generated_at)}`;
    }
    if ($("geo-kpi-strip")) {
      const moTag = mo.label ? String(mo.label).slice(5) : "";
      const moBadge = mo.is_record_high ? `<span class="badge badge-green" style="margin-left:6px;vertical-align:middle;">月度新高</span>` : "";
      $("geo-kpi-strip").innerHTML = `
        <div class="kpi-cell">
          <div class="kpi-label">今日发文</div>
          <div class="kpi-val mono">${fmtNum(td.published || 0)}<span class="num-dec"> 篇</span></div>
          <div class="kpi-sub">近7天日均 ${td.avg_daily_7d ?? 0} 篇 · 成熟日均引用率 ${_splitPct(td.avg_hit_rate_pct)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">本周发文（近7天）</div>
          <div class="kpi-val mono">${fmtNum(wk.published || 0)}<span class="num-dec"> 篇</span></div>
          <div class="kpi-sub">已中 ${fmtNum(wk.cited || 0)} 篇 · 8周均引用率 ${_splitPct(wk.avg_weekly_hit_rate_pct)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">本月发文（${escapeHtml(moTag ? `${Number(moTag)}月` : "本月")}）</div>
          <div class="kpi-val mono">${fmtNum(mo.published || 0)}<span class="num-dec"> 篇</span>${moBadge}</div>
          <div class="kpi-sub">已中 ${fmtNum(mo.cited || 0)} 篇（${_splitPct(mo.hit_rate_pct)} · ${fmtNum(mo.citations || 0)} 次）· 9月均 ${_splitPct(mo.avg_monthly_hit_rate_pct)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">累计 AI 战果</div>
          <div class="kpi-val mono">${fmtNum(sum.our_cited_articles || 0)}<span class="num-dec"> 篇</span></div>
          <div class="kpi-sub">共引用 ${fmtNum(sum.total_citations_of_ours || 0)} 次 · 总命中率 ${_splitPct(sum.mature_hit_rate_pct ?? sum.our_citation_hit_rate_pct)} · 品牌占 ${_splitPct(sum.our_share_of_brand_urls_pct)}</div>
        </div>`;
    }
    const citedTab = document.querySelector('#geo-view-tabs [data-gview="cited"]');
    if (citedTab) citedTab.textContent = `被 AI 引用的文章 (${fmtNum(sum.our_cited_articles || 0)})`;
    const ledgerTab = document.querySelector('#geo-view-tabs [data-gview="ledger"]');
    if (ledgerTab) ledgerTab.textContent = `全部已发文章 (${fmtNum(sum.our_ledger_articles || 0)})`;
    renderGeoCadence(data);
    if ($("geo-breakdowns")) {
      const plats = data.platform_breakdown || [];
      const models = data.model_breakdown || [];
      const maxP = Math.max(1, ...plats.map((p) => Number(p.brand_urls || 0)));
      const maxM = Math.max(1, ...models.map((m) => Number(m.citations || m.our_hits || 0)));
      $("geo-breakdowns").innerHTML = `
        <div class="breakdown-col">
          <h3>各平台命中 <span class="section-meta">我方命中 / 品牌总篇数</span></h3>
          ${plats.length ? `<div class="breakdown-list">${plats.slice(0, 10).map((p) => {
            const w = Math.max(2, Math.round((Number(p.brand_urls || 0) / maxP) * 100));
            return `<div class="breakdown-row">
              <span class="breakdown-name">${escapeHtml(p.platform || "未知")}</span>
              <div class="bar-track thin"><div class="bar-fill ${p.our_hits > 0 ? "bar-fill-brand" : "bar-fill-slate"}" style="width:${w}%"></div></div>
              <span class="breakdown-val mono">${fmtNum(p.our_hits || 0)} / ${fmtNum(p.brand_urls || 0)} 篇</span>
            </div>`;
          }).join("")}</div>` : `<div class="empty-sub">暂无平台分布数据</div>`}
        </div>
        <div class="breakdown-col">
          <h3>各 AI 引用次数</h3>
          ${models.length ? `<div class="breakdown-list">${models.slice(0, 10).map((m) => {
            const val = Number(m.citations || m.our_hits || 0);
            const w = Math.max(2, Math.round((val / maxM) * 100));
            return `<div class="breakdown-row">
              <span class="breakdown-name">${escapeHtml(m.model || "未知")}</span>
              <div class="bar-track thin"><div class="bar-fill bar-fill-sage" style="width:${w}%"></div></div>
              <span class="breakdown-val mono">${fmtNum(m.citations || 0)} 次（${fmtNum(m.our_hits || 0)} 篇）</span>
            </div>`;
          }).join("")}</div>` : `<div class="empty-sub">暂无命中我方文章的大模型分布</div>`}
        </div>`;
    }
    renderGeoGapAlerts(data);
    renderGeoTable();
  }

  function _gapTableRows(items) {
    if (!items || !items.length) return `<tr><td colspan="3" class="empty-sub">暂无数据</td></tr>`;
    return items.map((x) => {
      const zero = Number(x.our_urls || 0) === 0;
      const ourBadge = zero
        ? `<span class="badge badge-red mono zero-alert">空白</span>`
        : `<span class="mono">${fmtNum(x.our_cits || 0)} 次</span>`;
      const hintHtml = x.hint ? `<div class="section-meta">${escapeHtml(x.hint)}</div>` : "";
      return `<tr>
        <td><div class="geo-gap-plat">${escapeHtml(x.platform)}</div>${hintHtml}</td>
        <td class="num mono"><strong>${fmtNum(x.comp_only_cits || 0)} 次</strong></td>
        <td class="num">${ourBadge}</td>
      </tr>`;
    }).join("");
  }

  function _gapCard(prioCls, prioTxt, title, sub, items) {
    return `<div class="geo-gap-card">
      <div class="geo-gap-head">
        <div class="inline-row"><span class="badge ${prioCls} mono">${escapeHtml(prioTxt)}</span><h3>${escapeHtml(title)}</h3></div>
        <span class="section-meta">${escapeHtml(sub)}</span>
      </div>
      <table class="geo-gap-table">
        <thead><tr><th>渠道</th><th class="num">竞品独吃</th><th class="num">我方</th></tr></thead>
        <tbody>${_gapTableRows(items)}</tbody>
      </table>
    </div>`;
  }

  function renderGeoGapAlerts(data) {
    const host = $("geo-gap-alerts");
    if (!host) return;
    const ga = data.gap_alerts;
    if (!ga || !ga.groups) {
      host.innerHTML = "";
      return;
    }
    const bm = ga.competitor_benchmark || {};
    const g = ga.groups;
    const allModels = bm.model_gaps || [];
    const behindModels = allModels.filter((m) => m.behind);
    const aheadCount = Math.max(0, allModels.length - behindModels.length);
    const modelChips = behindModels.length
      ? behindModels.map((m) => `<span class="geo-model-chip behind"><strong class="mono">${escapeHtml(m.model)}</strong> · 落后 ${fmtNum(Math.max(0, Number(m.mjj_cits || 0) - Number(m.sf_cits || 0)))} 次（我方 ${fmtNum(m.sf_cits)} 次 vs 卖家精灵 ${fmtNum(m.mjj_cits)} 次）</span>`).join("")
      : `<span class="geo-model-chip ahead">5 大主流 AI 外部引用次数均已领先或持平</span>`;
    const warnBadge = behindModels.length
      ? `<span class="badge badge-red">仅 ${behindModels.length} 个</span>`
      : `<span class="badge badge-sage">全部领先</span>`;
    const warnCopy = behindModels.length
      ? `按外部引用次数对比（已剔除竞品蹭我方文章），其余 ${aheadCount} 个主流 AI 均领先或持平。`
      : `按外部引用次数对比（已剔除竞品蹭我方文章），5 大主流 AI 均领先或持平。`;
    const blogs = g.official_blogs || [];
    const maxBlogCits = Math.max(1, ...blogs.map((b) => Number(b.cits || 0)));
    const blogRows = blogs.map((b) => {
      const w = Math.max(3, Math.round((Number(b.cits || 0) / maxBlogCits) * 100));
      return `<div class="breakdown-row">
        <span class="breakdown-name">${b.is_ours ? `<strong>${escapeHtml(b.platform)}（我方）</strong>` : escapeHtml(b.platform)}</span>
        <div class="bar-track thin"><div class="bar-fill ${b.is_ours ? "bar-fill-brand" : "bar-fill-slate"}" style="width:${w}%"></div></div>
        <span class="breakdown-val mono">${fmtNum(b.cits)} 次</span>
      </div>`;
    }).join("");

    host.innerHTML = `
      <div class="geo-warn-banner">
        <div class="geo-warn-title">当前落后 AI 平台 ${warnBadge}</div>
        <p class="geo-warn-copy">${escapeHtml(warnCopy)}</p>
        <div class="geo-model-gap-chips">${modelChips}</div>
      </div>
      <div class="geo-gap-grid">
        ${_gapCard("badge-red", "P0", "能直接发但还没铺开的平台", "优先补发", g.direct_content)}
        ${_gapCard("badge-red", "P0", "插件商店与开发者目录", "零成本高权重", g.dev_and_stores)}
        ${_gapCard("badge-amber", "P1", "高权重垂类媒体（未入驻）", "商务投稿 / 作者入驻", g.vertical_media)}
        <div class="geo-gap-card">
          <div class="geo-gap-head">
            <div class="inline-row"><span class="badge badge-blue mono">P2</span><h3>官网博客引用对比</h3></div>
            <span class="section-meta">按被 AI 引用次数</span>
          </div>
          <div class="breakdown-list geo-blog-list">${blogRows}</div>
        </div>
      </div>`;
  }

  /* ── 2. SEO 47-Question Matrix & Simulated XHS Note Modal ── */
  async function loadSeo(forceRefresh = false) {
    const btn = $("btn-seo-refresh");
    if (forceRefresh && btn) {
      btn.disabled = true;
      btn.textContent = "实时拉取中…";
    }
    try {
      const data = forceRefresh
        ? await api("/api/console/seo/refresh", { method: "POST", body: {} })
        : await api("/api/console/seo");
      state.seo = data;
      updateSidebarBadges();
      renderSeo();
      if (forceRefresh) {
        const cnt = (data.notes || []).length;
        showToast(`SEO 实时数据已刷新（${cnt} 篇笔记 / ${(data.accounts || []).length} 个账号）`, "ok");
      }
    } finally {
      if (forceRefresh && btn) {
        btn.disabled = false;
        btn.textContent = "刷新实时数据";
      }
    }
  }

  function _getNoteSim(note) {
    const s = note.similarity || {};
    const ref5 = s.ref_overlap_5gram ?? s.ref_5gram_overlap ?? null;
    const hist5 = s.history_overlap_5gram ?? s.history_5gram_overlap ?? null;
    const titleSim = s.title_similarity ?? null;
    const pct = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Number(x) <= 1 ? Number(x) * 100 : Number(x));
    return {
      ref5Pct: pct(ref5),
      hist5Pct: pct(hist5),
      titlePct: pct(titleSim),
      label: s.structure_label || "",
      refTitle: s.ref_title || note.ref_title || "",
      refUrl: s.ref_url || note.ref_url || "",
      refLikes: s.ref_likes ?? note.ref_likes,
      refCollected: s.ref_collected ?? note.ref_collected,
      refHook: s.ref_hook || "",
      visionOverall: s.vision_overall ?? note.vision_overall,
      visionScores: s.vision_scores || note.vision_scores || {},
      visionVerdict: s.vision_verdict || note.vision_verdict || "",
    };
  }

  function openXhsNoteModal(note) {
    const slides = (Array.isArray(note.images) ? note.images : []).map((u) => safeUrl(u)).filter(Boolean);
    let idx = 0;
    const sim = _getNoteSim(note);
    const av = safeUrl(note.account_avatar || note.avatar);
    const acctName = note.account || note.account_id || "SEO 矩阵账号";
    const mono = monogram(acctName);
    const fans = note.account_fans ?? note.fans ?? 0;
    const isDy = String(note.platform || "").toLowerCase().includes("douyin") || String(note.platform || "").includes("抖音");
    const eng = note.metrics || {};
    const likes = eng.likes ?? 0;
    const saves = eng.saves ?? 0;
    const comments = eng.comments ?? 0;
    const reads = eng.reads ?? 0;
    const refUrl = safeUrl(sim.refUrl);
    const pubHref = safeUrl(note.publish_url);
    const tags = Array.isArray(note.tags) ? note.tags.filter(Boolean) : [];
    const visScores = note.vision_scores || sim.visionScores || {};
    const visOverall = note.vision_overall ?? sim.visionOverall;
    const visVerdict = note.vision_verdict || sim.visionVerdict || "";

    const scoreEntries = Object.entries(visScores).filter(([, v]) => Number.isFinite(Number(v)));
    const meterRow = (label, pctVal, cls) => {
      const has = pctVal !== null && Number.isFinite(pctVal);
      const w = has ? Math.max(0, Math.min(100, pctVal)) : 0;
      return `<div class="sim-meter">
        <span>${escapeHtml(label)}</span>
        <div class="bar-track thin"><div class="bar-fill ${cls}" style="width:${w}%"></div></div>
        <strong class="mono">${has ? `${pctVal.toFixed(1)}%` : "—"}</strong>
      </div>`;
    };

    const bodyHtml = `<div class="xhs-modal-grid">
      <div class="xhs-phone">
        <div class="xhs-media-stage" id="xhs-stage">
          ${slides.length
            ? `<img id="xhs-active-img" src="${escapeHtml(slides[0])}" alt="笔记配图" data-fallback="hide">
               <div class="empty-sub hidden" data-fallback-slot="1">配图加载失败</div>
               ${slides.length > 1 ? `<button class="xhs-carousel-btn prev" id="xhs-prev" type="button" aria-label="上一张">‹</button>
               <button class="xhs-carousel-btn next" id="xhs-next" type="button" aria-label="下一张">›</button>
               <div class="xhs-dots" id="xhs-dots">${slides.map((_, i) => `<button class="${i === 0 ? "active" : ""}" type="button" data-xhs-dot="${i}" aria-label="第 ${i + 1} 张"></button>`).join("")}</div>` : ""}`
            : `<div class="empty-sub">暂无配图文件</div>`}
        </div>
      </div>

      <div class="xhs-side" style="padding-bottom:16px;">
        <div class="xhs-note-card">
          <div class="xhs-author-row">
            <div class="xhs-author-info">
              ${av ? `<img class="xhs-avatar" src="${escapeHtml(av)}" alt="" data-fallback="${escapeHtml(mono)}" data-fb-class="xhs-avatar">` : `<span class="xhs-avatar">${escapeHtml(mono)}</span>`}
              <div>
                <div class="xhs-author-name">${escapeHtml(acctName)}</div>
                <div class="xhs-author-sub mono">粉丝 ${fmtNum(fans)} · ${isDy ? "抖音" : "小红书"}${slides.length ? ` · ${slides.length} 图` : ""}</div>
              </div>
            </div>
            <span class="xhs-follow-pill">+ 关注</span>
          </div>

          <h2 class="xhs-title">${escapeHtml(note.title || "未命名笔记")}</h2>
          <div class="xhs-body">${_fmtBodyWithTags(note.body || "")}</div>
          ${tags.length ? `<div class="xhs-tags">${tags.map((t) => `<span>#${escapeHtml(String(t).replace(/^#/, ""))}</span>`).join("")}</div>` : ""}
          <div class="section-meta mono">${escapeHtml(fmtTime(note.published_at || note.publish_date))} · ${escapeHtml(note.recipe_name || note.style_id || "标准管线")}${note.seo_idx ? ` · #${escapeHtml(note.seo_idx)}` : ""}${pubHref ? ` · <a href="${escapeHtml(pubHref)}" target="_blank" rel="noopener">原帖链接</a>` : ""}</div>

          <div class="xhs-engage-bar">
            <div class="xhs-engage-group">
              <span class="xhs-engage-item liked"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.2-4.6-9.5-8.9C.7 8.5 2.7 4.5 6.8 4.5c2.2 0 4 1.2 5.2 2.9 1.2-1.7 3-2.9 5.2-2.9 4.1 0 6.1 4 4.3 7.6C19.2 16.4 12 21 12 21z"/></svg><strong class="mono">${fmtNum(likes)}</strong></span>
              <span class="xhs-engage-item saved"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2l2.9 6.1 6.7.9-4.9 4.7 1.2 6.7L12 17.2 6.1 20.4l1.2-6.7L2.4 9l6.7-.9L12 2z"/></svg><strong class="mono">${fmtNum(saves)}</strong></span>
              <span class="xhs-engage-item"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 12c0 4.4-4 8-9 8-1.4 0-2.7-.3-3.9-.8L3 20l1.4-4.2C3.5 14.7 3 13.4 3 12c0-4.4 4-8 9-8s9 3.6 9 8z"/></svg><strong class="mono">${fmtNum(comments)}</strong></span>
            </div>
            <span class="section-meta mono">阅读 ${fmtNum(reads)}</span>
          </div>
        </div>

        <div class="xhs-sim-card">
          <h4>
            <span>原版对标与相似度核验</span>
            ${sim.label ? `<span class="badge badge-green">${escapeHtml(sim.label)}</span>` : ""}
          </h4>
          ${sim.refTitle ? `<div style="font-size:12.5px;">对标爆款：${refUrl ? `<a href="${escapeHtml(refUrl)}" target="_blank" rel="noopener">${escapeHtml(sim.refTitle)}</a>` : escapeHtml(sim.refTitle)}</div>` : `<div class="section-meta">未记录对标爆款标题</div>`}
          <div class="section-meta mono">原版赞 ${fmtNum(sim.refLikes ?? 0)} · 原版藏 ${fmtNum(sim.refCollected ?? 0)}${sim.refHook ? ` · Hook：${escapeHtml(sim.refHook)}` : ""}</div>
          ${meterRow("5-gram 重合率", sim.ref5Pct, sim.ref5Pct !== null && sim.ref5Pct > 20 ? "bar-fill-amber" : "bar-fill-sage")}
          ${meterRow("标题相似度", sim.titlePct, sim.titlePct !== null && sim.titlePct > 60 ? "bar-fill-amber" : "bar-fill-slate")}
          ${meterRow("历史查重 5g", sim.hist5Pct, sim.hist5Pct !== null && sim.hist5Pct > 20 ? "bar-fill-amber" : "bar-fill-brand")}
          <div class="kv-list">
            <div class="kv-row">
              <span>视觉质量分</span>
              <span class="badge ${Number(visOverall) >= 8 ? "badge-green" : "badge-slate"} mono">${visOverall !== undefined && visOverall !== null && Number.isFinite(Number(visOverall)) ? `${Number(visOverall).toFixed(1)} / 10` : "—"}</span>
            </div>
            ${visVerdict ? `<div class="section-meta" style="padding:6px 0 8px;line-height:1.5;border-bottom:1px solid #EEEDE8;">${escapeHtml(visVerdict)}</div>` : ""}
            ${scoreEntries.length ? `<div class="kv-row"><span>五维明细</span><span class="inline-row" style="justify-content:flex-end;">${scoreEntries.map(([k, v]) => `<span class="badge badge-slate mono">${escapeHtml(k)} ${escapeHtml(v)}</span>`).join("")}</span></div>` : ""}
          </div>
        </div>
      </div>
    </div>`;

    const setSlide = (nextIdx) => {
      if (!slides.length) return;
      idx = (nextIdx + slides.length) % slides.length;
      const img = $("xhs-active-img");
      const fb = document.querySelector("#xhs-stage [data-fallback-slot='1']");
      if (img) {
        img.classList.remove("hidden");
        img.src = slides[idx];
      }
      if (fb) fb.classList.add("hidden");
      $("xhs-dots")?.querySelectorAll("[data-xhs-dot]").forEach((d, i) => d.classList.toggle("active", i === idx));
    };

    openModal(
      isDy ? `抖音图文预览 · ${slides.length} 张图` : `小红书笔记模拟预览 · ${slides.length} 张图`,
      bodyHtml,
      `<span class="section-meta">← / → 切换配图 · Esc 关闭</span><button class="btn btn-secondary btn-sm" type="button" data-close-modal="1">关闭</button>`,
      {
        wide: true,
        onKeyDown: (e) => {
          if (e.key === "ArrowLeft") setSlide(idx - 1);
          if (e.key === "ArrowRight") setSlide(idx + 1);
        },
      }
    );
    $("xhs-prev")?.addEventListener("click", () => setSlide(idx - 1));
    $("xhs-next")?.addEventListener("click", () => setSlide(idx + 1));
    $("xhs-dots")?.querySelectorAll("[data-xhs-dot]").forEach((d) => {
      d.addEventListener("click", () => setSlide(Number(d.dataset.xhsDot)));
    });
  }

  function renderSeoContent() {
    const wrap = $("seo-content-wrap");
    if (!wrap || !state.seo) return;
    document.querySelectorAll("#seo-view-tabs [data-sview]").forEach((b) => {
      b.classList.toggle("active", b.dataset.sview === state.seoView);
    });
    document.querySelectorAll("#seo-platform-filter [data-splat]").forEach((b) => {
      b.classList.toggle("active", b.dataset.splat === state.seoPlatform);
    });
    const kw = (state.seoSearch || "").trim().toLowerCase();
    const plat = state.seoPlatform;
    const matchPlat = (p) => {
      if (plat === "all") return true;
      const low = String(p || "").toLowerCase();
      if (plat === "xiaohongshu") return low.includes("xhs") || low.includes("xiaohongshu") || low.includes("小红书");
      if (plat === "douyin") return low.includes("dy") || low.includes("douyin") || low.includes("抖音");
      return true;
    };
    const prioByIdx = {};
    (state.seo.seo_metrics?.questions || []).forEach((q) => {
      if (q && q.idx !== undefined) prioByIdx[q.idx] = q.priority;
    });

    if (state.seoView === "notes") {
      const all = state.seo.notes || [];
      const rows = all.filter((n) => {
        if (!matchPlat(n.platform)) return false;
        if (!kw) return true;
        return `${n.title} ${n.account} ${n.recipe_name} ${n.style_id} ${n.seo_question} #${n.seo_idx}`.toLowerCase().includes(kw);
      });
      if (!rows.length) {
        wrap.innerHTML = `<div class="empty-state"><p class="empty-title">当前筛选下暂无 SEO 笔记</p></div>`;
        return;
      }
      wrap.innerHTML = `<div class="table-wrap"><table class="ramp-table">
        <thead><tr>
          <th>笔记</th>
          <th>账号 / 实时粉丝</th>
          <th>平台 / 时间</th>
          <th>对应 47 题</th>
          <th>风格管线</th>
          <th>与原版相似度</th>
          <th class="num">阅 / 赞 / 藏 / 评</th>
          <th>操作</th>
        </tr></thead>
        <tbody>
          ${rows.map((n, i) => {
            const thumb = safeUrl((n.images || [])[0] || n.cover_url);
            const thumbHtml = thumb
              ? `<img class="cell-thumb" src="${escapeHtml(thumb)}" alt="" data-fallback="图" data-fb-class="cell-thumb">`
              : `<span class="cell-thumb" style="display:inline-grid;place-items:center;color:#8A8982;font-size:11px;">图</span>`;
            const sim = _getNoteSim(n);
            const eng = n.metrics || {};
            const qIdx = n.seo_idx;
            const qPrio = qIdx !== null && qIdx !== undefined ? prioByIdx[qIdx] : "";
            const pubBadge = n.publish_state === "live"
              ? `<span class="badge badge-green">已出数</span>`
              : n.publish_state === "scheduled"
                ? `<span class="badge badge-blue">定时待发</span>`
                : n.publish_state === "pending_sync"
                  ? `<span class="badge badge-amber">已发待抓回</span>`
                  : `<span class="badge badge-slate">未提交</span>`;
            const metricText = n.publish_state === "live"
              ? `${fmtNum(eng.reads ?? 0)} / ${fmtNum(eng.likes ?? 0)} / ${fmtNum(eng.saves ?? 0)} / ${fmtNum(eng.comments ?? 0)}`
              : "—";
            return `<tr>
              <td><div class="cell-entity">${thumbHtml}<div><div>${escapeHtml(n.title || "未命名")}</div><div class="section-meta inline-row">${pubBadge}<span>${escapeHtml(n.image_count ? `${n.image_count} 图` : n.scope || "")}</span></div></div></div></td>
              <td><div>${escapeHtml(n.account || n.account_id || "—")}</div><div class="section-meta mono">粉丝 ${fmtNum(n.account_fans ?? 0)}</div></td>
              <td><div>${platformBadge(n.platform)}</div><div class="section-meta mono">${escapeHtml(fmtTime(n.published_at || n.publish_date).slice(0, 16))}</div></td>
              <td><div class="inline-row"><span class="mono">${qIdx != null ? `#${escapeHtml(qIdx)}` : "—"}</span>${qPrio ? _prioBadge(qPrio) : ""}</div><div class="section-meta" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(n.seo_question || "")}</div></td>
              <td><span class="badge badge-slate">${escapeHtml(n.recipe_name || n.style_id || "—")}</span>${n.vision_overall != null ? `<div class="section-meta mono">视觉 ${escapeHtml(n.vision_overall)}</div>` : ""}</td>
              <td class="mono"><div>5g ${sim.ref5Pct !== null ? `${sim.ref5Pct.toFixed(1)}%` : "—"}</div><div class="section-meta">标题 ${sim.titlePct !== null ? `${sim.titlePct.toFixed(0)}%` : "—"}</div></td>
              <td class="num mono">${metricText}</td>
              <td><button class="btn btn-secondary btn-sm" type="button" data-view-note="${i}">查看笔记</button></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table></div>`;
      bindImgFallbacks(wrap);
      wrap.querySelectorAll("[data-view-note]").forEach((btn) => {
        btn.addEventListener("click", () => openXhsNoteModal(rows[Number(btn.dataset.viewNote)]));
      });
      return;
    }

    if (state.seoView === "accounts") {
      const all = state.seo.accounts || [];
      const rows = all.filter((a) => matchPlat(a.platform) && (!kw || `${a.name} ${a.id} ${a.stance}`.toLowerCase().includes(kw)));
      wrap.innerHTML = rows.length
        ? `<div class="table-wrap"><table class="ramp-table"><thead><tr><th>账号</th><th>平台</th><th>状态</th><th class="num">实时粉丝</th><th class="num">每日限额</th><th class="num">累计笔记</th><th>人设定位</th></tr></thead><tbody>
          ${rows.map((a) => {
            const av = safeUrl(a.avatar);
            const mono = monogram(a.name || a.id);
            const avHtml = av ? `<img class="avatar-sm" src="${escapeHtml(av)}" alt="" data-fallback="${escapeHtml(mono)}" data-fb-class="avatar-sm">` : `<span class="avatar-sm">${escapeHtml(mono)}</span>`;
            return `<tr>
              <td><div class="cell-entity">${avHtml}<div><div>${escapeHtml(a.name || a.id)}</div><div class="pipeline-item-id">${escapeHtml(a.id || a.yxer_id || "")}</div></div></div></td>
              <td>${platformBadge(a.platform)}</td>
              <td><span class="inline-row"><span class="dot ${a.online ? "dot-green" : "dot-muted"}"></span>${a.online ? "在线" : "离线"}</span></td>
              <td class="num mono">${fmtNum(a.fans || 0)}</td>
              <td class="num mono">${fmtNum(a.daily_limit ?? 0)}</td>
              <td class="num mono">${fmtNum(a.notes_count ?? 0)}</td>
              <td><div class="section-meta">${escapeHtml(a.stance || "—")}</div></td>
            </tr>`;
          }).join("")}</tbody></table></div>`
        : `<div class="empty-state"><p class="empty-title">暂无 SEO 账号</p></div>`;
      bindImgFallbacks(wrap);
      return;
    }

    const questions = state.seo.seo_metrics?.questions || [];
    const rows = kw ? questions.filter((q) => `${q.idx} ${q.q} ${q.cluster} ${q.priority}`.toLowerCase().includes(kw)) : questions;
    wrap.innerHTML = rows.length
      ? `<div class="table-wrap"><table class="ramp-table"><thead><tr><th>#</th><th>问题</th><th>簇</th><th>优先级</th><th class="num">本轮 / 上轮</th><th class="num">抖 / 红 / 微</th><th class="num">已发笔记</th></tr></thead><tbody>
        ${rows.map((q) => {
          const p = q.platforms || {};
          const dy = typeof p.dy === "object" ? (p.dy?.cur ?? 0) : (p.dy ?? 0);
          const xhs = typeof p.xhs === "object" ? (p.xhs?.cur ?? 0) : (p.xhs ?? 0);
          const wx = typeof p.wx === "object" ? (p.wx?.cur ?? 0) : (p.wx ?? 0);
          const nCnt = Number(q.note_count ?? 0);
          return `<tr>
            <td class="mono">${escapeHtml(q.idx)}</td>
            <td><div>${escapeHtml(q.q)}</div>${q.reason ? `<div class="section-meta">${escapeHtml(q.reason)}</div>` : ""}</td>
            <td><span class="badge badge-slate">${escapeHtml(q.cluster || "—")}</span></td>
            <td>${_prioBadge(q.priority)}</td>
            <td class="num mono">${fmtNum(q.cur_hits ?? 0)} / ${fmtNum(q.prev_hits ?? 0)}</td>
            <td class="num mono">${fmtNum(dy)} / ${fmtNum(xhs)} / ${fmtNum(wx)}</td>
            <td class="num mono">${nCnt > 0 ? `<span class="badge badge-green">${nCnt}</span>` : "0"}</td>
          </tr>`;
        }).join("")}</tbody></table></div>`
      : `<div class="empty-state"><p class="empty-title">暂无 SEO 问题记录</p></div>`;
  }

  function renderSeo() {
    const data = state.seo;
    if (!data) return;
    const sm = data.seo_metrics || {};
    const counts = sm.counts || {};
    const notes = data.notes || [];
    const totalQ = Number(sm.total_questions || (sm.questions || []).length || 47);
    const covered = Number(sm.covered_by_notes || 0);
    const scored = notes.map((n) => Number(n.vision_overall ?? _getNoteSim(n).visionOverall)).filter((x) => Number.isFinite(x) && x > 0);
    const avgVision = data.summary?.avg_vision_score ?? (scored.length ? scored.reduce((a, b) => a + b, 0) / scored.length : null);

    if ($("seo-meta")) {
      $("seo-meta").textContent = `${sm.source || "viral-studio"} · 轮次 ${sm.round_current || "—"} vs ${sm.round_previous || "—"} · 刷新于 ${fmtTime(data.refreshed_at || data.generated_at)}`;
    }
    if ($("seo-kpi-strip")) {
      const covPct = totalQ ? (covered / totalQ) * 100 : 0;
      $("seo-kpi-strip").innerHTML = `
        <div class="kpi-cell">
          <div class="kpi-label">47 题已覆盖进度</div>
          <div class="kpi-val mono">${fmtNum(covered)}<span class="num-dec"> / ${fmtNum(totalQ)}</span></div>
          <div class="kpi-sub">覆盖率 ${fmtNumDec(covPct, 1, "%")}</div>
          <div class="bar-track thin" style="margin-top:6px;"><div class="bar-fill bar-fill-brand" style="width:${Math.min(100, covPct)}%"></div></div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">P0 / P1 待攻重点</div>
          <div class="kpi-val mono">${fmtNum(counts.P0 || 0)}<span class="num-dec"> / ${fmtNum(counts.P1 || 0)}</span></div>
          <div class="kpi-sub">P2 ${fmtNum(counts.P2 || 0)} · P3 ${fmtNum(counts.P3 || 0)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">已出数笔记 / 累计阅读</div>
          <div class="kpi-val mono">${fmtNum(data.summary?.live_published_count ?? 0)}<span class="num-dec"> 篇 · ${fmtNum(data.summary?.total_reads ?? 0)} 阅</span></div>
          <div class="kpi-sub">赞 ${fmtNum(data.summary?.total_likes ?? 0)} · 藏 ${fmtNum(data.summary?.total_saves ?? 0)} · 定时 ${fmtNum(data.summary?.scheduled_count ?? 0)} · 待发 ${fmtNum(data.summary?.unpublished_count ?? 0)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">平均视觉质量分</div>
          <div class="kpi-val mono">${avgVision !== null ? fmtNumDec(avgVision, 1) : "—"}</div>
          <div class="kpi-sub">已有视觉评分 ${scored.length} 篇</div>
        </div>`;
    }

    if ($("seo-pipelines-strip")) {
      const pipes = data.pipelines || {};
      const statsByStyle = {};
      notes.forEach((n) => {
        const sid = n.style_id;
        if (!sid) return;
        if (!statsByStyle[sid]) statsByStyle[sid] = { count: 0, scores: [] };
        statsByStyle[sid].count += 1;
        if (Number.isFinite(Number(n.vision_overall)) && Number(n.vision_overall) > 0) {
          statsByStyle[sid].scores.push(Number(n.vision_overall));
        }
      });
      const renderPipeCol = (title, cnt, list, fillCls) => {
        const rows = Array.isArray(list) ? list : [];
        const maxC = Math.max(1, ...rows.map((r) => statsByStyle[r.id]?.count || 0));
        return `<div class="pipeline-col">
          <div class="pipeline-col-head">
            <h3>${escapeHtml(title)}</h3>
            <span class="section-meta mono">现役 ${fmtNum(cnt ?? rows.length)} 种</span>
          </div>
          ${rows.length ? `<div class="pipeline-list">${rows.map((p) => {
            const st = statsByStyle[p.id] || { count: 0, scores: [] };
            const avgS = st.scores.length ? st.scores.reduce((a, b) => a + b, 0) / st.scores.length : null;
            const w = st.count ? Math.max(6, Math.round((st.count / maxC) * 100)) : 0;
            const retiredTag = p.status === "retired" ? ` <span class="badge badge-slate">已停用</span>` : "";
            return `<div class="pipeline-item">
              <div><span class="pipeline-item-name">${escapeHtml(p.name || p.id)}</span>${retiredTag}<span class="pipeline-item-id">${escapeHtml(p.id || "")}</span></div>
              <div class="bar-track thin"><div class="bar-fill ${fillCls}" style="width:${w}%"></div></div>
              <span class="pipeline-item-stat mono">${fmtNum(st.count)} 篇${avgS !== null ? ` · ${avgS.toFixed(1)}` : ""}</span>
            </div>`;
          }).join("")}</div>` : `<div class="empty-sub">暂无管线</div>`}
        </div>`;
      };
      $("seo-pipelines-strip").innerHTML = `
        ${renderPipeCol("小红书风格管线", pipes.active_xhs_count ?? pipes.xhs_count, pipes.xhs, "bar-fill-amber")}
        ${renderPipeCol("抖音风格管线", pipes.active_douyin_count ?? pipes.douyin_count, pipes.douyin, "bar-fill-slate")}`;
    }
    renderSeoContent();
  }

  /* ── 3. WeChat Official Draft Box & Topic Dedup View ── */
  async function loadWechat(forceRefresh = false) {
    const data = await api(`/api/console/wechat${forceRefresh ? "?refresh=1" : ""}`);
    state.wechat = data;
    const batches = data.batches || [];
    if (!state.wechatDay || !batches.some((b) => b.day === state.wechatDay)) {
      state.wechatDay = batches[0]?.day || "";
    }
    const curBatch = batches.find((b) => b.day === state.wechatDay);
    const arts = curBatch?.articles || [];
    if (!state.wechatSlot || !arts.some((a) => a.slot === state.wechatSlot)) {
      state.wechatSlot = arts[0]?.slot || "";
    }
    updateSidebarBadges();
    renderWechat();
  }

  function renderWechatContent() {
    const wrap = $("wechat-content-wrap");
    if (!wrap || !state.wechat) return;
    document.querySelectorAll("#wechat-view-tabs [data-wview]").forEach((b) => {
      b.classList.toggle("active", b.dataset.wview === state.wechatView);
    });
    const batches = state.wechat.batches || [];
    const curBatch = batches.find((b) => b.day === state.wechatDay) || batches[0];

    if (state.wechatView === "drafts") {
      const arts = curBatch?.articles || [];
      if (!arts.length) {
        wrap.innerHTML = `<div class="empty-state"><p class="empty-title">该日期暂无公众号稿件</p><p class="empty-sub">请选择其他日期或点击「同步最新稿件」。</p></div>`;
        return;
      }
      const hero = arts.find((a) => a.is_hero) || arts[0];
      const subs = arts.filter((a) => a !== hero);
      const selected = arts.find((a) => a.slot === state.wechatSlot) || hero;
      const selDup = _dupLabel(selected.duplicate_check);
      const previewUrl = safeUrl(selected.preview_url || `/api/console/wechat/preview?day=${encodeURIComponent(curBatch.day)}&slot=${encodeURIComponent(selected.slot)}`);
      const heroCover = safeUrl(hero.cover_url);
      const dupReasons = (Array.isArray(selected.duplicate_check?.matches) ? selected.duplicate_check.matches : [])
        .filter((m) => m && m !== selected.duplicate_check?.reason);
      const pubCnt = curBatch.published?.count;

      wrap.innerHTML = `<div class="wx-split">
        <div class="wx-draft-box">
          <div class="wx-draft-head">
            <span><strong>Sorftime跨境笔记</strong> · <span class="mono">${escapeHtml(curBatch.day)}</span></span>
            <span class="wx-draft-status">${pubCnt ? `已推草稿 ${pubCnt} 篇` : "草稿箱预览"}</span>
          </div>
          <button class="wx-hero-card ${selected.slot === hero.slot ? "active" : ""}" type="button" data-wx-slot="${escapeHtml(hero.slot)}">
            ${heroCover ? `<img class="wx-hero-cover" src="${escapeHtml(heroCover)}" alt="" data-fallback="hide"><div class="empty-sub hidden" data-fallback-slot="1">头条封面</div>` : `<div class="empty-sub" style="padding:48px 0;">头条封面</div>`}
            <div class="wx-hero-mask">
              <div class="wx-hero-title">${escapeHtml(hero.title || hero.slot)}</div>
              <div class="wx-hero-meta"><span class="badge ${_dupLabel(hero.duplicate_check).cls}">${_dupLabel(hero.duplicate_check).text}</span><span>头条 · ${escapeHtml(hero.arch || hero.slot)}</span></div>
            </div>
          </button>
          <div>
            ${subs.map((a) => {
              const cv = safeUrl(a.cover_url);
              const d = _dupLabel(a.duplicate_check);
              return `<button class="wx-sub-row ${selected.slot === a.slot ? "active" : ""}" type="button" data-wx-slot="${escapeHtml(a.slot)}">
                <div class="wx-sub-info">
                  <div class="wx-sub-title">${escapeHtml(a.title || a.slot)}</div>
                  <div class="inline-row"><span class="badge ${d.cls}">${d.text}</span><span class="section-meta">${escapeHtml(a.arch || a.slot)}</span></div>
                </div>
                ${cv ? `<img class="wx-sub-thumb" src="${escapeHtml(cv)}" alt="" data-fallback="图" data-fb-class="wx-sub-thumb">` : `<span class="wx-sub-thumb" style="display:inline-grid;place-items:center;color:#8A8982;font-size:11px;">图</span>`}
              </button>`;
            }).join("")}
          </div>
        </div>

        <div class="wx-reader-shell">
          <div class="wx-reader-bar">
            <div style="min-width:0;flex:1;">
              <strong style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(selected.title || selected.slot)}</strong>
              <span class="mono section-meta">${escapeHtml(selected.slot)} · ${escapeHtml(selected.arch || "标准")}</span>
            </div>
            <div class="inline-row">
              <div class="seg-control">
                <button class="seg-btn ${state.wechatPreviewMode === "phone" ? "active" : ""}" type="button" data-wx-pmode="phone">手机宽</button>
                <button class="seg-btn ${state.wechatPreviewMode === "desktop" ? "active" : ""}" type="button" data-wx-pmode="desktop">桌面宽</button>
              </div>
              ${previewUrl ? `<a class="btn btn-ghost btn-sm" href="${escapeHtml(previewUrl)}" target="_blank" rel="noopener">新窗口预览</a>` : ""}
            </div>
          </div>
          <div class="wx-reader-stage">
            ${previewUrl ? `<iframe class="wx-reader-frame ${state.wechatPreviewMode === "desktop" ? "desktop" : ""}" id="wx-reader-frame" sandbox="allow-same-origin" src="${escapeHtml(previewUrl)}" title="公众号文章预览"></iframe>` : `<div class="empty-state"><p class="empty-sub">无可用预览链接</p></div>`}
          </div>
          <div class="wx-audit-panel">
            <div class="${selDup.ok ? "callout-ok" : "callout-amber"}" style="margin-bottom:0;">
              <strong>${selDup.text}：</strong>${escapeHtml(selected.duplicate_check?.reason || (selDup.ok ? "未检测到跨日或同批话题冲突" : "检测到历史相似话题，建议核查"))}
              ${dupReasons.length ? `<span class="mono">（${escapeHtml(dupReasons.slice(0, 2).join(" / "))}）</span>` : ""}
            </div>
            <div class="inline-row">
              ${badgeFromObj(selected.blind_review, "盲审")}
              ${_imgAuditBadge(selected.image_audit)}
              ${selected.source_url && safeUrl(selected.source_url) ? `<a class="mono" href="${escapeHtml(safeUrl(selected.source_url))}" target="_blank" rel="noopener">查看来源链接</a>` : ""}
            </div>
            ${selected.approval_id ? `<div class="decision-bar"><div class="decision-row">
              <input class="decision-input" id="wx-decision-note" type="text" placeholder="发现问题？写一句修改意见，打回给 Orca AI 重写并重推草稿箱">
              <button class="btn btn-secondary btn-sm" id="wx-btn-review" type="button">重新独立复核</button>
              <button class="btn btn-danger-outline btn-sm" id="wx-btn-revise" type="button">打回 AI 重写</button>
              <button class="btn btn-success btn-sm" id="wx-btn-approve" type="button">标记已阅</button>
            </div></div>` : `<div class="section-meta">该稿件暂无关联审批单（纯历史归档预览）。</div>`}
          </div>
        </div>
      </div>`;
      bindImgFallbacks(wrap);
      wrap.querySelectorAll("[data-wx-slot]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.wechatSlot = btn.dataset.wxSlot;
          renderWechatContent();
        });
      });
      wrap.querySelectorAll("[data-wx-pmode]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.wechatPreviewMode = btn.dataset.wxPmode;
          wrap.querySelectorAll("[data-wx-pmode]").forEach((b) => b.classList.toggle("active", b === btn));
          $("wx-reader-frame")?.classList.toggle("desktop", state.wechatPreviewMode === "desktop");
        });
      });
      const aid = selected.approval_id;
      if (aid) {
        $("wx-btn-review")?.addEventListener("click", async () => {
          try {
            showToast("正在执行独立复核…", "info");
            await api(`/api/approvals/${encodeURIComponent(aid)}/review`, { method: "POST", body: {} });
            showToast("独立复核完成", "ok");
            await loadWechat(true);
          } catch (err) { showToast(err.message, "err"); setGlobalError(err.message); }
        });
        $("wx-btn-revise")?.addEventListener("click", async () => {
          const feedback = ($("wx-decision-note")?.value || "").trim();
          if (!feedback) return showToast("请先输入修改意见", "warn");
          try {
            showToast("正在打回给 Orca AI 重写…", "info");
            const res = await api(`/api/approvals/${encodeURIComponent(aid)}/revise`, { method: "POST", body: { feedback, agent: "antigravity" } });
            openModal("已派发 Orca AI 重写任务", `<pre class="json-box">${escapeHtml(safeJson(res))}</pre>`);
            await loadWechat(true);
          } catch (err) { showToast(err.message, "err"); setGlobalError(err.message); }
        });
        $("wx-btn-approve")?.addEventListener("click", async () => {
          try {
            await api(`/api/approvals/${encodeURIComponent(aid)}/decide`, { method: "POST", body: { decision: "approve", note: "人工已抽检无误", execute_push: false } });
            showToast("已标记为已阅", "ok");
            await Promise.all([loadWechat(true), S.loadBootstrap()]);
          } catch (err) { showToast(err.message, "err"); }
        });
      }
      return;
    }

    if (state.wechatView === "topics") {
      const rows = state.wechat.topic_history || [];
      wrap.innerHTML = rows.length
        ? `<div class="table-wrap"><table class="ramp-table"><thead><tr><th>日期</th><th>槽位</th><th>文章标题</th><th>话题分类</th><th>架构</th><th>来源 URL</th><th>查重结论</th></tr></thead><tbody>
          ${rows.map((r) => {
            const d = _dupLabel(r.duplicate_check);
            const src = safeUrl(r.source_url);
            return `<tr>
              <td class="mono">${escapeHtml(r.day || "—")}</td>
              <td class="mono">${escapeHtml(r.slot || "—")}</td>
              <td>${escapeHtml(r.title || "—")}</td>
              <td>${escapeHtml(r.topic || "—")}</td>
              <td><span class="badge badge-slate mono">${escapeHtml(r.arch || "—")}</span></td>
              <td>${src ? `<a class="mono" href="${escapeHtml(src)}" target="_blank" rel="noopener">来源</a>` : "—"}</td>
              <td><span class="badge ${d.cls}">${d.text}</span>${r.duplicate_check?.reason ? `<div class="section-meta">${escapeHtml(r.duplicate_check.reason)}</div>` : ""}</td>
            </tr>`;
          }).join("")}</tbody></table></div>`
        : `<div class="empty-state"><p class="empty-title">暂无话题历史台账</p></div>`;
      return;
    }

    const hatcher = state.wechat.hatcher_recent || [];
    wrap.innerHTML = hatcher.length
      ? `<div class="table-wrap"><table class="ramp-table"><thead><tr><th>孵化器产物</th><th>类型</th><th>正文</th><th>审批状态</th><th>预览</th></tr></thead><tbody>
        ${hatcher.map((h) => {
          const pv = safeUrl(h.preview_url);
          return `<tr>
            <td><strong>${escapeHtml(h.name || "—")}</strong></td>
            <td><span class="badge badge-slate">${h.is_dir ? "目录" : "文件"}</span></td>
            <td>${h.has_article ? `<span class="badge badge-green">含 HTML</span>` : `<span class="badge badge-slate">无</span>`}</td>
            <td>${h.approval_status ? renderStatusBadge(h.approval_status) : `<span class="section-meta">无审批单</span>`}</td>
            <td>${pv ? `<a href="${escapeHtml(pv)}" target="_blank" rel="noopener">预览</a>` : "—"}</td>
          </tr>`;
        }).join("")}</tbody></table></div>`
      : `<div class="empty-state"><p class="empty-title">暂无孵化器公众号近期产物</p></div>`;
  }

  function renderWechat() {
    const data = state.wechat;
    if (!data) return;
    const batches = data.batches || [];
    const curBatch = batches.find((b) => b.day === state.wechatDay) || batches[0];
    const sum = data.summary || {};
    const dedupUrls = sum.dedup_urls_count ?? data.ledgers?.dedup_urls_count ?? 0;
    const dedupFeats = sum.feature_entries_count ?? data.ledgers?.feature_count ?? 0;
    const dupCnt = Number(sum.duplicate_count ?? 0);
    const simCnt = Number(sum.similar_count ?? 0);
    const dupAlerts = dupCnt + simCnt;

    if ($("wechat-meta")) {
      $("wechat-meta").textContent = `历史 ${batches.length} 天 · 去重库 ${fmtNum(dedupUrls)} URL / ${fmtNum(dedupFeats)} 功能 · 更新于 ${fmtTime(data.generated_at)}`;
    }
    if ($("wechat-kpi-strip")) {
      $("wechat-kpi-strip").innerHTML = `
        <div class="kpi-cell">
          <div class="kpi-label">当前批次篇数</div>
          <div class="kpi-val mono">${fmtNum(curBatch?.articles?.length || 0)}<span class="num-dec"> 篇</span></div>
          <div class="kpi-sub">批次日期 ${escapeHtml(curBatch?.day || "—")}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">历史覆盖天数</div>
          <div class="kpi-val mono">${fmtNum(batches.length)}</div>
          <div class="kpi-sub">累计台账 ${(data.topic_history || []).length} 篇</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">去重库 URL / 功能数</div>
          <div class="kpi-val mono">${fmtNum(dedupUrls)}<span class="num-dec"> / ${fmtNum(dedupFeats)}</span></div>
          <div class="kpi-sub">跨日话题防重底库</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-label">话题重复预警数</div>
          <div class="kpi-val mono">${fmtNum(dupAlerts)}</div>
          <div class="kpi-sub">${dupAlerts === 0 ? "全部批次话题唯一" : `重复 ${dupCnt} · 相似 ${simCnt}`}</div>
        </div>`;
    }
    const sel = $("wechat-day-select");
    if (sel) {
      sel.innerHTML = batches.map((b) => `<option value="${escapeHtml(b.day)}" ${b.day === state.wechatDay ? "selected" : ""}>${escapeHtml(b.day)}（${(b.articles || []).length} 篇）</option>`).join("");
    }
    renderWechatContent();
  }

  /* ── Shared Actions & Monthly Tool Modals ── */
  async function syncApprovals() {
    try {
      showToast("正在同步最新交付记录…", "info");
      await api("/api/actions/run", { method: "POST", body: { project_id: "wechat_official", action: "sync_approvals", dry_run: true } });
      await Promise.all([S.loadBootstrap(), loadWechat(true)]);
      showToast("同步完成", "ok");
    } catch (err) {
      showToast(err.message, "err");
      setGlobalError(err.message);
    }
  }

  function openRecapModal() {
    const m = new Date().getMonth() + 1;
    openModal(
      "月度大事记生成器（7 条硬规范检查）",
      `<div class="form-grid"><div class="form-row"><label>月份</label><input class="input mono" id="recap-month" type="number" min="1" max="12" value="${m}"></div><div class="form-row"><label>一、软件更新</label><textarea class="textarea" id="recap-prod"></textarea></div><div class="form-row"><label>二、销售</label><textarea class="textarea" id="recap-sales"></textarea></div><div class="form-row"><label>三、孵化器</label><textarea class="textarea" id="recap-hatch"></textarea></div><div id="recap-output"></div></div>`,
      `<button class="btn btn-secondary btn-sm" data-close-modal="1">取消</button><button class="btn btn-primary btn-sm" id="btn-gen-recap">生成并检查</button>`
    );
    $("btn-gen-recap")?.addEventListener("click", async () => {
      try {
        const res = await api("/api/skills/recap", { method: "POST", body: { month: Number($("recap-month").value), product_facts: $("recap-prod").value, sales_facts: $("recap-sales").value, hatcher_facts: $("recap-hatch").value, write_file: false } });
        $("recap-output").innerHTML = `<pre class="json-box">${escapeHtml(res.draft || safeJson(res))}</pre>`;
      } catch (err) { $("recap-output").innerHTML = `<div class="error-banner">${escapeHtml(err.message)}</div>`; }
    });
  }

  function openKpiModal() {
    const d = new Date(), ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    openModal(
      "月度 KPI Excel 更新器",
      `<div class="form-grid"><div class="form-row"><label>目标月份</label><input class="input mono" id="kpi-month" value="${escapeHtml(ym)}"></div><div class="form-row"><label>模板路径（可选）</label><input class="input mono" id="kpi-tpl"></div><div class="form-row"><label>GEO PDF 路径（可选）</label><input class="input mono" id="kpi-pdf"></div><pre class="json-box">${escapeHtml(safeJson(state.overview?.kpi || {}))}</pre><div id="kpi-output"></div></div>`,
      `<button class="btn btn-secondary btn-sm" data-close-modal="1">关闭</button><button class="btn btn-primary btn-sm" id="btn-run-kpi">预演</button>`
    );
    $("btn-run-kpi")?.addEventListener("click", async () => {
      try {
        const res = await api("/api/skills/kpi", { method: "POST", body: { target_month: $("kpi-month").value.trim(), template_path: $("kpi-tpl").value.trim(), pdf_path: $("kpi-pdf").value.trim(), dry_run: true } });
        $("kpi-output").innerHTML = `<pre class="json-box">${escapeHtml(safeJson(res))}</pre>`;
      } catch (err) { $("kpi-output").innerHTML = `<div class="error-banner">${escapeHtml(err.message)}</div>`; }
    });
  }

  function bindDeliveryEvents() {
    $("btn-geo-refresh")?.addEventListener("click", () => loadGeo(true).catch((e) => setGlobalError(e.message)));
    document.querySelectorAll("#geo-view-tabs [data-gview]").forEach((b) => {
      b.addEventListener("click", () => { state.geoView = b.dataset.gview; renderGeoTable(); });
    });
    $("geo-search-input")?.addEventListener("input", (e) => { state.geoSearch = e.target.value; renderGeoTable(); });

    $("btn-seo-refresh")?.addEventListener("click", () => loadSeo(true).catch((e) => setGlobalError(e.message)));
    document.querySelectorAll("#seo-view-tabs [data-sview]").forEach((b) => {
      b.addEventListener("click", () => { state.seoView = b.dataset.sview; renderSeoContent(); });
    });
    document.querySelectorAll("#seo-platform-filter [data-splat]").forEach((b) => {
      b.addEventListener("click", () => { state.seoPlatform = b.dataset.splat; renderSeoContent(); });
    });
    $("seo-search-input")?.addEventListener("input", (e) => { state.seoSearch = e.target.value; renderSeoContent(); });

    $("btn-wechat-sync")?.addEventListener("click", syncApprovals);
    document.querySelectorAll("#wechat-view-tabs [data-wview]").forEach((b) => {
      b.addEventListener("click", () => { state.wechatView = b.dataset.wview; renderWechatContent(); });
    });
    $("wechat-day-select")?.addEventListener("change", (e) => {
      state.wechatDay = e.target.value;
      const curBatch = (state.wechat?.batches || []).find((b) => b.day === state.wechatDay);
      state.wechatSlot = curBatch?.articles?.[0]?.slot || "";
      renderWechat();
    });
  }

  Object.assign(S, { loadGeo, loadSeo, loadWechat, syncApprovals, openRecapModal, openKpiModal, bindDeliveryEvents });
})();
