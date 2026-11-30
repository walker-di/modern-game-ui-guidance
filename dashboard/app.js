(function () {
  const state = {
    results: null,
    sandboxes: null,
    selectedTaskId: null,
    activeTab: "sandboxes",
  };

  async function loadJsonWithFallback(paths) {
    for (const url of paths) {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (res.ok) return await res.json();
      } catch {
        // Ignore and try next path
      }
    }
    return null;
  }

  function pct(rate) {
    return `${Math.round((rate || 0) * 100)}%`;
  }

  function escapeHtml(str) {
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function computeSimpleUnifiedDiff(beforeStr, afterStr) {
    const a = beforeStr.split(/\r?\n/);
    const b = afterStr.split(/\r?\n/);
    // Myers/LCS on trimmed lines (bounded to 400 lines each for instant UI render)
    const n = Math.min(a.length, 400);
    const m = Math.min(b.length, 400);
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }
    const out = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        out.push({ type: "ctx", text: `  ${a[i]}` });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({ type: "del", text: `- ${a[i]}` });
        i++;
      } else {
        out.push({ type: "add", text: `+ ${b[j]}` });
        j++;
      }
    }
    while (i < n) out.push({ type: "del", text: `- ${a[i++]}` });
    while (j < m) out.push({ type: "add", text: `+ ${b[j++]}` });
    return out;
  }

  function renderSummary() {
    const r = state.results;
    const s = r.summary;
    document.getElementById("env-pill").textContent =
      `Node ${r.environment.nodeVersion} · Chromium ${r.environment.chromiumVersion} · ${r.tasks.length} tasks · ${s.totalChecks} browser/AST checks`;

    const kpis = [
      {
        label: "CLI-Guided Pass Rate",
        value: `${pct(s.guided.checkPassRate)}`,
        cls: "kpi-pass",
        sub: `${s.guided.checksPassed}/${s.totalChecks} checks · ${s.guided.tasksPassed}/${s.totalTasks} tasks 100%`,
      },
      {
        label: "Unguided Baseline",
        value: `${pct(s.baseline.checkPassRate)}`,
        cls: "kpi-fail",
        sub: `${s.baseline.checksPassed}/${s.totalChecks} checks · ${s.baseline.tasksPassed}/${s.totalTasks} tasks 100%`,
      },
      {
        label: "Legacy Anti-Patterns Fixed",
        value: `${s.baseline.legacyScanTotalFindings} → ${s.guided.legacyScanTotalFindings}`,
        cls: "kpi-accent",
        sub: `Errors: ${s.baseline.legacyScanErrors} → ${s.guided.legacyScanErrors} · Warns: ${s.baseline.legacyScanWarns} → ${s.guided.legacyScanWarns}`,
      },
      {
        label: "Offline Hybrid Search",
        value: `${s.cli.avgSearchElapsedMs} ms`,
        cls: "kpi-accent",
        sub: `Target guide Recall@8: ${pct(s.cli.avgTargetRecallAt8)} (BM25 + int8 RRF)`,
      },
    ];

    const kpiGrid = document.getElementById("kpi-grid");
    kpiGrid.innerHTML = kpis
      .map(
        (k) => `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-value ${k.cls}">${escapeHtml(k.value)}</div>
        <div class="kpi-sub">${escapeHtml(k.sub)}</div>
      </div>`
      )
      .join("");
  }

  function renderTable() {
    const tbody = document.getElementById("task-tbody");
    tbody.innerHTML = state.results.tasks
      .map((t) => {
        const selected = t.id === state.selectedTaskId ? "selected" : "";
        return `
        <tr class="task-row ${selected}" data-task-id="${escapeHtml(t.id)}">
          <td>
            <strong>${escapeHtml(t.id)}</strong>
            <div style="font-size:11px;color:var(--muted);">${escapeHtml(t.title)}</div>
          </td>
          <td>
            <div class="bar-wrap"><div class="bar-fill baseline" style="width:${pct(t.baseline.passRate)}"></div></div>
            <span>${t.baseline.passedChecks}/${t.baseline.totalChecks} (${pct(t.baseline.passRate)})</span>
          </td>
          <td>
            <div class="bar-wrap"><div class="bar-fill guided" style="width:${pct(t.guided.passRate)}"></div></div>
            <span class="badge badge-pass">${t.guided.passedChecks}/${t.guided.totalChecks} (${pct(t.guided.passRate)})</span>
          </td>
          <td>
            <span class="badge badge-fail">${t.baseline.legacyScan.total}</span>
            →
            <span class="badge ${t.guided.legacyScan.total === 0 ? "badge-pass" : "badge-info"}">${t.guided.legacyScan.total}</span>
          </td>
          <td>
            <span class="badge badge-info">${t.cliGuidance.searchElapsedMs}ms · Recall ${pct(t.cliGuidance.recallAt8)}</span>
          </td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll(".task-row").forEach((row) => {
      row.addEventListener("click", () => {
        selectTask(row.dataset.taskId);
      });
    });

    const select = document.getElementById("task-select");
    select.innerHTML = state.results.tasks
      .map(
        (t) =>
          `<option value="${escapeHtml(t.id)}" ${t.id === state.selectedTaskId ? "selected" : ""}>${escapeHtml(t.id)}</option>`
      )
      .join("");
  }

  function renderInspector() {
    const task = state.results.tasks.find((t) => t.id === state.selectedTaskId);
    if (!task) return;

    document.getElementById("cli-meta").innerHTML = `
      <span>Query: <code>${escapeHtml(task.searchQuery)}</code></span>
      <span>Top retrieved: <code>${escapeHtml(task.cliGuidance.retrievedGuideIds.join(", "))}</code></span>
      <span>Search time: <strong>${task.cliGuidance.searchElapsedMs}ms</strong></span>
      <span>Diff: <strong>+${task.delta.addedLines} / -${task.delta.removedLines} lines</strong></span>
    `;

    const sandboxView = document.getElementById("view-sandboxes");
    const checksView = document.getElementById("view-checks");
    const diffView = document.getElementById("view-diff");

    sandboxView.hidden = state.activeTab !== "sandboxes";
    checksView.hidden = state.activeTab !== "checks";
    diffView.hidden = state.activeTab !== "diff";

    const assets = state.sandboxes ? state.sandboxes[task.id] : null;

    if (state.activeTab === "sandboxes") {
      const baseFrame = document.getElementById("frame-baseline");
      const guidedFrame = document.getElementById("frame-guided");
      document.getElementById("badge-baseline").textContent =
        `${task.baseline.passedChecks}/${task.baseline.totalChecks} (${pct(task.baseline.passRate)}) · ${task.baseline.legacyScan.total} scan findings`;
      document.getElementById("badge-guided").textContent =
        `${task.guided.passedChecks}/${task.guided.totalChecks} (${pct(task.guided.passRate)}) · ${task.guided.legacyScan.total} scan findings`;

      if (assets) {
        baseFrame.srcdoc = assets.baselineHtml;
        guidedFrame.srcdoc = assets.guidedHtml;
      } else {
        baseFrame.src = `../${task.baseline.artifact}`;
        guidedFrame.src = `../${task.guided.artifact}`;
      }
    } else if (state.activeTab === "checks") {
      const renderList = (arm) =>
        arm.checks
          .map(
            (c) => `
          <li class="check-item ${c.passed ? "pass" : "fail"}">
            <div><strong>${c.passed ? "✓" : "✗"} ${escapeHtml(c.id)}</strong> — ${escapeHtml(c.label)}</div>
            <div class="check-detail">${escapeHtml(c.detail)}</div>
          </li>`
          )
          .join("");

      document.getElementById("checks-baseline-list").innerHTML = renderList(
        task.baseline
      );
      document.getElementById("checks-guided-list").innerHTML = renderList(
        task.guided
      );
    } else if (state.activeTab === "diff") {
      const diffBox = document.getElementById("diff-box");
      if (!assets) {
        diffBox.textContent = "Sandbox source bundle not loaded.";
        return;
      }
      const lines = computeSimpleUnifiedDiff(
        assets.baselineHtml,
        assets.guidedHtml
      );
      diffBox.innerHTML = lines
        .map(
          (l) =>
            `<span class="diff-line diff-${l.type}">${escapeHtml(l.text)}</span>`
        )
        .join("");
    }
  }

  function selectTask(taskId) {
    state.selectedTaskId = taskId;
    renderTable();
    renderInspector();
  }

  async function init() {
    const results =
      (await loadJsonWithFallback([
        "./evals/results.json",
        "../evals/results.json",
      ])) || window.__MGUI_EVAL_RESULTS__;

    const sandboxes =
      (await loadJsonWithFallback(["./data/sandboxes.json"])) ||
      window.__MGUI_SANDBOXES__;

    if (!results || !results.tasks || results.tasks.length === 0) {
      document.getElementById("env-pill").textContent =
        "No evals/results.json found — run pnpm eval";
      return;
    }

    state.results = results;
    state.sandboxes = sandboxes;
    state.selectedTaskId = results.tasks[0].id;

    renderSummary();
    renderTable();
    renderInspector();

    document.getElementById("task-select").addEventListener("change", (e) => {
      selectTask(e.target.value);
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll(".tab-btn").forEach((b) => {
          b.setAttribute(
            "aria-selected",
            b.dataset.tab === state.activeTab ? "true" : "false"
          );
        });
        renderInspector();
      });
    });
  }

  init();
})();
