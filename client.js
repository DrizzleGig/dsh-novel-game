window.__ModuleLoader__.load({
  id: "dsh-novel-game",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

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
      namespace: "gamePanel",
      service: "gamePanel",
      method: m,
      invocation: { kind: "direct" },
      parameters: [param("sessionId", sid), ...ps],
      result: codec("GameResult", res),
    });
    const REMOTE = {
      package: "dsh-novel-game",
      descriptors: [
        invoke("status", []),
        invoke("listGames", []),
        invoke("detect", [param("options", obj)]),
        invoke("import", [param("options", obj)]),
        invoke("jobStatus", [param("options", obj)]),
        invoke("cancelJob", [param("options", obj)]),
        invoke("scenes", [param("options", obj)]),
        invoke("scene", [param("options", obj)]),
        invoke("search", [param("options", obj)]),
        invoke("routes", [param("options", obj)]),
        invoke("characters", [param("options", obj)]),
        invoke("glossary", [param("options", obj)]),
        invoke("picks", [param("options", obj)]),
        invoke("addPick", [param("options", obj)]),
        invoke("export", [param("options", obj)]),
        invoke("getSettings", []),
        invoke("saveSettings", [param("options", obj)]),
      ],
    };

    const unwrap = (value) => {
      if (!value || value.ok === false) throw new Error(value?.message || "调用失败");
      return value;
    };

    const C = {
      border: "var(--dsw-alias-border-l1,#e8e7e0)",
      bg: "var(--dsw-alias-bg-l1,#fff)",
      bg2: "var(--dsw-alias-bg-l2,#f7f7f4)",
      fg: "var(--dsw-alias-label-primary,#292f2b)",
      sub: "var(--dsw-alias-label-secondary,#6b7280)",
      accent: "var(--dsw-alias-brand-primary,#2f6f4f)",
    };

    const S = {
      wrap: { display: "flex", flexDirection: "column", gap: 8, padding: "10px 12px", color: C.fg, fontSize: 12, minHeight: 0 },
      row: { display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" },
      head: { display: "flex", gap: 6, alignItems: "center", justifyContent: "space-between" },
      title: { fontSize: 13, fontWeight: 600 },
      tabs: { display: "flex", gap: 4, flexWrap: "wrap", borderBottom: `1px solid ${C.border}`, paddingBottom: 6 },
      tab: (on) => ({
        border: `1px solid ${on ? C.accent : C.border}`,
        background: on ? C.accent : C.bg,
        color: on ? "#fff" : C.fg,
        borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 11,
      }),
      btn: (on) => ({
        border: `1px solid ${on === false ? C.border : C.border}`,
        background: on === false ? C.bg2 : C.bg,
        color: C.fg, borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 11,
      }),
      input: {
        flex: 1, minWidth: 120, border: `1px solid ${C.border}`, borderRadius: 6,
        padding: "4px 6px", fontSize: 11, background: C.bg, color: C.fg,
      },
      card: { border: `1px solid ${C.border}`, borderRadius: 8, padding: 8, background: C.bg },
      card2: { border: `1px solid ${C.border}`, borderRadius: 8, padding: 8, background: C.bg2 },
      sub: { color: C.sub, fontSize: 11 },
      line: { padding: "3px 0", borderBottom: `1px dashed ${C.border}`, lineHeight: 1.5 },
      speaker: { fontWeight: 600, marginRight: 4 },
      choice: { margin: "6px 0", padding: 6, border: `1px solid ${C.border}`, borderRadius: 6, background: C.bg2 },
      notice: { color: C.accent, fontSize: 11 },
      error: { color: "#b42318", fontSize: 11, whiteSpace: "pre-wrap" },
      list: { display: "flex", flexDirection: "column", gap: 4, maxHeight: 380, overflow: "auto" },
      pill: { fontSize: 10, padding: "1px 6px", borderRadius: 999, border: `1px solid ${C.border}`, color: C.sub },
      empty: { padding: 16, textAlign: "center", color: C.sub, fontSize: 11 },
    };

    function Btn({ children, onClick, disabled, on }) {
      return h("button", { type: "button", onClick, disabled, style: { ...S.btn(on), opacity: disabled ? 0.5 : 1 } }, children);
    }

    function Panel({ sessionId, remote }) {
      const [tab, setTab] = React.useState("library");
      const [status, setStatus] = React.useState(null);
      const [gameId, setGameId] = React.useState("");
      const [pathInput, setPathInput] = React.useState("");
      const [consent, setConsent] = React.useState(false);
      const [detected, setDetected] = React.useState(null);
      const [job, setJob] = React.useState(null);
      const [coverage, setCoverage] = React.useState(null);
      const [scenes, setScenes] = React.useState(null);
      const [detail, setDetail] = React.useState(null);
      const [query, setQuery] = React.useState("");
      const [results, setResults] = React.useState(null);
      const [cast, setCast] = React.useState(null);
      const [routes, setRoutes] = React.useState(null);
      const [terms, setTerms] = React.useState(null);
      const [picks, setPicks] = React.useState(null);
      const [exported, setExported] = React.useState(null);
      const [notice, setNotice] = React.useState("");
      const [error, setError] = React.useState("");
      const [busy, setBusy] = React.useState(false);

      const flash = (message) => { setNotice(message); setTimeout(() => setNotice(""), 2600); };

      const run = async (fn, success) => {
        if (!remote) { setError("面板服务未就绪（remote 未挂载）"); return null; }
        setBusy(true); setError("");
        try {
          const value = await fn();
          if (success) flash(success);
          return value;
        } catch (e) {
          setError(String(e?.message ?? e));
          return null;
        } finally {
          setBusy(false);
        }
      };

      async function loadScenes(id = gameId, offset = 0) {
        if (!id) return;
        const value = await run(async () => unwrap(await remote.scenes(sessionId, { gameId: id, offset, limit: 120 })));
        if (value) setScenes(offset === 0 ? value : { ...value, items: [...(scenes?.items ?? []), ...value.items] });
      }

      async function loadStatus() {
        const value = await run(async () => unwrap(await remote.status(sessionId)));
        if (!value) return;
        setStatus(value);
        const nextId = gameId || value.list?.[0]?.gameId || "";
        if (nextId) {
          setGameId(nextId);
          await loadScenes(nextId, 0);
          setCoverage(value.list?.find((item) => item.gameId === nextId) ?? null);
        }
      }

      React.useEffect(() => { loadStatus(); }, []);

      React.useEffect(() => {
        if (!job || job.status !== "running" || !remote) return undefined;
        let timer = null;
        let stopped = false;
        const tick = async () => {
          try {
            const value = unwrap(await remote.jobStatus(sessionId, { jobId: job.jobId }));
            if (stopped) return;
            setJob(value.job);
            if (value.job.status !== "running") {
              if (value.job.status === "done") {
                setCoverage(value.job.result?.coverage ?? null);
                await loadStatus();
                setTab("story");
                flash("解包完成");
              } else if (value.job.status === "failed") {
                setError(value.job.error?.message ?? "解包失败");
              }
              return;
            }
            timer = setTimeout(tick, 700);
          } catch (e) {
            if (!stopped) setError(String(e?.message ?? e));
          }
        };
        timer = setTimeout(tick, 500);
        return () => { stopped = true; if (timer) clearTimeout(timer); };
      }, [job?.jobId, job?.status]);

      async function openScene(sceneId) {
        const value = await run(async () => unwrap(await remote.scene(sessionId, { gameId, sceneId })));
        if (value) { setDetail(value); setTab("story"); }
      }

      async function doDetect() {
        const value = await run(async () => unwrap(await remote.detect(sessionId, { path: pathInput.trim() })));
        if (value) setDetected(value);
      }

      async function doImport() {
        if (!consent) { setError("先勾选「我合法持有该游戏副本」"); return; }
        const value = await run(async () => unwrap(await remote.import(sessionId, { path: pathInput.trim(), consent: true })));
        if (value) { setJob({ jobId: value.jobId, status: "running", progress: { phase: "queued" } }); setTab("extract"); }
      }

      async function doSearch() {
        if (!query.trim()) return;
        const value = await run(async () => unwrap(await remote.search(sessionId, { gameId, query: query.trim() })));
        if (value) setResults(value);
      }

      async function loadCast() {
        const [people, glossary] = await Promise.all([
          run(async () => unwrap(await remote.characters(sessionId, { gameId }))),
          run(async () => unwrap(await remote.glossary(sessionId, { gameId, limit: 200 }))),
        ]);
        if (people) setCast(people);
        if (glossary) setTerms(glossary);
      }

      async function loadPicks() {
        const value = await run(async () => unwrap(await remote.picks(sessionId, { gameId })));
        if (value) setPicks(value);
      }

      async function loadRoutes() {
        const value = await run(async () => unwrap(await remote.routes(sessionId, { gameId })));
        if (value) setRoutes(value);
      }

      async function addPick(line) {
        const value = await run(async () => unwrap(await remote.addPick(sessionId, { gameId, kind: "line", refId: line.lineId })));
        if (value) flash("已收进同人准备篮");
      }

      async function doExport() {
        const value = await run(async () => unwrap(await remote.export(sessionId, { gameId, formats: ["story", "canon", "brief"] })));
        if (value) { setExported(value); flash("已导出"); }
      }

      const games = status?.list ?? [];
      const current = games.find((item) => item.gameId === gameId) ?? null;

      const header = h("div", { style: S.head },
        h("div", { style: S.title }, "游戏"),
        h("select", {
          value: gameId,
          onChange: (event) => { const id = event.target.value; setGameId(id); setDetail(null); setScenes(null); loadScenes(id, 0); },
          style: { ...S.input, flex: "0 1 180px" },
        }, games.length === 0 ? h("option", { value: "" }, "（还没有游戏）") : games.map((item) => h("option", { key: item.gameId, value: item.gameId }, item.title))),
      );

      const tabs = h("div", { style: S.tabs },
        [["library", "游戏库"], ["extract", "解包"], ["story", "剧情"], ["cast", "设定"], ["search", "检索"], ["prepare", "同人准备"]]
          .map(([id, label]) => h("button", { key: id, type: "button", style: S.tab(tab === id), onClick: () => { setTab(id); if (id === "cast" && !cast) loadCast(); if (id === "prepare") loadPicks(); } }, label)),
      );

      function renderLibrary() {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          games.length === 0 ? h("div", { style: S.empty }, "还没有导入游戏。把本地游戏目录填到下面，先探测再导入。") : null,
          ...games.map((item) => h("div", {
            key: item.gameId,
            style: { ...S.card, borderColor: item.gameId === gameId ? C.accent : C.border, cursor: "pointer" },
            onClick: () => { setGameId(item.gameId); setDetail(null); loadScenes(item.gameId, 0); },
          },
            h("div", { style: S.row }, h("b", null, item.title), h("span", { style: S.pill }, item.engine), h("span", { style: S.pill }, item.status)),
            h("div", { style: S.sub }, `场景 ${item.counts?.scenes ?? 0} · 台词 ${item.counts?.lines ?? 0} · 词条 ${item.counts?.glossary ?? 0}`),
            h("div", { style: { ...S.sub, wordBreak: "break-all" } }, item.root),
          )),
          h("div", { style: S.card2 },
            h("div", { style: S.sub, marginBottom: 4 }, "导入本地游戏（只读；必须是你合法持有的副本）"),
            h("div", { style: S.row },
              h("input", { style: S.input, placeholder: "D:\\Games\\某游戏", value: pathInput, onChange: (e) => setPathInput(e.target.value) }),
              h(Btn, { onClick: doDetect, disabled: busy || !pathInput.trim() }, "探测"),
              h(Btn, { onClick: doImport, disabled: busy || !pathInput.trim() || !consent }, "导入"),
            ),
            h("label", { style: { ...S.row, marginTop: 6, ...S.sub } },
              h("input", { type: "checkbox", checked: consent, onChange: (e) => setConsent(e.target.checked) }),
              "我合法持有该游戏副本，仅用于个人同人创作参考",
            ),
            detected ? h("div", { style: { ...S.card, marginTop: 6 } },
              h("div", { style: S.row }, h("b", null, detected.chosen?.label ?? "未知"), h("span", { style: S.pill }, `置信度 ${Math.round((detected.chosen?.confidence ?? 0) * 100)}%`)),
              h("div", { style: S.sub }, detected.chosen?.evidence?.join("；") ?? ""),
              h("div", { style: S.sub }, `文本容器 ${detected.containers?.filter((c) => c.textBearing).length ?? 0} 个；标题：${detected.meta?.title ?? ""}`),
            ) : null,
          ),
        );
      }

      function renderExtract() {
        const summary = coverage?.summary ?? current?.coverage ?? null;
        const containers = coverage?.containers ?? [];
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          job ? h("div", { style: S.card },
            h("div", { style: S.row }, h("b", null, "导入任务"), h("span", { style: S.pill }, job.status), h("span", { style: S.sub }, job.progress?.phase ?? "")),
            h("div", { style: S.sub }, `进度：${job.progress?.done ?? 0}/${job.progress?.total ?? 0}`),
            job.status === "running" ? h(Btn, { onClick: async () => { const value = await run(async () => unwrap(await remote.cancelJob(sessionId, { jobId: job.jobId }))); if (value) flash("已请求取消"); } }, "取消") : null,
          ) : h("div", { style: S.empty }, "还没有进行中的任务。到「游戏库」导入一个游戏。"),
          summary ? h("div", { style: S.card },
            h("div", { style: S.row }, h("b", null, "覆盖率")),
            h("div", { style: S.sub }, `容器 ${summary.containers ?? 0}（文本 ${summary.textBearing ?? 0}）；已解 ${summary.extracted ?? 0}；复用 ${summary.reused ?? 0}；错误 ${summary.errors ?? 0}；跳过单元 ${summary.skippedUnits ?? 0}`),
          ) : null,
          containers.length ? h("div", { style: S.list },
            ...containers.slice(0, 60).map((row) => h("div", { key: row.rel, style: { ...S.sub, display: "flex", justifyContent: "space-between", gap: 6 } },
              h("span", { style: { wordBreak: "break-all" } }, row.rel),
              h("span", null, `${row.status}${row.units ? ` · ${row.units}` : ""}`),
            )),
          ) : null,
        );
      }

      function renderStory() {
        if (routes) {
          const titleOf = (id) => routes.nodes.find((node) => node.sceneId === id)?.title ?? id;
          return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
            h("div", { style: S.row }, h(Btn, { onClick: () => setRoutes(null) }, "← 场景列表"), h("b", null, "路线图")),
            h("div", { style: S.sub }, `节点 ${routes.nodes.length} · 边 ${routes.edges.length} · 未解析 ${routes.unresolved}`),
            ...routes.edges.filter((edge) => edge.resolved).slice(0, 80).map((edge, index) => h("div", { key: index, style: S.sub },
              `${titleOf(edge.from)} → ${titleOf(edge.to)}（${edge.kind === "choice" ? "选项" : "跳转"}：${edge.label}）`,
            )),
            h("div", { style: { ...S.row, marginTop: 6 } }, h("b", null, "候选结局")),
            ...routes.endings.slice(0, 40).map((id) => h("div", { key: id, style: S.sub }, titleOf(id))),
            h("div", { style: { ...S.sub, marginTop: 6 } }, routes.note ?? ""),
          );
        }
        if (detail) {
          return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
            h("div", { style: S.row },
              h(Btn, { onClick: () => setDetail(null) }, "← 场景列表"),
              h("b", null, detail.scene?.title ?? ""),
              h("span", { style: S.pill }, `${detail.total} 句`),
            ),
            h("div", { style: S.list },
              ...detail.lines.map((line) => h("div", { key: line.lineId, style: S.line },
                h("div", null,
                  line.speakerName ? h("span", { style: S.speaker }, `${line.speakerName}：`) : null,
                  h("span", null, line.text),
                  h("button", { type: "button", style: { ...S.btn(), marginLeft: 6, padding: "0 6px" }, onClick: () => addPick(line) }, "收"),
                ),
                line.refs?.voice || line.refs?.cg ? h("div", { style: S.sub }, [line.refs?.voice ? `语音 ${line.refs.voice}` : "", line.refs?.cg ? `CG ${line.refs.cg}` : ""].filter(Boolean).join(" · ")) : null,
              )),
              ...detail.choices.map((choice) => h("div", { key: choice.choiceId, style: S.choice },
                choice.prompt ? h("div", { style: S.sub }, choice.prompt) : null,
                h("div", null, `[选项] ${choice.options.map((option) => option.text).join(" / ")}`),
              )),
            ),
          );
        }
        const items = scenes?.items ?? [];
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 6 } },
          h("div", { style: S.row }, h("span", { style: S.sub }, `共 ${scenes?.total ?? 0} 场`), h(Btn, { onClick: loadRoutes, disabled: busy || !gameId }, "路线图")),
          items.length === 0 ? h("div", { style: S.empty }, "这个游戏还没有可浏览的场景。") : null,
          ...items.map((scene) => h("div", {
            key: scene.sceneId, style: { ...S.card, cursor: "pointer" },
            onClick: () => openScene(scene.sceneId),
          },
            h("div", { style: S.row }, h("span", { style: { ...S.pill, minWidth: 26, textAlign: "center" } }, String((scene.seq ?? 0) + 1)), h("b", null, scene.title)),
            h("div", { style: S.sub }, `${scene.lineCount} 句${scene.choiceCount ? ` · ${scene.choiceCount} 个选项` : ""}`),
          )),
          scenes && scenes.items.length < scenes.total ? h(Btn, { onClick: () => loadScenes(gameId, scenes.items.length) }, "加载更多") : null,
        );
      }

      function renderCast() {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { style: S.row }, h("b", null, "人物"), h("span", { style: S.pill }, `${cast?.total ?? 0}`)),
          ...(cast?.characters ?? []).slice(0, 40).map((character) => h("div", { key: character.characterId, style: S.card },
            h("div", { style: S.row }, h("b", null, character.name), h("span", { style: S.pill }, `${character.lineCount} 句`), h("span", { style: S.sub }, `出场 ${character.sceneCount} 场`)),
            character.aliases?.length ? h("div", { style: S.sub }, `别名：${character.aliases.join("、")}`) : null,
            ...character.quotes.slice(0, 2).map((quote, index) => h("div", { key: index, style: { ...S.sub, marginTop: 2 } }, `「${quote.text}」`)),
          )),
          h("div", { style: S.row, marginTop: 4 }, h("b", null, "词条"), h("span", { style: S.pill }, `${terms?.total ?? 0}`)),
          ...(terms?.items ?? []).slice(0, 60).map((term) => h("div", { key: term.glossaryId, style: { ...S.sub, display: "flex", gap: 6 } },
            h("span", { style: S.pill }, term.kind),
            h("span", null, term.name),
            term.description ? h("span", { style: { opacity: 0.8 } }, `— ${term.description}`) : null,
          )),
        );
      }

      function renderSearch() {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { style: S.row },
            h("input", { style: S.input, placeholder: "搜台词/角色/词条", value: query, onChange: (e) => setQuery(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") doSearch(); } }),
            h(Btn, { onClick: doSearch, disabled: busy }, "搜索"),
          ),
          results ? h("div", { style: S.sub }, `命中 ${results.total} 条`) : null,
          ...(results?.items ?? []).map((item) => h("div", {
            key: item.lineId ?? item.glossaryId,
            style: { ...S.card, cursor: item.kind === "line" ? "pointer" : "default" },
            onClick: () => { if (item.kind === "line") openScene(item.sceneId); },
          },
            h("div", { style: S.sub }, `${item.sceneTitle ?? ""}${item.speakerName ? ` · ${item.speakerName}` : ""}`),
            h("div", null, item.text ?? `${item.term}：${item.description ?? ""}`),
          )),
        );
      }

      function renderPrepare() {
        return h("div", { style: { display: "flex", flexDirection: "column", gap: 8 } },
          h("div", { style: S.row }, h("b", null, "同人准备篮"), h("span", { style: S.pill }, `${picks?.total ?? 0}`)),
          (picks?.items ?? []).length === 0 ? h("div", { style: S.empty }, "在剧情里点「收」，把关键台词收进来。") : null,
          ...(picks?.items ?? []).map((pick) => h("div", { key: pick.pickId, style: S.card },
            h("div", { style: S.sub }, `${pick.kind} · ${pick.refId}`),
            pick.note ? h("div", null, pick.note) : null,
          )),
          h("div", { style: S.card2 },
            h("div", { style: S.sub, marginBottom: 4 }, "导出（只写 .dsh-novel-game/exports/）"),
            h("div", { style: S.row },
              h(Btn, { onClick: doExport, disabled: busy || !gameId }, "导出三件套"),
              h(Btn, { onClick: doExport, disabled: busy || !gameId }, "再导一次"),
            ),
            exported ? h("div", { style: { ...S.sub, marginTop: 6, wordBreak: "break-all" } },
              `story：${exported.files?.story ?? ""}`,
              h("br"), `canon：${exported.files?.canon ?? ""}`,
              h("br"), `brief：${exported.files?.brief ?? ""}`,
              h("br"), "在 fanfic 里用 /fic import 指到 story.md 即可建 canon。",
            ) : null,
          ),
        );
      }

      return h("div", { style: S.wrap },
        header,
        tabs,
        tab === "library" ? renderLibrary() : null,
        tab === "extract" ? renderExtract() : null,
        tab === "story" ? renderStory() : null,
        tab === "cast" ? renderCast() : null,
        tab === "search" ? renderSearch() : null,
        tab === "prepare" ? renderPrepare() : null,
        notice ? h("div", { style: S.notice }, notice) : null,
        error ? h("div", { style: S.error }, error) : null,
      );
    }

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
            id: TAB_ID,
            kind: TAB_KIND,
            priority: "extension",
            keepMounted: true,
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
