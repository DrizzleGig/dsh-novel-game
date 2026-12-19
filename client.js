window.__ModuleLoader__.load({
  id: "dsh-novel-game",
  factory(require) {
    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useRef } = React;

    /* remote contract mirrors lib/remote-contract.js */
    const scalar = (v) => ({
      parse: (x) => { v(x); return x; },
      safeParse: (x) => { try { v(x); return { success: true, data: x }; } catch (e) { return { success: false, error: e }; } },
    });
    const sid = scalar((v) => { if (typeof v !== "string" || !v) throw new Error("bad sessionId"); });
    const obj = scalar((v) => { if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("bad options"); });
    const res = scalar((v) => { if (!v || typeof v !== "object") throw new Error("bad result"); });
    const codec = (t, s) => ({ mode: "strict", typeSymbol: t, create: () => s });
    const param = (n, s) => ({ name: n, wire: n, source: "json", codec: codec(n, s) });
    const invoke = (m, ps) => ({
      id: `dsh-novel-game#gamePanel/${m}`,
      namespace: "gamePanel", service: "gamePanel", method: m,
      invocation: { kind: "direct" },
      parameters: [param("sessionId", sid), ...ps],
      result: codec("GameResult", res),
    });
    const REMOTE = {
      package: "dsh-novel-game",
      descriptors: [
        invoke("status", []), invoke("listGames", []),
        invoke("detect", [param("options", obj)]), invoke("import", [param("options", obj)]),
        invoke("jobStatus", [param("options", obj)]), invoke("cancelJob", [param("options", obj)]),
        invoke("scenes", [param("options", obj)]), invoke("scene", [param("options", obj)]),
        invoke("search", [param("options", obj)]), invoke("routes", [param("options", obj)]),
        invoke("characters", [param("options", obj)]), invoke("glossary", [param("options", obj)]),
        invoke("picks", [param("options", obj)]), invoke("addPick", [param("options", obj)]),
        invoke("remapPick", [param("options", obj)]), invoke("pickPath", [param("options", obj)]),
        invoke("export", [param("options", obj)]), invoke("getSettings", []),
        invoke("saveSettings", [param("options", obj)]),
      ],
    };

    const unwrap = (value) => {
      if (!value || value.ok === false) throw new Error(value?.message || "调用失败");
      return value;
    };

    /* ---------- themes ---------- */
    const THEMES = [
      { id: "paper", label: "纸白", bg: "#f4f1e9", panel: "#fffdf8", card: "#ffffff", border: "#e4ddcf", ink: "#2b2a26", sub: "#8a857a", accent: "#3f7a5a", soft: "#eef3ec" },
      { id: "night", label: "夜行", bg: "#13171c", panel: "#1b222a", card: "#232c36", border: "#33404d", ink: "#e9eff5", sub: "#93a2b1", accent: "#6fb1ff", soft: "#233140" },
      { id: "forest", label: "苔原", bg: "#eaeedd", panel: "#f8faf2", card: "#ffffff", border: "#d8e0ce", ink: "#26301f", sub: "#6f7d66", accent: "#4f7a3a", soft: "#e7efdc" },
      { id: "ocean", label: "雾港", bg: "#e6eff3", panel: "#f7fbfc", card: "#ffffff", border: "#d0dfe6", ink: "#1e2b31", sub: "#627780", accent: "#2f6f8f", soft: "#e3eef3" },
      { id: "rose", label: "晚樱", bg: "#f5eaee", panel: "#fff8fa", card: "#ffffff", border: "#ead2d9", ink: "#33242a", sub: "#8b6b75", accent: "#a8516d", soft: "#f6e4ea" },
      { id: "ink", label: "墨金", bg: "#191714", panel: "#23201b", card: "#2b2721", border: "#3d372f", ink: "#f0e9dc", sub: "#a79b87", accent: "#c9a35c", soft: "#312b23" },
    ];
    const THEME_KEY = "dsh-novel-game-theme";

    const CSS = `
      [data-gpanel], [data-gpanel] * { box-sizing: border-box; }
      [data-gpanel] {
        display: flex; flex-direction: column; gap: 10px; padding: 10px 11px 12px;
        border-radius: 14px; font-size: 12px; color: var(--g-ink);
        background: linear-gradient(168deg, var(--g-bg), var(--g-panel) 55%);
        min-height: 100%;
      }
      .g-head { display: flex; align-items: center; gap: 8px; }
      .g-mark { width: 27px; height: 27px; border-radius: 9px; background: var(--g-accent); color: #fff;
        display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 12px;
        box-shadow: 0 4px 10px color-mix(in srgb, var(--g-accent) 30%, transparent); }
      .g-title { font-size: 13px; font-weight: 700; letter-spacing: .4px; }
      .g-sub { font-size: 10.5px; color: var(--g-sub); }
      .g-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
      .g-grow { flex: 1; }
      .g-iconbtn { border: 1px solid var(--g-border); background: var(--g-card); color: var(--g-ink);
        border-radius: 8px; padding: 3px 8px; font-size: 11px; cursor: pointer; transition: .15s; }
      .g-iconbtn:hover { border-color: var(--g-accent); color: var(--g-accent); }
      .g-iconbtn:disabled { opacity: .45; cursor: default; }
      .g-swatches { display: flex; gap: 7px; flex-wrap: wrap; padding: 7px 8px;
        border: 1px dashed var(--g-border); border-radius: 10px; background: var(--g-card); }
      .g-swatch { width: 22px; height: 22px; border-radius: 50%; border: 2px solid transparent; cursor: pointer;
        transition: .15s; }
      .g-swatch:hover { transform: scale(1.12); }
      .g-swatch.on { border-color: var(--g-accent); box-shadow: 0 0 0 2px var(--g-panel) inset; }
      .g-tabs { display: flex; gap: 4px; flex-wrap: wrap; position: sticky; top: 0; z-index: 3;
        background: var(--g-panel); padding: 3px 0 7px; }
      .g-tab { border: 1px solid var(--g-border); background: var(--g-card); color: var(--g-ink);
        border-radius: 999px; padding: 3px 9px; font-size: 11px; cursor: pointer; transition: .15s;
        display: inline-flex; gap: 4px; align-items: center; }
      .g-tab:hover { border-color: var(--g-accent); color: var(--g-accent); }
      .g-tab.on { background: var(--g-accent); border-color: var(--g-accent); color: #fff; }
      .g-card { background: var(--g-card); border: 1px solid var(--g-border); border-radius: 12px; padding: 9px 10px; }
      .g-card.click { cursor: pointer; transition: .15s; }
      .g-card.click:hover { border-color: var(--g-accent); transform: translateY(-1px); box-shadow: 0 6px 16px rgba(0,0,0,.08); }
      .g-input { flex: 1; min-width: 130px; border: 1px solid var(--g-border); background: var(--g-card);
        color: var(--g-ink); border-radius: 9px; padding: 6px 8px; font-size: 11.5px; outline: none; transition: .15s; }
      .g-input:focus { border-color: var(--g-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--g-accent) 18%, transparent); }
      .g-btn { border: 1px solid var(--g-border); background: var(--g-card); color: var(--g-ink);
        border-radius: 9px; padding: 4px 10px; font-size: 11px; cursor: pointer; transition: .15s; }
      .g-btn:hover { border-color: var(--g-accent); color: var(--g-accent); }
      .g-btn:disabled { opacity: .45; cursor: default; }
      .g-btn.primary { background: var(--g-accent); border-color: var(--g-accent); color: #fff; }
      .g-btn.primary:hover { filter: brightness(1.08); color: #fff; }
      .g-chip { font-size: 10px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--g-border);
        color: var(--g-sub); background: var(--g-soft); white-space: nowrap; }
      .g-chip.ok { color: #1f7a4d; border-color: #bfe3cf; background: #eaf7ef; }
      .g-chip.warn { color: #a15c00; border-color: #f0d6ae; background: #fdf3e3; }
      .g-chip.err { color: #b42318; border-color: #f3c2bd; background: #fdecea; }
      .g-dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; margin-right: 4px; }
      .g-bar { height: 6px; border-radius: 999px; background: var(--g-soft); overflow: hidden; }
      .g-bar > i { display: block; height: 100%; background: var(--g-accent); border-radius: 999px; transition: width .35s; }
      .g-list { display: flex; flex-direction: column; gap: 6px; max-height: 430px; overflow: auto; padding-right: 2px; }
      .g-list::-webkit-scrollbar { width: 5px; }
      .g-list::-webkit-scrollbar-thumb { background: var(--g-border); border-radius: 3px; }
      .g-line { padding: 5px 0; border-bottom: 1px dashed var(--g-border); line-height: 1.6; }
      .g-line:last-child { border-bottom: none; }
      .g-avatar { width: 20px; height: 20px; border-radius: 50%; background: var(--g-soft); color: var(--g-accent);
        display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700;
        margin-right: 5px; vertical-align: middle; }
      .g-quote { padding: 6px 9px; border-left: 3px solid var(--g-accent); background: var(--g-soft);
        border-radius: 0 8px 8px 0; margin: 4px 0; line-height: 1.55; }
      .g-empty { padding: 18px 12px; text-align: center; color: var(--g-sub);
        border: 1px dashed var(--g-border); border-radius: 12px; font-size: 11px; }
      .g-drop { border: 1px dashed var(--g-border); border-radius: 12px; padding: 10px;
        background: var(--g-card); display: flex; flex-direction: column; gap: 7px; }
      .g-stat { flex: 1; min-width: 78px; background: var(--g-card); border: 1px solid var(--g-border);
        border-radius: 10px; padding: 7px 8px; }
      .g-stat b { font-size: 15px; }
      .g-toast { position: sticky; bottom: 0; background: var(--g-accent); color: #fff; border-radius: 9px;
        padding: 6px 9px; font-size: 11px; box-shadow: 0 6px 16px rgba(0,0,0,.16); z-index: 5; }
      .g-mark { background: color-mix(in srgb, var(--g-accent) 26%, transparent); border-radius: 3px; padding: 0 1px; }
      .g-switch { width: 30px; height: 17px; border-radius: 999px; background: var(--g-border); position: relative;
        cursor: pointer; transition: .15s; border: none; }
      .g-switch.on { background: var(--g-accent); }
      .g-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px;
        border-radius: 50%; background: #fff; transition: .15s; }
      .g-switch.on::after { left: 15px; }
      .g-code { font-family: ui-monospace, Consolas, monospace; font-size: 10px; color: var(--g-sub);
        word-break: break-all; }
    `;

    function ensureStyle() {
      if (typeof document === "undefined") return;
      if (document.getElementById("dsh-novel-game-style")) return;
      const el = document.createElement("style");
      el.id = "dsh-novel-game-style";
      el.textContent = CSS;
      document.head.appendChild(el);
    }

    const fmt = (n) => (typeof n === "number" ? n.toLocaleString() : String(n ?? 0));
    const baseName = (p) => String(p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
    const dirName = (p) => {
      const value = String(p || "").replace(/[\\/]+$/, "");
      const index = Math.max(value.lastIndexOf("\\"), value.lastIndexOf("/"));
      return index > 0 ? value.slice(0, index) : value;
    };
    const initial = (name) => (name ? String(name).trim().slice(0, 1) : "?");

    function Highlight({ text, query, style }) {
      if (!query) return h("span", { style }, text);
      const source = String(text ?? "");
      const lower = source.toLowerCase();
      const needle = String(query).toLowerCase();
      const parts = [];
      let cursor = 0;
      let index = lower.indexOf(needle);
      let key = 0;
      while (index >= 0) {
        if (index > cursor) parts.push(h("span", { key: key++ }, source.slice(cursor, index)));
        parts.push(h("mark", { key: key++, className: "g-mark" }, source.slice(index, index + needle.length)));
        cursor = index + needle.length;
        index = lower.indexOf(needle, cursor);
      }
      if (cursor < source.length) parts.push(h("span", { key: key++ }, source.slice(cursor)));
      return h("span", { style }, parts);
    }

    function Btn({ children, onClick, disabled, primary, title }) {
      return h("button", { type: "button", className: `g-btn${primary ? " primary" : ""}`, onClick, disabled, title }, children);
    }

    function Panel({ sessionId, remote }) {
      const [tab, setTab] = useState("library");
      const [themeId, setThemeId] = useState(() => {
        try { return localStorage.getItem(THEME_KEY) || "paper"; } catch { return "paper"; }
      });
      const [showThemes, setShowThemes] = useState(false);
      const [status, setStatus] = useState(null);
      const [gameId, setGameId] = useState("");
      const [pathInput, setPathInput] = useState("");
      const [consent, setConsent] = useState(false);
      const [mode, setMode] = useState("incremental");
      const [detected, setDetected] = useState(null);
      const [job, setJob] = useState(null);
      const [coverage, setCoverage] = useState(null);
      const [scenes, setScenes] = useState(null);
      const [sceneQuery, setSceneQuery] = useState("");
      const [detail, setDetail] = useState(null);
      const [routes, setRoutes] = useState(null);
      const [query, setQuery] = useState("");
      const [results, setResults] = useState(null);
      const [cast, setCast] = useState(null);
      const [terms, setTerms] = useState(null);
      const [castView, setCastView] = useState("cast");
      const [picks, setPicks] = useState(null);
      const [exported, setExported] = useState(null);
      const [notice, setNotice] = useState("");
      const [error, setError] = useState("");
      const [busy, setBusy] = useState(false);
      const epoch = useRef(0);
      const detection = useRef(0);
      const theme = THEMES.find((item) => item.id === themeId) ?? THEMES[0];

      useEffect(() => { ensureStyle(); try { localStorage.setItem(THEME_KEY, themeId); } catch { /* ignore */ } }, [themeId]);
      useEffect(() => {
        setTab("library");
        setJob(null);
        setStatus(null);
        changePath("");
        resetGame("");
        loadStatus("");
        return () => { epoch.current++; };
      }, [sessionId]);

      const flash = (message) => { setNotice(message); setTimeout(() => setNotice(""), 2600); };

      const run = async (fn, success) => {
        if (!remote) { setError("面板服务未就绪（remote 未挂载）"); return null; }
        const request = epoch.current;
        setBusy(true); setError("");
        try {
          const value = await fn();
          if (request !== epoch.current) return null;
          if (success) flash(success);
          return value;
        } catch (e) {
          if (request === epoch.current) setError(String(e?.message ?? e));
          return null;
        } finally {
          if (request === epoch.current) setBusy(false);
        }
      };

      async function loadScenes(id = gameId, offset = 0) {
        if (!id) return;
        const value = await run(async () => unwrap(await remote.scenes(sessionId, { gameId: id, offset, limit: 120 })));
        if (value) setScenes(offset === 0 ? value : { ...value, items: [...(scenes?.items ?? []), ...value.items] });
      }

      function resetGame(id) {
        epoch.current++;
        setBusy(false); setError(""); setNotice("");
        setGameId(id); setCoverage(null); setDetail(null); setScenes(null); setRoutes(null);
        setCast(null); setTerms(null); setCastView("cast"); setSceneQuery("");
        setPicks(null); setExported(null); setResults(null); setQuery("");
      }

      async function loadStatus(preferred = gameId) {
        const value = await run(async () => unwrap(await remote.status(sessionId)));
        if (!value) return;
        setStatus(value);
        const item = value.list?.find(row => row.gameId === preferred) ?? value.list?.[0];
        const nextId = item?.gameId ?? "";
        if (nextId !== gameId || item?.activeGeneration !== scenes?.generation ||
            value.settings?.includeLowConfidence !== status?.settings?.includeLowConfidence ||
            value.settings?.spoiler?.mode !== status?.settings?.spoiler?.mode ||
            value.settings?.spoiler?.maxSceneOrder !== status?.settings?.spoiler?.maxSceneOrder) {
          resetGame(nextId);
          if (preferred) setTab("story");
        }
        setCoverage(item ?? null);
        if (nextId) await loadScenes(nextId, 0);
      }

      useEffect(() => {
        if (!job || !["running", "canceling"].includes(job.status) || !remote) return undefined;
        let timer = null;
        let stopped = false;
        const tick = async () => {
          try {
            const value = unwrap(await remote.jobStatus(sessionId, { jobId: job.jobId }));
            if (stopped) return;
            setJob(value.job);
            if (!["running", "canceling"].includes(value.job.status)) {
              if (value.job.status === "done") {
                await loadStatus(value.job.result?.gameId);
                setCoverage(value.job.result?.coverage ?? null);
                setTab("story");
                flash("解包完成");
              } else if (value.job.status === "canceled") {
                flash("导入已取消");
              } else if (value.job.status === "failed") {
                setError(value.job.error?.message ?? "解包失败");
              }
              return;
            }
            timer = setTimeout(tick, 700);
          } catch (e) {
            if (!stopped) {
              setError(String(e?.message ?? e));
              timer = setTimeout(tick, 1500);
            }
          }
        };
        timer = setTimeout(tick, 500);
        return () => { stopped = true; if (timer) clearTimeout(timer); };
      }, [sessionId, job?.jobId, job?.status]);

      function changePath(value) {
        detection.current++;
        setPathInput(value); setDetected(null); setConsent(false);
      }

      async function doDetect(target) {
        const dir = (target ?? pathInput).trim();
        if (!dir) { setError("先选一个游戏文件夹"); return; }
        const request = ++detection.current;
        setDetected(null);
        const value = await run(async () => unwrap(await remote.detect(sessionId, { path: dir })));
        if (value && detection.current === request) setDetected(value);
      }

      async function doPick(kind) {
        const value = await run(async () => unwrap(await remote.pickPath(sessionId, { kind })));
        if (!value || value.canceled) return;
        const dir = kind === "file" ? dirName(value.path) : value.path;
        changePath(dir);
        flash(kind === "file" ? `已选文件 ${baseName(value.path)}，将导入其所在目录` : `已选文件夹 ${baseName(dir)}`);
        await doDetect(dir);
      }

      async function doImport() {
        if (!pathInput.trim()) { setError("先选一个游戏文件夹"); return; }
        if (!consent) { setError("先勾选「我合法持有该游戏副本」"); return; }
        const value = await run(async () => unwrap(await remote.import(sessionId, { path: pathInput.trim(), consent: true, mode })));
        if (value) { setJob({ jobId: value.jobId, status: "running", progress: { phase: "queued" } }); setTab("extract"); }
      }

      async function openScene(sceneId, offset = 0) {
        const value = await run(async () => unwrap(await remote.scene(sessionId, { gameId, sceneId, offset })));
        if (value) {
          setDetail(offset ? { ...value, lines: [...detail.lines, ...value.lines] } : value);
          setRoutes(null);
          setTab("story");
        }
      }

      async function doSearch(offset = 0) {
        if (!query.trim()) return;
        const value = await run(async () => unwrap(await remote.search(sessionId, { gameId, query: query.trim(), offset })));
        if (value) setResults(offset ? { ...value, items: [...results.items, ...value.items] } : value);
      }

      async function loadRoutes() {
        const value = await run(async () => unwrap(await remote.routes(sessionId, { gameId })));
        if (value) setRoutes(value);
      }

      async function loadCast() {
        const request = epoch.current;
        const [people, glossary] = await Promise.all([
          run(async () => unwrap(await remote.characters(sessionId, { gameId }))),
          run(async () => unwrap(await remote.glossary(sessionId, { gameId, limit: 300 }))),
        ]);
        if (request !== epoch.current) return;
        if (people) setCast(people);
        if (glossary) setTerms(glossary);
      }

      async function moreTerms() {
        const value = await run(async () => unwrap(await remote.glossary(sessionId, { gameId, offset: terms.items.length, limit: 300 })));
        if (value) setTerms({ ...value, items: [...terms.items, ...value.items] });
      }

      async function loadPicks() {
        const value = await run(async () => unwrap(await remote.picks(sessionId, { gameId })));
        if (value) setPicks(value);
      }

      async function addPick(line) {
        const value = await run(async () => unwrap(await remote.addPick(sessionId, { gameId, kind: "line", refId: line.lineId })));
        if (value) flash("已收进同人准备篮");
      }

      async function remap(pickId) {
        const value = await run(async () => unwrap(await remote.remapPick(sessionId, { gameId, pickId })));
        if (value) { flash("已改绑到新位置"); await loadPicks(); }
      }

      async function doExport() {
        const value = await run(async () => unwrap(await remote.export(sessionId, { gameId, formats: ["story", "canon", "brief"] })));
        if (value) { setExported(value); flash("已导出三件套"); }
      }

      async function updateVisibility(patch) {
        const value = await run(async () => unwrap(await remote.saveSettings(sessionId, patch)));
        if (!value) return;
        resetGame(gameId);
        setCoverage(current);
        setStatus(prev => ({ ...prev, settings: value }));
        await loadScenes(gameId);
        flash(value.spoiler?.mode === "scene" ? "剧透边界设为第 " + (value.spoiler.maxSceneOrder + 1) + " 场" : "显示范围已更新");
      }

      const games = status?.list ?? [];
      const current = games.find((item) => item.gameId === gameId) ?? null;
      const sceneItems = (scenes?.items ?? []).filter((scene) => !sceneQuery.trim() || scene.title.toLowerCase().includes(sceneQuery.trim().toLowerCase()));

      const themeBar = h("div", { className: "g-row" },
        h("span", { className: "g-chip" }, current?.status === "partial" ? "部分成功" : (status ? "就绪" : "连接中")),
        h("span", { className: "g-chip" }, `v${status?.toolVersion ?? "—"}`),
        h("div", { className: "g-grow" }),
        h("button", { type: "button", className: "g-iconbtn", onClick: () => setShowThemes((v) => !v) }, "底色"),
      );

      const swatches = showThemes ? h("div", { className: "g-swatches" },
        ...THEMES.map((item) => h("button", {
          key: item.id, type: "button", title: item.label,
          className: `g-swatch${item.id === themeId ? " on" : ""}`,
          style: { background: `linear-gradient(140deg, ${item.accent}, ${item.bg})` },
          onClick: () => { setThemeId(item.id); flash(`底色：${item.label}`); },
        })),
      ) : null;

      const header = h("div", { className: "g-head" },
        h("div", { className: "g-mark" }, "游"),
        h("div", null,
          h("div", { className: "g-title" }, "游戏剧情"),
          h("div", { className: "g-sub" }, current ? `${current.title} · ${current.engine}` : "把本地游戏读成同人资料"),
        ),
        h("div", { className: "g-grow" }),
        h("button", { type: "button", className: "g-iconbtn", onClick: () => loadStatus(), title: "刷新" }, "刷新"),
      );

      const tabs = h("div", { className: "g-tabs" },
        [["library", "库", "游戏库"], ["extract", "包", "解包"], ["story", "剧", "剧情"], ["cast", "设", "设定"], ["search", "搜", "检索"], ["prepare", "备", "同人准备"]]
          .map(([id, icon, label]) => h("button", {
            key: id, type: "button", className: `g-tab${tab === id ? " on" : ""}`,
            onClick: () => { setTab(id); if (id === "cast" && !cast) loadCast(); if (id === "prepare") loadPicks(); },
          }, h("span", null, icon), h("span", null, label))),
      );

      function renderLibrary() {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { className: "g-drop" },
            h("div", { className: "g-row" }, h("b", null, "导入游戏"), h("span", { className: "g-chip" }, "只读 · 本地"), h("div", { className: "g-grow" }),
              h("div", { className: "g-row" },
                h("button", { type: "button", className: "g-chip", style: { cursor: "pointer" }, onClick: () => setMode("incremental") }, mode === "incremental" ? "增量 ●" : "增量"),
                h("button", { type: "button", className: "g-chip", style: { cursor: "pointer" }, onClick: () => setMode("full") }, mode === "full" ? "全量 ●" : "全量"),
              )),
            h("div", { className: "g-row" },
              h("input", { className: "g-input", placeholder: "D:\\Games\\某游戏", value: pathInput, onChange: (e) => changePath(e.target.value) }),
            ),
            h("div", { className: "g-row" },
              h(Btn, { onClick: () => doPick("folder"), disabled: busy }, "选择文件夹"),
              h(Btn, { onClick: () => doPick("file"), disabled: busy }, "选择文件"),
              h(Btn, { onClick: () => doDetect(), disabled: busy }, "探测"),
              h(Btn, { onClick: doImport, disabled: busy || !consent || !pathInput.trim() || ["running", "canceling"].includes(job?.status), primary: true }, "导入"),
            ),
            h("div", { className: "g-row" },
              h("button", { type: "button", className: `g-switch${consent ? " on" : ""}`, onClick: () => setConsent((v) => !v), "aria-label": "合法持有确认" }),
              h("span", { className: "g-sub" }, "我合法持有该游戏副本，仅用于个人同人创作参考"),
            ),
            detected ? h("div", { style: { borderTop: `1px dashed ${theme.border}`, paddingTop: 7 } },
              h("div", { className: "g-row" }, h("b", null, detected.chosen?.label ?? "未知"), h("span", { className: "g-chip ok" }, `置信 ${Math.round((detected.chosen?.confidence ?? 0) * 100)}%`), h("span", { className: "g-chip" }, detected.meta?.title ?? "")),
              h("div", { className: "g-bar", style: { margin: "6px 0" } }, h("i", { style: { width: `${Math.round((detected.chosen?.confidence ?? 0) * 100)}%` } })),
              h("div", { className: "g-sub" }, (detected.chosen?.evidence ?? []).join(" · ")),
              h("div", { className: "g-sub" }, `文本容器 ${detected.containers?.filter((c) => c.textBearing).length ?? 0} 个`),
            ) : null,
          ),
          games.length === 0 ? h("div", { className: "g-empty" }, "还没有导入游戏。选文件夹或选文件，探测后勾选确认再导入。") : null,
          ...games.map((item) => h("div", {
            key: item.gameId, className: "g-card click", style: { borderColor: item.gameId === gameId ? theme.accent : theme.border },
            onClick: () => { resetGame(item.gameId); setCoverage(item); loadScenes(item.gameId); },
          },
            h("div", { className: "g-row" }, h("b", null, item.title), h("span", { className: "g-chip" }, item.engine), h("span", { className: `g-chip ${item.status === "partial" ? "warn" : "ok"}` }, item.status)),
            h("div", { className: "g-row", style: { marginTop: 5 } },
              h("span", { className: "g-sub" }, `场景 ${fmt(item.counts?.scenes)}`),
              h("span", { className: "g-sub" }, `· 台词 ${fmt(item.counts?.lines)}`),
              h("span", { className: "g-sub" }, `· 词条 ${fmt(item.counts?.glossary)}`),
            ),
            h("div", { className: "g-bar", style: { marginTop: 6 } }, h("i", { style: { width: `${Math.min(100, Math.round(((item.coverage?.extracted ?? 0) / Math.max(1, item.coverage?.textBearing ?? 1)) * 100))}%` } })),
            h("div", { className: "g-code", style: { marginTop: 4 } }, item.root),
          )),
        );
      }

      function renderExtract() {
        const summary = coverage?.summary ?? current?.coverage ?? null;
        const containers = coverage?.containers ?? [];
        const progress = job?.progress ?? {};
        const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : (job?.status === "done" ? 100 : 8);
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          job ? h("div", { className: "g-card" },
            h("div", { className: "g-row" }, h("b", null, "导入任务"), h("span", { className: `g-chip ${job.status === "failed" ? "err" : job.status === "done" ? "ok" : "warn"}` }, job.status), h("div", { className: "g-grow" }),
              job.status === "running" ? h(Btn, { onClick: async () => { const v = await run(async () => unwrap(await remote.cancelJob(sessionId, { jobId: job.jobId }))); if (v) flash("已请求取消"); } }, "取消") : null),
            h("div", { className: "g-bar", style: { margin: "7px 0 4px" } }, h("i", { style: { width: `${pct}%` } })),
            h("div", { className: "g-row" }, h("span", { className: "g-sub" }, `${progress.phase ?? ""} ${progress.done ?? 0}/${progress.total ?? 0}`), h("span", { className: "g-grow" }), h("span", { className: "g-sub" }, `${pct}%`)),
          ) : h("div", { className: "g-empty" }, "没有进行中的任务。到「游戏库」选一个游戏导入。"),
          summary ? h("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" } },
            h("div", { className: "g-stat" }, h("div", { className: "g-sub" }, "文本容器"), h("b", null, fmt(summary.textBearing))),
            h("div", { className: "g-stat" }, h("div", { className: "g-sub" }, "已解"), h("b", null, fmt(summary.extracted))),
            h("div", { className: "g-stat" }, h("div", { className: "g-sub" }, "复用"), h("b", null, fmt(summary.reused))),
            h("div", { className: "g-stat" }, h("div", { className: "g-sub" }, "未解析单元"), h("b", null, fmt(summary.skippedUnits))),
          ) : null,
          containers.length ? h("div", { className: "g-list" },
            ...containers.slice(0, 80).map((row) => h("div", { key: row.rel, style: { display: "flex", gap: 6, justifyContent: "space-between", alignItems: "center" } },
              h("span", { className: "g-code", style: { flex: 1 } }, row.rel),
              h("span", { className: `g-chip ${row.status === "error" ? "err" : row.status === "reused" ? "" : "ok"}` }, `${row.status}${row.units ? ` · ${row.units}` : ""}`),
            )),
          ) : null,
        );
      }

      function renderStory() {
        if (routes) {
          const titleOf = (id) => routes.nodes.find((node) => node.sceneId === id)?.title ?? id;
          const resolved = routes.edges.filter((edge) => edge.resolved);
          return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
            h("div", { className: "g-row" }, h(Btn, { onClick: () => setRoutes(null) }, "← 场景"), h("b", null, "路线图"), h("div", { className: "g-grow" }),
              h("span", { className: "g-chip" }, `节点 ${routes.nodes.length}`), h("span", { className: "g-chip" }, `未解析 ${routes.unresolved}`)),
            h("div", { className: "g-list" },
              ...resolved.slice(0, 120).map((edge, index) => h("div", { key: index, className: "g-card", style: { padding: "6px 8px" } },
                h("div", { className: "g-sub" }, `${titleOf(edge.from)} → ${titleOf(edge.to)}`),
                h("div", { className: "g-chip" }, `${edge.kind === "choice" ? "选项" : "跳转"}：${edge.label}`),
              )),
            ),
            h("div", { className: "g-row", style: { marginTop: 4 } }, h("b", null, "候选结局")),
            ...routes.endings.slice(0, 30).map((id) => h("div", { key: id, className: "g-sub" }, `· ${titleOf(id)}`)),
          );
        }
        if (detail) {
          return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
            h("div", { className: "g-row" },
              h(Btn, { onClick: () => setDetail(null) }, "← 场景"),
              h("b", null, detail.scene?.title ?? ""),
              h("span", { className: "g-chip" }, `${detail.total} 句`),
              h("div", { className: "g-grow" }),
              h(Btn, { onClick: () => updateVisibility({ spoiler: { mode: "scene", maxSceneOrder: detail.scene.seq } }), title: "把剧透边界设到这一幕" }, "剧透到此"),
            ),
            h("div", { className: "g-list" },
              ...detail.lines.map((line) => h("div", { key: line.lineId, className: "g-line" },
                h("div", null,
                  line.speakerName ? h("span", { className: "g-avatar" }, initial(line.speakerName)) : null,
                  line.speakerName ? h("b", { style: { marginRight: 4 } }, `${line.speakerName}：`) : null,
                  h("span", null, line.text),
                  h("button", { type: "button", className: "g-chip", style: { marginLeft: 6, cursor: "pointer" }, onClick: () => addPick(line) }, "收"),
                ),
                line.refs?.voice || line.refs?.cg
                  ? h("div", { className: "g-code" }, [line.refs?.voice ? `语音 ${line.refs.voice}` : "", line.refs?.cg ? `CG ${line.refs.cg}` : ""].filter(Boolean).join(" · "))
                  : null,
              )),
              detail.lines.length < detail.total ? h(Btn, { disabled: busy, onClick: () => openScene(detail.scene.sceneId, detail.lines.length) }, "加载更多台词") : null,
              ...detail.choices.map((choice) => h("div", { key: choice.choiceId, className: "g-quote" },
                choice.prompt ? h("div", { className: "g-sub" }, choice.prompt) : null,
                h("div", null, `[选项] ${choice.options.map((option) => option.text).join(" / ")}`),
              )),
            ),
          );
        }
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
          h("div", { className: "g-row" },
            h("input", { className: "g-input", placeholder: "筛选场景…", value: sceneQuery, onChange: (e) => setSceneQuery(e.target.value) }),
            h(Btn, { onClick: loadRoutes, disabled: busy || !gameId }, "路线图"),
          ),
          h("div", { className: "g-row" }, h("span", { className: "g-sub" }, `共 ${scenes?.total ?? 0} 场`), h("span", { className: "g-chip" }, `已加载 ${sceneItems.length}`)),
          h("div", { className: "g-row" },
            status?.settings?.spoiler?.mode === "scene" ? h(Btn, { disabled: busy, onClick: () => updateVisibility({ spoiler: { mode: "all", maxSceneOrder: null } }) }, "恢复全部剧情") : null,
            h(Btn, { disabled: busy, onClick: () => updateVisibility({ includeLowConfidence: !status?.settings?.includeLowConfidence }) }, status?.settings?.includeLowConfidence ? "隐藏低置信场景" : "显示低置信场景"),
          ),
          scenes && scenes.items.length === 0 ? h("div", { className: "g-empty" }, "当前范围没有可浏览的场景，可检查剧透范围和低置信设置。") : null,
          h("div", { className: "g-list" },
            ...sceneItems.map((scene) => h("div", { key: scene.sceneId, className: "g-card click", onClick: () => openScene(scene.sceneId) },
              h("div", { className: "g-row" }, h("span", { className: "g-chip" }, String((scene.seq ?? 0) + 1)), h("b", { className: "g-grow" }, scene.title)),
              h("div", { className: "g-sub", style: { marginTop: 3 } }, `${scene.lineCount} 句${scene.choiceCount ? ` · ${scene.choiceCount} 个选项` : ""}${scene.lowConfidence ? " · 低置信" : ""}`),
            )),
          ),
          scenes && scenes.items.length < scenes.total ? h(Btn, { onClick: () => loadScenes(gameId, scenes.items.length) }, "加载更多") : null,
        );
      }

      function renderCast() {
        if (castView === "terms") {
          const items = terms?.items ?? [];
          return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
            h("div", { className: "g-row" }, h(Btn, { onClick: () => setCastView("cast") }, "人物"), h(Btn, { primary: true }, "词条"), h("div", { className: "g-grow" }), h("span", { className: "g-chip" }, fmt(terms?.total ?? 0))),
            h("div", { className: "g-list" },
              ...items.map((term) => h("div", { key: term.glossaryId, className: "g-card", style: { padding: "7px 9px" } },
                h("div", { className: "g-row" }, h("span", { className: "g-chip" }, term.kind), h("b", null, term.name)),
                term.description ? h("div", { className: "g-sub", style: { marginTop: 3 } }, term.description) : null,
              )),
              terms && items.length < terms.total ? h(Btn, { disabled: busy, onClick: moreTerms }, "加载更多词条") : null,
            ),
          );
        }
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
          h("div", { className: "g-row" }, h(Btn, { primary: true }, "人物"), h(Btn, { onClick: () => setCastView("terms") }, "词条"), h("div", { className: "g-grow" }), h("span", { className: "g-chip" }, fmt(cast?.total ?? 0))),
          h("div", { className: "g-list" },
            ...(cast?.characters ?? []).map((character) => h("div", { key: character.characterId, className: "g-card" },
              h("div", { className: "g-row" }, h("span", { className: "g-avatar" }, initial(character.name)), h("b", null, character.name), h("span", { className: "g-chip" }, `${character.lineCount} 句`), h("span", { className: "g-chip" }, `出场 ${character.sceneCount}`)),
              character.aliases?.length ? h("div", { className: "g-sub", style: { marginTop: 3 } }, `别名：${character.aliases.join("、")}`) : null,
              ...character.quotes.slice(0, 2).map((quote, index) => h("div", { key: index, className: "g-quote" }, `「${quote.text}」`)),
            )),
          ),
        );
      }

      function renderSearch() {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { className: "g-row" },
            h("input", { className: "g-input", placeholder: "搜台词 / 角色 / 选项 / 词条", value: query, onChange: (e) => { setQuery(e.target.value); setResults(null); }, onKeyDown: (e) => { if (e.key === "Enter") doSearch(); } }),
            h(Btn, { onClick: () => doSearch(), disabled: busy, primary: true }, "搜索"),
          ),
          results ? h("div", { className: "g-row" }, h("span", { className: "g-sub" }, `命中 ${results.total} 条`), h("span", { className: "g-chip" }, `“${results.query}”`)) : null,
          h("div", { className: "g-list" },
            ...(results?.items ?? []).map((item) => h("div", {
              key: item.lineId ?? item.glossaryId ?? (item.choiceId + ':' + item.optionId), className: `g-card${item.sceneId ? " click" : ""}`,
              onClick: () => { if (item.sceneId) openScene(item.sceneId); },
            },
              h("div", { className: "g-sub" }, `${item.sceneTitle ?? ""}${item.speakerName ? ` · ${item.speakerName}` : ""}`),
              h("div", { style: { marginTop: 3 } }, h(Highlight, { text: item.text ?? `${item.term}：${item.description ?? ""}`, query: query.trim() })),
            )),
            results && results.items.length < results.total ? h(Btn, { disabled: busy, onClick: () => doSearch(results.items.length) }, "加载更多结果") : null,
          ),
        );
      }

      function renderPrepare() {
        const items = picks?.items ?? [];
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { className: "g-row" }, h("b", null, "同人准备篮"), h("span", { className: "g-chip" }, `${items.length}`), picks?.staleCount ? h("span", { className: "g-chip warn" }, `失效 ${picks.staleCount}`) : null, h("div", { className: "g-grow" }), h(Btn, { onClick: loadPicks }, "刷新")),
          items.length === 0 ? h("div", { className: "g-empty" }, "在剧情里点「收」，把关键台词收进来。") : null,
          h("div", { className: "g-list" },
            ...items.map((pick) => h("div", { key: pick.pickId, className: "g-card" },
              h("div", { className: "g-row" }, h("span", { className: "g-chip" }, pick.kind), isPickStale(pick) ? h("span", { className: "g-chip warn" }, "失效") : null, h("div", { className: "g-grow" }),
                pick.candidate ? h(Btn, { onClick: () => remap(pick.pickId) }, "改绑") : null),
              pick.textChanged ? h("div", { className: "g-chip warn" }, "原文已变更，以下为原摘录") : null,
              pick.quote ? h("div", { className: "g-quote" }, `「${pick.quote}」`) : h("div", { className: "g-code" }, pick.refId),
              pick.note ? h("div", { className: "g-sub", style: { marginTop: 3 } }, pick.note) : null,
            )),
          ),
          h("div", { className: "g-card" },
            h("div", { className: "g-row" }, h("b", null, "导出"), h("span", { className: "g-chip" }, "写入当前游戏的 exports 目录")),
            h("div", { className: "g-row", style: { marginTop: 6 } },
              h(Btn, { onClick: doExport, disabled: busy || !gameId, primary: true }, "导出三件套"),
            ),
            exported ? h("div", { style: { marginTop: 7 } },
              h("div", { className: "g-code" }, `story.md  ${exported.files?.story ?? ""}`),
              h("div", { className: "g-code" }, `canon.json  ${exported.files?.canon ?? ""}`),
              h("div", { className: "g-code" }, `brief.md  ${exported.files?.brief ?? ""}`),
              h("div", { className: "g-sub", style: { marginTop: 4 } }, "在 fanfic 里 /fic import 指到 story.md 即可建 canon。"),
            ) : null,
          ),
        );
      }

      const body = tab === "library" ? renderLibrary()
        : tab === "extract" ? renderExtract()
        : tab === "story" ? renderStory()
        : tab === "cast" ? renderCast()
        : tab === "search" ? renderSearch()
        : renderPrepare();

      return h("div", {
        "data-gpanel": "1",
        style: {
          "--g-bg": theme.bg, "--g-panel": theme.panel, "--g-card": theme.card,
          "--g-border": theme.border, "--g-ink": theme.ink, "--g-sub": theme.sub,
          "--g-accent": theme.accent, "--g-soft": theme.soft,
        },
      },
        header,
        themeBar,
        swatches,
        tabs,
        body,
        notice ? h("div", { className: "g-toast" }, notice) : null,
        error ? h("div", { className: "g-chip err", style: { padding: "6px 8px", whiteSpace: "pre-wrap" } }, error) : null,
      );
    }

    function isPickStale(pick) { return pick.stale === true; }

    const TAB_ID = "dsh-novel-game";
    const TAB_KIND = "novel-game";

    function OpenButton({ open }) {
      return h("button", {
        type: "button", onClick: open, title: "打开游戏剧情面板",
        style: {
          border: "1px solid var(--dsw-alias-border-l1,#e8e7e0)",
          background: "var(--dsw-alias-bg-l1,#fff)",
          color: "var(--dsw-alias-label-primary,#292f2b)",
          borderRadius: 8, padding: "3px 9px", cursor: "pointer", fontSize: 12,
        },
      }, "游戏");
    }

    return {
      inject: ["slots", "remote"],
      async apply(ctx) {
        let remote = null;
        try {
          const dispose = await ctx.remote.$mount(REMOTE);
          remote = ctx.get("remote.gamePanel") ?? null;
          if (typeof dispose === "function") ctx.effect(() => () => { try { dispose(); } catch { /* gone */ } });
          if (!remote) console.error("[novel-game] remote.gamePanel 未注册");
        } catch (e) {
          console.error("[novel-game] remote mount 失败", e);
        }

        const seat = ctx.inject(["sidebarRightTabs", "sidebarRight"], (scoped) => {
          const tabs = scoped.get("sidebarRightTabs");
          const right = scoped.get("sidebarRight");
          if (!tabs || !right) return;
          scoped.effect(() => tabs.register({
            id: TAB_ID, kind: TAB_KIND, priority: "extension", keepMounted: true,
            title: () => "游戏",
            guide: [{ id: TAB_ID, order: 27, title: () => "游戏", description: () => "本地游戏剧情/文本/设定的解包、浏览与同人准备" }],
          }), "novel-game: tab type");
          scoped.effect(() => scoped.slots.inject("sidebar.right.pane.tab", () => scoped.slots.register(
            { name: "sidebar.right.pane.tab", key: TAB_ID, inject: (sessionId) => ({ sessionId, remote }) },
            Panel,
          )), "novel-game: tab body");
          scoped.effect(() => scoped.slots.inject("conversation.session.header.utilities", () => scoped.slots.register(
            { name: "conversation.session.header.utilities", id: "dsh-novel-game-open", order: 40,
              inject: () => ({ open: () => { try { right.openTab(TAB_KIND); } catch (e) { console.error("[novel-game] openTab", e); } } }) },
            OpenButton,
          )), "novel-game: header button");
        });
        ctx.effect(() => () => { try { seat?.(); } catch { /* gone */ } });
      },
    };
  },
});
