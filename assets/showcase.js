/* Encrypted read-only showcase shim for GitHub Pages static deployment. */
(function () {
  "use strict";

  window.__SORFTIME_SHOWCASE__ = true;

  const SESSION_PW_KEY = "sf_showcase_pw";
  const MAGIC = [0x53, 0x46, 0x4f, 0x53, 0x31]; // "SFOS1"
  const SALT_LEN = 16;
  const IV_LEN = 12;
  const PBKDF2_ITERS = 200000;
  const LOCK_TITLE = "只读展示模式，不可操作";

  const RO_SELECTORS = [
    "#btn-refresh-all",
    "#btn-kill-switch",
    "#btn-kill-reset",
    "#btn-open-recap",
    "#btn-open-kpi",
    "#btn-matrix-refresh",
    "#btn-geo-refresh",
    "#btn-seo-refresh",
    "#btn-wechat-sync",
    "#btn-sched-refresh",
    "#wx-decision-note",
    "#wx-btn-review",
    "#wx-btn-revise",
    "#wx-btn-approve",
    "input[data-toggle-job]",
    "button[data-run-id]",
  ].join(",");

  const origFetch = window.fetch.bind(window);
  let encCachePromise = null;
  let resolveUnlock = null;
  let decryptedApi = null;
  let unlocked = false;

  const unlockPromise = new Promise((resolve) => {
    resolveUnlock = resolve;
  });

  function injectStyles() {
    if (document.getElementById("showcase-styles")) return;
    const style = document.createElement("style");
    style.id = "showcase-styles";
    style.textContent = `
      .showcase-gate {
        position: fixed; inset: 0; z-index: 9999;
        display: flex; align-items: center; justify-content: center;
        background: #F4F3EE; padding: 20px;
      }
      .showcase-card {
        width: 100%; max-width: 390px; background: #FFFFFF;
        border: 1px solid #E5E4DF; border-radius: 10px;
        padding: 28px 26px 24px;
        box-shadow: 0 12px 32px rgba(24, 24, 22, 0.08);
      }
      .showcase-head {
        display: flex; align-items: center; gap: 11px; margin-bottom: 18px;
      }
      .showcase-title { font-size: 16px; font-weight: 600; color: #181816; margin: 0; }
      .showcase-sub { font-size: 12.5px; color: #6E6D66; margin: 2px 0 0; }
      .showcase-input {
        width: 100%; box-sizing: border-box; height: 40px; padding: 0 12px;
        border: 1px solid #D8D7D0; border-radius: 6px; font-size: 14px;
        color: #181816; background: #FFFFFF; outline: none;
      }
      .showcase-input:focus { border-color: #181816; }
      .showcase-btn {
        width: 100%; height: 40px; margin-top: 12px; border: 0; border-radius: 6px;
        background: #181816; color: #FFFFFF; font-size: 14px; font-weight: 500;
        cursor: pointer;
      }
      .showcase-btn:disabled { opacity: 0.6; cursor: wait; }
      .showcase-err {
        min-height: 18px; margin-top: 10px; font-size: 12.5px; color: #B83B32;
      }
      .showcase-foot {
        margin-top: 14px; font-size: 11.5px; color: #8A8982; line-height: 1.5;
      }
      .showcase-ro-pill {
        margin: 0 12px 10px; padding: 6px 9px; border-radius: 6px;
        background: #ECEAE3; border: 1px solid #DFDDD5;
        display: flex; align-items: center; justify-content: space-between; gap: 6px;
        font-size: 11.5px; color: #4A4943;
      }
      .showcase-lock-btn {
        border: 0; background: transparent; color: #181816; font-size: 11.5px;
        font-weight: 500; cursor: pointer; padding: 1px 4px; border-radius: 4px;
      }
      .showcase-lock-btn:hover { background: #DFDDD5; }
      .showcase-ro-disabled,
      .showcase-ro-disabled * {
        opacity: 0.58;
        cursor: not-allowed !important;
      }
    `;
    document.head.appendChild(style);
  }

  function formatSyncLabel(iso) {
    if (!iso) return "只读展示";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "只读展示";
    const p = (n) => String(n).padStart(2, "0");
    return `只读 · 同步 ${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function notifyReadOnly() {
    if (window.SorftimeOS && typeof window.SorftimeOS.showToast === "function") {
      window.SorftimeOS.showToast("只读展示模式，仅支持查看", "info");
    }
  }

  function jsonResp(obj, status) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  window.fetch = async function showcaseFetch(input, init) {
    const rawUrl = typeof input === "string" ? input : (input && input.url) || "";
    let parsed;
    try {
      parsed = new URL(rawUrl, window.location.href);
    } catch {
      return origFetch(input, init);
    }
    if (!parsed.pathname.startsWith("/api/")) {
      return origFetch(input, init);
    }
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      notifyReadOnly();
      return jsonResp({ error: "只读展示模式，仅支持查看", code: "showcase_readonly" }, 403);
    }
    await unlockPromise;
    if (decryptedApi && Object.prototype.hasOwnProperty.call(decryptedApi, parsed.pathname)) {
      return jsonResp(decryptedApi[parsed.pathname], 200);
    }
    return jsonResp({ error: "快照未包含该只读接口", path: parsed.pathname }, 404);
  };

  function getEncryptedBlob() {
    if (!encCachePromise) {
      encCachePromise = origFetch(`./snapshot.enc?v=${Date.now()}`, { cache: "no-store" }).then((r) => {
        if (!r.ok) throw new Error(`无法加载加密数据包（HTTP ${r.status}）`);
        return r.arrayBuffer();
      });
    }
    return encCachePromise;
  }

  async function decryptSnapshot(password) {
    const buf = await getEncryptedBlob();
    const bytes = new Uint8Array(buf);
    if (bytes.length < MAGIC.length + SALT_LEN + IV_LEN + 16) {
      throw new Error("加密数据包格式不完整");
    }
    for (let i = 0; i < MAGIC.length; i += 1) {
      if (bytes[i] !== MAGIC[i]) throw new Error("加密数据包签名校验失败");
    }
    const salt = bytes.slice(MAGIC.length, MAGIC.length + SALT_LEN);
    const iv = bytes.slice(MAGIC.length + SALT_LEN, MAGIC.length + SALT_LEN + IV_LEN);
    const ct = bytes.slice(MAGIC.length + SALT_LEN + IV_LEN);
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
    const aesKey = await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: PBKDF2_ITERS, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    let plainBuf;
    try {
      plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, ct);
    } catch {
      throw new Error("查看口令不正确，请重试");
    }
    let jsonText;
    if (typeof DecompressionStream === "function") {
      const ds = new Blob([plainBuf]).stream().pipeThrough(new DecompressionStream("gzip"));
      jsonText = await new Response(ds).text();
    } else {
      throw new Error("当前浏览器过旧，请使用新版 Chrome / Edge / Safari 打开");
    }
    return JSON.parse(jsonText);
  }

  function buildUrlMap(data) {
    const map = Object.create(null);
    const artifacts = (data && data.artifacts) || {};
    for (const key of Object.keys(artifacts)) {
      map[key] = artifacts[key];
    }
    const previews = (data && data.wechat_previews) || {};
    for (const key of Object.keys(previews)) {
      const blob = new Blob([previews[key]], { type: "text/html;charset=utf-8" });
      map[key] = URL.createObjectURL(blob);
    }
    return map;
  }

  function rewriteDeep(node, urlMap) {
    if (typeof node === "string") {
      return Object.prototype.hasOwnProperty.call(urlMap, node) ? urlMap[node] : node;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        node[i] = rewriteDeep(node[i], urlMap);
      }
      return node;
    }
    if (node && typeof node === "object") {
      for (const k of Object.keys(node)) {
        node[k] = rewriteDeep(node[k], urlMap);
      }
    }
    return node;
  }

  function applyReadOnlyLock() {
    document.querySelectorAll(RO_SELECTORS).forEach((el) => {
      if (!el.disabled) el.disabled = true;
      el.setAttribute("aria-disabled", "true");
      if (el.title !== LOCK_TITLE) el.title = LOCK_TITLE;
      el.classList.add("showcase-ro-disabled");
      const wrapLabel = el.closest("label.switch");
      if (wrapLabel) {
        wrapLabel.classList.add("showcase-ro-disabled");
        if (wrapLabel.title !== LOCK_TITLE) wrapLabel.title = LOCK_TITLE;
      }
    });
  }

  function mountReadOnlyChrome(generatedAt) {
    const sbBrand = document.querySelector(".sb-brand");
    if (sbBrand && !document.getElementById("showcase-ro-pill")) {
      const pill = document.createElement("div");
      pill.id = "showcase-ro-pill";
      pill.className = "showcase-ro-pill";
      const label = document.createElement("span");
      label.textContent = formatSyncLabel(generatedAt);
      const lockBtn = document.createElement("button");
      lockBtn.type = "button";
      lockBtn.className = "showcase-lock-btn";
      lockBtn.textContent = "锁定";
      lockBtn.addEventListener("click", () => {
        try { sessionStorage.removeItem(SESSION_PW_KEY); } catch { /* ignore */ }
        window.location.reload();
      });
      pill.appendChild(label);
      pill.appendChild(lockBtn);
      sbBrand.insertAdjacentElement("afterend", pill);
    }

    applyReadOnlyLock();
    const obs = new MutationObserver(() => applyReadOnlyLock());
    obs.observe(document.body, { childList: true, subtree: true });

    document.addEventListener("click", (e) => {
      const hit = e.target && e.target.closest ? e.target.closest(".showcase-ro-disabled") : null;
      if (hit) {
        e.preventDefault();
        e.stopPropagation();
        notifyReadOnly();
      }
    }, true);

    document.addEventListener("change", (e) => {
      const hit = e.target && e.target.closest ? e.target.closest(".showcase-ro-disabled") : null;
      if (hit) {
        e.preventDefault();
        e.stopPropagation();
        notifyReadOnly();
      }
    }, true);
  }

  function finishUnlock(data) {
    if (unlocked) return;
    unlocked = true;
    const urlMap = buildUrlMap(data);
    decryptedApi = rewriteDeep(data.api || {}, urlMap);
    const gate = document.getElementById("showcase-gate");
    if (gate) gate.remove();
    mountReadOnlyChrome(data.generated_at);
    resolveUnlock(decryptedApi);
  }

  function renderGate() {
    const gate = document.createElement("div");
    gate.id = "showcase-gate";
    gate.className = "showcase-gate";
    gate.innerHTML = `
      <div class="showcase-card">
        <div class="showcase-head">
          <svg viewBox="0 0 24 24" width="32" height="32" fill="none" aria-hidden="true">
            <rect x="1.5" y="1.5" width="21" height="21" rx="4" fill="#181816"/>
            <path d="M6.8 14.8L10.3 11L13.3 13.7L17.4 8.8" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="17.4" cy="8.8" r="1.4" fill="#0D7C66"/>
          </svg>
          <div>
            <h1 class="showcase-title">Sorftime OS · 市场部中枢</h1>
            <p class="showcase-sub">只读展示版 · 请输入查看口令</p>
          </div>
        </div>
        <form id="showcase-form">
          <input class="showcase-input" id="showcase-pw" type="password" placeholder="输入查看口令" autocomplete="current-password" required>
          <button class="showcase-btn" id="showcase-submit" type="submit">验证并查看</button>
          <div class="showcase-err" id="showcase-err" role="alert"></div>
        </form>
        <p class="showcase-foot">数据经 AES-256-GCM 端到端加密托管，仅在本地浏览器解密查看；页面全部功能为只读展示状态，不会改动任何业务任务。</p>
      </div>`;
    document.body.appendChild(gate);

    const form = gate.querySelector("#showcase-form");
    const pwInput = gate.querySelector("#showcase-pw");
    const submitBtn = gate.querySelector("#showcase-submit");
    const errBox = gate.querySelector("#showcase-err");

    async function tryUnlock(pw, silent) {
      submitBtn.disabled = true;
      errBox.textContent = "";
      try {
        const data = await decryptSnapshot(pw);
        try { sessionStorage.setItem(SESSION_PW_KEY, pw); } catch { /* ignore */ }
        finishUnlock(data);
      } catch (err) {
        if (silent) {
          try { sessionStorage.removeItem(SESSION_PW_KEY); } catch { /* ignore */ }
        } else {
          errBox.textContent = (err && err.message) || "解密失败";
        }
        submitBtn.disabled = false;
        pwInput.focus();
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const pw = pwInput.value;
      if (!pw) return;
      tryUnlock(pw, false);
    });

    let saved = "";
    try { saved = sessionStorage.getItem(SESSION_PW_KEY) || ""; } catch { saved = ""; }
    if (saved) {
      tryUnlock(saved, true);
    } else {
      pwInput.focus();
    }
  }

  injectStyles();
  document.addEventListener("DOMContentLoaded", renderGate);
})();
