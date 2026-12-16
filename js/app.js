/**
 * Main interactive controller for FRN4-900 Site Support Layout PWA.
 */

import {
  DEFAULT_CONFIG,
  cloneConfig,
  nearestCChannel,
  panelOffsetForX,
  solveSiteRun,
} from "./solver.js";
import { computePrintStrips, renderPlanStripSvg } from "./renderer.js";

const STORAGE_KEY = "frn4_site_layout_state_v1";

// Application State
const state = {
  startMm: 1640,
  totalLengthMm: 12000,
  allowCuts: true,
  mode: "pinned", // "pinned" or "auto"
  obstacles: [], // [{ id, type: "post"|"obstacle", centerMm?, startMm?, endMm?, label }]
  selectedPostId: null,
  zoomPxPerMm: 0.22,
  settingsUnlocked: false,
  cfg: cloneConfig(DEFAULT_CONFIG),
  lastResult: null,
};

// DOM Elements
const $ = (id) => document.getElementById(id);

const els = {
  offlinePill: $("offline-pill"),
  btnPrint: $("btn-print"),
  inputStart: $("input-start"),
  btnStartMinus: $("btn-start-minus"),
  btnStartPlus: $("btn-start-plus"),
  btnAutoStart: $("btn-auto-start"),
  startCchHint: $("start-cch-hint"),
  inputLength: $("input-length"),
  btnCutsAllow: $("btn-cuts-allow"),
  btnCutsNone: $("btn-cuts-none"),
  cutModeHint: $("cut-mode-hint"),
  lengthPresets: $("length-presets"),
  btnToggleObsForm: $("btn-toggle-obs-form"),
  btnClearObs: $("btn-clear-obs"),
  obstaclesChips: $("obstacles-chips"),
  obsForm: $("obs-form"),
  obsFrom: $("obs-from"),
  obsTo: $("obs-to"),
  obsLabel: $("obs-label"),
  btnCancelObs: $("btn-cancel-obs"),
  settingsLockBadge: $("settings-lock-badge"),
  btnToggleLock: $("btn-toggle-lock"),
  btnResetDefaults: $("btn-reset-defaults"),
  cfgRungPitch: $("cfg-rung-pitch"),
  rungPitchPresets: $("rung-pitch-presets"),
  cfgRungWidth: $("cfg-rung-width"),
  cfgLadderWidth: $("cfg-ladder-width"),
  cfgArmWidth: $("cfg-arm-width"),
  cfgMaxSpan: $("cfg-max-span"),
  cfgMinSpan: $("cfg-min-span"),
  cfgMaxOverhang: $("cfg-max-overhang"),
  cfgRungBuffer: $("cfg-rung-buffer"),
  cfgBoltThru: $("cfg-bolt-thru"),
  cfgBoltThruTol: $("cfg-bolt-thru-tol"),
  cfgSectionLen: $("cfg-section-len"),
  cfgMinCut: $("cfg-min-cut"),
  cfgPanelPhase: $("cfg-panel-phase"),
  statusSection: $("status-section"),
  planSection: $("plan-section"),
  planViewport: $("plan-viewport"),
  btnZoomOut: $("btn-zoom-out"),
  btnZoomIn: $("btn-zoom-in"),
  btnZoomFit: $("btn-zoom-fit"),
  zoomReadout: $("zoom-readout"),
  postInspector: $("post-inspector"),
  scheduleSection: $("schedule-section"),
  scheduleSubtitle: $("schedule-subtitle"),
  setoutTbody: $("setout-tbody"),
  spliceSection: $("splice-section"),
  spliceTbody: $("splice-tbody"),
  printSheet: $("print-sheet"),
};

// ---------------------------------------------------------------------------
// Formatting Helpers
// ---------------------------------------------------------------------------

function fmtMm(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? r.toLocaleString("en-AU") : r.toFixed(1);
}

function fmtSigned(v) {
  const r = Math.round(v);
  return `${r >= 0 ? "+" : "−"}${Math.abs(r).toLocaleString("en-AU")}`;
}

function groupCutList(sectionLengths, standardLen) {
  const groups = [];
  let idx = 0;
  while (idx < sectionLengths.length) {
    const len = sectionLengths[idx];
    const isStd = Math.abs(len - standardLen) < 0.5;
    if (isStd) {
      let j = idx;
      while (j < sectionLengths.length && Math.abs(sectionLengths[j] - standardLen) < 0.5) {
        j++;
      }
      const count = j - idx;
      groups.push({
        label:
          count === 1
            ? `Sec ${idx + 1}: ${fmtMm(len)} mm`
            : `Sec ${idx + 1}–${j}: ${count} × ${fmtMm(len)} mm`,
        isCut: false,
      });
      idx = j;
    } else {
      const trim = Math.round(standardLen - len);
      groups.push({
        label: `Sec ${idx + 1}: ${fmtMm(len)} mm (cut −${fmtMm(trim)})`,
        isCut: true,
      });
      idx++;
    }
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Persistence (Local Offline Storage)
// ---------------------------------------------------------------------------

function saveState() {
  try {
    const payload = {
      startMm: state.startMm,
      totalLengthMm: state.totalLengthMm,
      allowCuts: state.allowCuts,
      obstacles: state.obstacles,
      cfg: state.cfg,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota / private mode issues
  }
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.startMm === "number" && Number.isFinite(saved.startMm)) {
      state.startMm = saved.startMm;
    }
    if (typeof saved.totalLengthMm === "number" && saved.totalLengthMm >= 600) {
      state.totalLengthMm = saved.totalLengthMm;
    }
    if (typeof saved.allowCuts === "boolean") {
      state.allowCuts = saved.allowCuts;
    }
    if (Array.isArray(saved.obstacles)) {
      state.obstacles = saved.obstacles;
    }
    if (saved.cfg && saved.cfg.ladder && saved.cfg.constraints) {
      const def = cloneConfig(DEFAULT_CONFIG);
      state.cfg = {
        ...def,
        ...saved.cfg,
        ceiling: { ...def.ceiling, ...(saved.cfg.ceiling || {}) },
        postFoot: { ...def.postFoot, ...(saved.cfg.postFoot || {}) },
        ladder: { ...def.ladder, ...(saved.cfg.ladder || {}) },
        constraints: { ...def.constraints, ...(saved.cfg.constraints || {}) },
        solver: { ...def.solver, ...(saved.cfg.solver || {}) },
      };
    }
  } catch {
    // Ignore malformed saved state
  }
}

// ---------------------------------------------------------------------------
// Core Solve & Render Cycle
// ---------------------------------------------------------------------------

function syncInputsFromState() {
  els.inputStart.value = String(state.startMm);
  els.inputLength.value = String(state.totalLengthMm);

  els.btnCutsAllow.className = `seg-btn${state.allowCuts ? " active" : ""}`;
  els.btnCutsNone.className = `seg-btn${!state.allowCuts ? " active-nocuts" : ""}`;

  const secLen = state.cfg.ladder.sectionLengthMm;
  if (!state.allowCuts) {
    const nSec = Math.max(1, Math.round(state.totalLengthMm / secLen));
    const snapped = nSec * secLen;
    els.cutModeHint.classList.remove("hidden");
    if (Math.abs(snapped - state.totalLengthMm) > 0.5) {
      els.cutModeHint.className = "field-hint hint-amber";
      els.cutModeHint.textContent = `No-Cuts mode: snapped to ${nSec} × ${fmtMm(secLen)} mm = ${fmtMm(snapped)} mm (full uncut lengths only)`;
    } else {
      els.cutModeHint.className = "field-hint";
      els.cutModeHint.textContent = `No-Cuts mode: strictly ${nSec} × ${fmtMm(secLen)} mm uncut sections (no trims or strategic cuts)`;
    }
  } else {
    els.cutModeHint.classList.add("hidden");
  }

  for (const btn of els.lengthPresets.querySelectorAll(".chip")) {
    btn.classList.toggle("active", Number(btn.dataset.len) === state.totalLengthMm);
  }

  const cch = nearestCChannel(state.startMm, state.cfg);
  const pInfo = panelOffsetForX(state.startMm, state.cfg);
  els.startCchHint.textContent = `Panel #${pInfo.panelNumber} +${fmtMm(pInfo.offsetMm)} mm  |  Nearest C-CH: #${cch.index} (${fmtSigned(cch.offsetMm)} mm)`;

  // Sync hardware settings inputs
  els.cfgRungPitch.value = String(state.cfg.ladder.rungPitchMm);
  els.cfgRungWidth.value = String(state.cfg.ladder.rungWidthMm);
  els.cfgLadderWidth.value = String(state.cfg.ladder.widthMm);
  els.cfgArmWidth.value = String(state.cfg.postFoot.supportArmWidthMm);
  els.cfgMaxSpan.value = String(state.cfg.constraints.maxSpanMm);
  els.cfgMinSpan.value = String(state.cfg.constraints.minSpanMm);
  els.cfgMaxOverhang.value = String(state.cfg.constraints.maxEndCantileverMm);
  els.cfgRungBuffer.value = String(state.cfg.constraints.rungMinEdgeClearanceMm);
  els.cfgBoltThru.checked = state.cfg.constraints.allowBoltThroughRung !== false;
  els.cfgBoltThruTol.value = String(state.cfg.constraints.boltThroughRungTolMm ?? 5);
  els.cfgSectionLen.value = String(state.cfg.ladder.sectionLengthMm);
  els.cfgMinCut.value = String(state.cfg.ladder.minCutLengthMm);
  els.cfgPanelPhase.value = String(state.cfg.ceiling.patternPhaseOffsetMm || 0);

  for (const btn of els.rungPitchPresets.querySelectorAll(".chip")) {
    btn.classList.toggle("active", Number(btn.dataset.pitch) === state.cfg.ladder.rungPitchMm);
  }
}

function renderObstacleChips() {
  els.btnClearObs.classList.toggle("hidden", state.obstacles.length === 0);
  if (state.obstacles.length === 0) {
    els.obstaclesChips.innerHTML =
      '<span class="muted-text">None — tap any post on the plan or table below to block &amp; re-solve around a clash.</span>';
    return;
  }

  els.obstaclesChips.innerHTML = "";
  for (const obs of state.obstacles) {
    const chip = document.createElement("span");
    chip.className = "chip-obs";
    const text =
      obs.type === "post"
        ? `Blocked @ ${fmtMm(obs.centerMm)} mm`
        : `${obs.label || "Obstacle"}: ${fmtMm(obs.startMm)}–${fmtMm(obs.endMm)} mm`;
    chip.textContent = text;

    const rm = document.createElement("button");
    rm.type = "button";
    rm.title = "Remove block";
    rm.textContent = "×";
    rm.addEventListener("click", () => {
      state.obstacles = state.obstacles.filter((o) => o.id !== obs.id);
      runSolveAndRender();
    });
    chip.appendChild(rm);
    els.obstaclesChips.appendChild(chip);
  }
}

function runSolveAndRender() {
  saveState();
  syncInputsFromState();
  renderObstacleChips();

  const res = solveSiteRun(state.cfg, {
    startMm: state.startMm,
    totalLengthMm: state.totalLengthMm,
    mode: state.mode,
    obstacles: state.obstacles,
    allowCuts: state.allowCuts,
  });

  // If auto-mode found a new optimal start, update the input field & switch back to pinned so user can tweak freely
  if (state.mode === "auto" && res.solution) {
    state.startMm = res.solution.geometry.ladderStartMm;
    state.mode = "pinned";
    saveState();
    syncInputsFromState();
  }

  state.lastResult = res;

  if (
    state.selectedPostId &&
    (!res.solution || !res.solution.posts.some((p) => p.postId === state.selectedPostId))
  ) {
    state.selectedPostId = null;
  }

  renderStatusCard(res);
  renderInteractivePlan(res);
  renderPostInspector(res);
  renderSetOutTable(res);
  renderSpliceTable(res);
}

function renderStatusCard(res) {
  const sec = els.statusSection;
  sec.className = "card status-card";

  if (!res.solution) {
    sec.classList.add("status-fail");
    const rep = res.report;
    const conflict = rep ? rep.primaryConflict : "No feasible support layout found.";
    const detailItems = (rep?.details || [])
      .map((d) => `<li>${d}</li>`)
      .join("");
    const nearBtn =
      rep && rep.nearestFeasibleUncutStartMm !== null
        ? `<button id="btn-apply-nearest" type="button" class="btn btn-primary btn-sm">
             Apply Nearest Uncut Start (${fmtMm(rep.nearestFeasibleUncutStartMm)} mm, ${fmtSigned(rep.nearestFeasibleUncutStartMm - state.startMm)} mm)
           </button>`
        : "";
    const enableCutsBtn = !state.allowCuts
      ? `<button id="btn-enable-cuts-fallback" type="button" class="btn btn-amber btn-sm">
           Allow Cuts &amp; Re-Solve
         </button>`
      : "";
    const headerBadge = !state.allowCuts
      ? `✕ NO UNCUT SOLUTION AT START ${fmtMm(state.startMm)} mm (NO-CUTS MODE)`
      : `✕ NO FEASIBLE SOLUTION AT START ${fmtMm(state.startMm)} mm`;
    sec.innerHTML = `
      <div class="status-top">
        <span class="status-badge badge-fail">${headerBadge}</span>
        <div class="conflict-actions">
          ${nearBtn}
          ${enableCutsBtn}
        </div>
      </div>
      <div class="conflict-box">
        <h3>${conflict}</h3>
        ${detailItems ? `<ul>${detailItems}</ul>` : ""}
      </div>
    `;
    const applyBtn = $("btn-apply-nearest");
    if (applyBtn) {
      applyBtn.addEventListener("click", () => {
        state.startMm = rep.nearestFeasibleUncutStartMm;
        state.mode = "pinned";
        runSolveAndRender();
      });
    }
    const cutsFallbackBtn = $("btn-enable-cuts-fallback");
    if (cutsFallbackBtn) {
      cutsFallbackBtn.addEventListener("click", () => {
        state.allowCuts = true;
        state.mode = "pinned";
        runSolveAndRender();
      });
    }
    return;
  }

  const sol = res.solution;
  const geom = sol.geometry;
  const cutCount = geom.sectionLengthsMm.filter(
    (l) => Math.abs(l - state.cfg.ladder.sectionLengthMm) > 0.5
  ).length;
  const isOk = res.violations.length === 0;
  sec.classList.add(isOk ? (cutCount > 0 ? "status-warn" : "status-ok") : "status-fail");

  const statusText =
    res.status === "uncut_feasible" || res.status === "optimal_auto"
      ? `✓ VERIFIED · 0 VIOLATIONS (UNCUT RUN)`
      : res.status === "trimmed_section1"
        ? `✓ VERIFIED · 0 VIOLATIONS (SECTION 1 TRIMMED −${fmtMm(geom.firstSectionTrimMm)} mm · EXACT TOTAL LENGTH)`
        : `✓ VERIFIED · 0 VIOLATIONS (${cutCount} STRATEGIC CUTS · EXACT TOTAL LENGTH)`;

  const badgeCls = !isOk ? "badge-fail" : cutCount > 0 ? "badge-amber" : "badge-ok";
  const cutGroups = groupCutList(geom.sectionLengthsMm, state.cfg.ladder.sectionLengthMm);

  sec.innerHTML = `
    <div class="status-top">
      <span class="status-badge ${badgeCls}">${statusText}</span>
      <span class="muted-text">Run: ${fmtMm(geom.ladderStartMm)} → ${fmtMm(geom.ladderEndMm)} mm (${fmtMm(geom.totalLengthMm)} mm)</span>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="kpi-label">Support Posts</div>
        <div class="kpi-val">${sol.postCount}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Spans (min–max)</div>
        <div class="kpi-val">${fmtMm(sol.minSpanMm)}–${fmtMm(sol.maxSpanMm)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Overhangs (S / E)</div>
        <div class="kpi-val">${fmtMm(sol.startOverhangMm)} / ${fmtMm(sol.endOverhangMm)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Rung Clearance</div>
        <div class="kpi-val">${fmtMm(sol.minRungClearGapMm)} mm${sol.boltThroughRungCount > 0 ? ` · ${sol.boltThroughRungCount} thru` : ""}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Max N4 Splice</div>
        <div class="kpi-val">${(sol.maxSpliceSpanFraction * 100).toFixed(1)}%</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Min Bolt Margin</div>
        <div class="kpi-val">${fmtMm(sol.minBoltEdgeMarginMm)} mm</div>
      </div>
    </div>

    <div class="cut-banner ${cutCount > 0 ? "has-cuts" : ""}">
      <strong>Cut List (${geom.sectionLengthsMm.length} sections · Total ${fmtMm(geom.totalLengthMm)} mm):</strong>
      <div class="cut-list-chips">
        ${cutGroups
          .map((g) => `<span class="cut-chip ${g.isCut ? "is-cut" : ""}">${g.label}</span>`)
          .join("")}
      </div>
    </div>
  `;
}

function renderInteractivePlan(res) {
  const sol = res.solution;
  const xLo = Math.min(state.cfg.ceiling.datumMm, state.startMm) - 220;
  const xHi = (sol ? sol.geometry.ladderEndMm : state.startMm + state.totalLengthMm) + 260;

  const prevScroll = els.planViewport.scrollLeft;
  const svg = renderPlanStripSvg(state.cfg, sol, {
    xLo,
    xHi,
    obstacles: state.obstacles,
    selectedPostId: state.selectedPostId,
    interactive: true,
    pixelsPerMm: state.zoomPxPerMm,
  });

  svg.addEventListener("click", (evt) => {
    const group = evt.target.closest(".post-group");
    if (!group) return;
    const pid = group.getAttribute("data-post-id");
    state.selectedPostId = state.selectedPostId === pid ? null : pid;
    renderInteractivePlan(state.lastResult);
    renderPostInspector(state.lastResult);
    highlightSelectedRow();
  });

  els.planViewport.innerHTML = "";
  els.planViewport.appendChild(svg);
  els.planViewport.scrollLeft = prevScroll;

  els.zoomReadout.textContent = `${Math.round((state.zoomPxPerMm / 0.22) * 100)}%`;
}

function renderPostInspector(res) {
  if (!res.solution || !state.selectedPostId) {
    els.postInspector.classList.add("hidden");
    return;
  }
  const p = res.solution.posts.find((item) => item.postId === state.selectedPostId);
  if (!p) {
    els.postInspector.classList.add("hidden");
    return;
  }

  const rungText = p.boltThroughRung
    ? `BOLT THROUGH RUNG (offset ${fmtMm(p.rungCenterOffsetMm)} mm)`
    : `Rung Gap: ${fmtMm(p.rungClearGapMm)} mm`;
  els.postInspector.classList.remove("hidden");
  els.postInspector.innerHTML = `
    <div class="inspector-info">
      <div class="inspector-title">
        ${p.postId} · +${fmtMm(p.distFromLadderStartMm)} mm from Start · Panel #${p.panelNumber} +${fmtMm(p.offsetFromPanelStartMm)} mm (Ref ${fmtMm(p.centerlineMm)} mm)
      </div>
      <div class="inspector-meta">
        C-CH #${p.nearestCChannelIndex} ${fmtSigned(p.cChannelOffsetMm)} mm &nbsp;|&nbsp;
        Bolts: ${fmtMm(p.leftBoltMm)} / ${fmtMm(p.rightBoltMm)} (margin ${fmtMm(p.minBoltEdgeMarginMm)} mm) &nbsp;|&nbsp;
        ${rungText} &nbsp;|&nbsp;
        Window: [${fmtMm(p.windowStartMm)}, ${fmtMm(p.windowEndMm)}]
      </div>
    </div>
    <div class="inspector-actions">
      <button id="btn-block-selected" type="button" class="btn btn-amber btn-sm">
        ⊘ Block ${p.postId} &amp; Re-Solve
      </button>
      <button id="btn-close-inspector" type="button" class="btn btn-ghost btn-sm">×</button>
    </div>
  `;

  $("btn-block-selected").addEventListener("click", () => blockPostAt(p.centerlineMm));
  $("btn-close-inspector").addEventListener("click", () => {
    state.selectedPostId = null;
    renderInteractivePlan(state.lastResult);
    renderPostInspector(state.lastResult);
    highlightSelectedRow();
  });
}

function blockPostAt(centerMm) {
  state.obstacles.push({
    id: `post_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: "post",
    centerMm,
    label: `Blocked @ ${Math.round(centerMm)}`,
  });
  state.selectedPostId = null;
  runSolveAndRender();
}

function scrollPlanToMm(xMm) {
  const sol = state.lastResult?.solution;
  const xLo = Math.min(state.cfg.ceiling.datumMm, state.startMm) - 220;
  const targetPx = (xMm - xLo) * state.zoomPxPerMm - els.planViewport.clientWidth / 2;
  els.planViewport.scrollTo({ left: Math.max(0, targetPx), behavior: "smooth" });
}

function highlightSelectedRow() {
  for (const tr of els.setoutTbody.querySelectorAll("tr")) {
    tr.classList.toggle("row-selected", tr.dataset.postId === state.selectedPostId);
  }
}

function renderSetOutTable(res) {
  if (!res.solution) {
    els.scheduleSection.classList.add("hidden");
    return;
  }
  els.scheduleSection.classList.remove("hidden");
  const sol = res.solution;
  els.scheduleSubtitle.textContent = `${sol.postCount} posts · Tap a row to locate on plan, or Block to skip`;
  els.setoutTbody.innerHTML = "";

  for (const p of sol.posts) {
    const tr = document.createElement("tr");
    tr.dataset.postId = p.postId;
    if (p.postId === state.selectedPostId) tr.classList.add("row-selected");

    const rungCell = p.boltThroughRung
      ? `<td><span class="badge-bt">BOLT THRU (${fmtMm(p.rungCenterOffsetMm)})</span></td>`
      : `<td class="val-ok">${fmtMm(p.rungClearGapMm)} mm</td>`;

    tr.innerHTML = `
      <td class="sticky-col">${p.postId}</td>
      <td class="val-primary">+${fmtMm(p.distFromLadderStartMm)}</td>
      <td>${fmtMm(p.centerlineMm)}</td>
      <td>${p.spanFromPrevMm === null ? "—" : fmtMm(p.spanFromPrevMm)}</td>
      <td class="val-cch">#${p.nearestCChannelIndex} ${fmtSigned(p.cChannelOffsetMm)}</td>
      <td>${fmtMm(p.leftBoltMm)} / ${fmtMm(p.rightBoltMm)}</td>
      ${rungCell}
      <td><button type="button" class="btn-block-row" data-block-x="${p.centerlineMm}">Block</button></td>
    `;

    tr.addEventListener("click", (evt) => {
      if (evt.target.closest(".btn-block-row")) {
        blockPostAt(p.centerlineMm);
        return;
      }
      state.selectedPostId = p.postId;
      renderInteractivePlan(state.lastResult);
      renderPostInspector(state.lastResult);
      highlightSelectedRow();
      scrollPlanToMm(p.centerlineMm);
    });

    els.setoutTbody.appendChild(tr);
  }
}

function renderSpliceTable(res) {
  if (!res.solution || res.solution.splices.length === 0) {
    els.spliceSection.classList.add("hidden");
    return;
  }
  els.spliceSection.classList.remove("hidden");
  els.spliceTbody.innerHTML = "";
  for (const s of res.solution.splices) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="val-purple">${s.spliceId}</td>
      <td class="val-primary">+${fmtMm(s.distFromLadderStartMm)}</td>
      <td>${fmtMm(s.positionMm)}</td>
      <td>${s.leftPostId}–${s.rightPostId} (${fmtMm(s.localSpanMm)} mm)</td>
      <td>${s.nearestPostId}: ${fmtMm(s.nearestPostDistMm)} mm</td>
      <td class="val-ok">${(s.spanFraction * 100).toFixed(1)}% &le; 25%</td>
    `;
    tr.addEventListener("click", () => scrollPlanToMm(s.positionMm));
    els.spliceTbody.appendChild(tr);
  }
}

// ---------------------------------------------------------------------------
// Multi-Strip Print / Save-as-PDF Generator
// ---------------------------------------------------------------------------

function buildPrintSheet() {
  const res = state.lastResult;
  if (!res || !res.solution) {
    els.printSheet.innerHTML = "<p>No feasible layout to print.</p>";
    return;
  }
  const sol = res.solution;
  const geom = sol.geometry;
  const cfg = state.cfg;
  const cutGroups = groupCutList(geom.sectionLengthsMm, cfg.ladder.sectionLengthMm)
    .map((g) => g.label)
    .join("  •  ");
  const strips = computePrintStrips(cfg, sol, 5400);
  const drawnLabels = new Set();

  els.printSheet.innerHTML = "";

  const header = document.createElement("div");
  header.className = "print-header";
  header.innerHTML = `
    <div>
      <h1 class="print-title">FRN4-900 CABLE LADDER SITE SET-OUT WORK SHEET (1:1 ASPECT)</h1>
      <div class="print-sub">
        ${cfg.postFoot.drawingRef} · Baseplate ${cfg.postFoot.baseplateLengthMm}×${cfg.postFoot.baseplateWidthMm} mm (4× Ø${cfg.postFoot.holeDiameterMm} @ ±110×±50 mm) · Rungs ${cfg.ladder.rungWidthMm} mm @ ${cfg.ladder.rungPitchMm} mm C/C · Arm ${cfg.postFoot.supportArmWidthMm} mm
      </div>
    </div>
    <div class="print-sub" style="text-align:right;">
      <strong>ALL DIMENSIONS IN mm</strong><br/>
      Generated ${new Date().toLocaleDateString()}
    </div>
  `;
  els.printSheet.appendChild(header);

  const kpiBar = document.createElement("div");
  kpiBar.className = "print-kpis";
  kpiBar.innerHTML = `
    <strong>START:</strong> ${fmtMm(geom.ladderStartMm)} mm &nbsp;|&nbsp;
    <strong>END:</strong> ${fmtMm(geom.ladderEndMm)} mm &nbsp;|&nbsp;
    <strong>LENGTH:</strong> ${fmtMm(geom.totalLengthMm)} mm &nbsp;|&nbsp;
    <strong>POSTS:</strong> ${sol.postCount} &nbsp;|&nbsp;
    <strong>SPANS:</strong> ${fmtMm(sol.minSpanMm)}–${fmtMm(sol.maxSpanMm)} mm &nbsp;|&nbsp;
    <strong>OVERHANGS:</strong> ${fmtMm(sol.startOverhangMm)} / ${fmtMm(sol.endOverhangMm)} mm &nbsp;|&nbsp;
    <strong>MIN RUNG GAP:</strong> ${fmtMm(sol.minRungClearGapMm)} mm &nbsp;|&nbsp;
    <strong>MAX SPLICE:</strong> ${(sol.maxSpliceSpanFraction * 100).toFixed(1)}%
    <br/><strong>CUT LIST:</strong> ${cutGroups}
  `;
  els.printSheet.appendChild(kpiBar);

  strips.forEach(([xLo, xHi], idx) => {
    const wrap = document.createElement("div");
    wrap.className = "print-strip-wrap";
    const svg = renderPlanStripSvg(cfg, sol, {
      xLo,
      xHi,
      obstacles: state.obstacles,
      selectedPostId: null,
      interactive: false,
      stripLabel: `STRIP ${idx + 1} OF ${strips.length} (${Math.round(xLo)} to ${Math.round(xHi)} mm)`,
      drawnSpliceLabels: drawnLabels,
    });
    wrap.appendChild(svg);
    els.printSheet.appendChild(wrap);
  });

  // Set-Out Schedule Table
  const schedBlock = document.createElement("div");
  schedBlock.className = "print-table-block";
  schedBlock.innerHTML = `
    <h3>Installation Set-Out Schedule (${sol.postCount} Posts · 0 Violations)</h3>
    <table class="print-table">
      <thead>
        <tr>
          <th>Post</th><th>From Start (mm)</th><th>Datum CL (mm)</th><th>Span (mm)</th>
          <th>Nearest C-CH</th><th>Left Bolt</th><th>Right Bolt</th><th>Window (mm)</th><th>Rung Gap</th>
        </tr>
      </thead>
      <tbody>
        ${sol.posts
          .map(
            (p) => `
          <tr>
            <td><strong>${p.postId}</strong></td>
            <td>+${fmtMm(p.distFromLadderStartMm)}</td>
            <td>${fmtMm(p.centerlineMm)}</td>
            <td>${p.spanFromPrevMm === null ? "—" : fmtMm(p.spanFromPrevMm)}</td>
            <td>C-CH #${p.nearestCChannelIndex} (${fmtSigned(p.cChannelOffsetMm)})</td>
            <td>${fmtMm(p.leftBoltMm)}</td>
            <td>${fmtMm(p.rightBoltMm)}</td>
            <td>[${fmtMm(p.windowStartMm)}, ${fmtMm(p.windowEndMm)}]</td>
            <td>${p.boltThroughRung ? `BOLT THRU (±${fmtMm(p.rungCenterOffsetMm)} mm)` : `${fmtMm(p.rungClearGapMm)} mm`}</td>
          </tr>`
          )
          .join("")}
      </tbody>
    </table>
  `;
  els.printSheet.appendChild(schedBlock);

  if (sol.splices.length > 0) {
    const spBlock = document.createElement("div");
    spBlock.className = "print-table-block";
    spBlock.innerHTML = `
      <h3>N4 Splice Joint Verification (Detail D)</h3>
      <table class="print-table">
        <thead>
          <tr><th>Splice</th><th>From Start</th><th>Datum (mm)</th><th>Local Span</th><th>Nearest Post</th><th>% of Span</th></tr>
        </thead>
        <tbody>
          ${sol.splices
            .map(
              (s) => `
            <tr>
              <td><strong>${s.spliceId}</strong></td>
              <td>+${fmtMm(s.distFromLadderStartMm)}</td>
              <td>${fmtMm(s.positionMm)}</td>
              <td>${s.leftPostId}–${s.rightPostId} (${fmtMm(s.localSpanMm)} mm)</td>
              <td>${s.nearestPostId}: ${fmtMm(s.nearestPostDistMm)} mm</td>
              <td>${(s.spanFraction * 100).toFixed(1)}% &le; 25.0%</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    `;
    els.printSheet.appendChild(spBlock);
  }
}

// ---------------------------------------------------------------------------
// Settings Lock & Event Wiring
// ---------------------------------------------------------------------------

function setSettingsUnlocked(unlocked) {
  state.settingsUnlocked = unlocked;
  els.settingsLockBadge.textContent = unlocked ? "🔓 Unlocked" : "🔒 Locked";
  els.settingsLockBadge.className = `pill ${unlocked ? "pill-unlocked" : "pill-locked"}`;
  els.btnToggleLock.textContent = unlocked ? "🔒 Lock Settings" : "🔓 Unlock to Edit";

  const inputs = [
    els.cfgRungPitch,
    els.cfgRungWidth,
    els.cfgLadderWidth,
    els.cfgArmWidth,
    els.cfgMaxSpan,
    els.cfgMinSpan,
    els.cfgMaxOverhang,
    els.cfgRungBuffer,
    els.cfgBoltThru,
    els.cfgBoltThruTol,
    els.cfgSectionLen,
    els.cfgMinCut,
    els.cfgPanelPhase,
  ];
  for (const inp of inputs) inp.disabled = !unlocked;
  for (const btn of els.rungPitchPresets.querySelectorAll("button")) {
    btn.disabled = !unlocked;
  }
}

function readSettingsAndSolve() {
  const pitch = Math.max(100, Math.min(600, Number(els.cfgRungPitch.value) || 300));
  state.cfg.ladder.rungPitchMm = pitch;
  state.cfg.ladder.firstRungOffsetMm = Math.round((pitch / 2) * 1000) / 1000;
  state.cfg.ladder.rungWidthMm = Math.max(15, Math.min(100, Number(els.cfgRungWidth.value) || 40));
  state.cfg.ladder.widthMm = Math.max(150, Math.min(1200, Number(els.cfgLadderWidth.value) || 900));
  state.cfg.postFoot.supportArmWidthMm = Math.max(20, Math.min(150, Number(els.cfgArmWidth.value) || 50));
  state.cfg.constraints.maxSpanMm = Math.max(600, Math.min(2500, Number(els.cfgMaxSpan.value) || 1300));
  state.cfg.constraints.minSpanMm = Math.max(200, Math.min(state.cfg.constraints.maxSpanMm - 100, Number(els.cfgMinSpan.value) || 400));
  state.cfg.constraints.maxEndCantileverMm = Math.max(100, Math.min(600, Number(els.cfgMaxOverhang.value) || 300));
  state.cfg.constraints.rungMinEdgeClearanceMm = Math.max(0, Math.min(50, Number(els.cfgRungBuffer.value) || 10));
  state.cfg.constraints.allowBoltThroughRung = !!els.cfgBoltThru.checked;
  state.cfg.constraints.boltThroughRungTolMm = Math.max(0, Math.min(10, Number(els.cfgBoltThruTol.value) || 0));
  state.cfg.ladder.sectionLengthMm = Math.max(1000, Math.min(6000, Number(els.cfgSectionLen.value) || 3000));
  state.cfg.ladder.minCutLengthMm = Math.max(300, Math.min(state.cfg.ladder.sectionLengthMm - 300, Number(els.cfgMinCut.value) || 600));
  state.cfg.ceiling.patternPhaseOffsetMm = Math.max(-2405, Math.min(2405, Number(els.cfgPanelPhase.value) || 0));
  state.mode = "pinned";
  runSolveAndRender();
}

function wireEvents() {
  let debounceTimer = null;
  const debouncedSolve = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runSolveAndRender, 160);
  };

  els.inputStart.addEventListener("input", () => {
    const val = Number(els.inputStart.value);
    if (!Number.isFinite(val)) return;
    state.startMm = val;
    state.mode = "pinned";
    debouncedSolve();
  });

  els.btnStartMinus.addEventListener("click", () => {
    state.startMm = Math.round((state.startMm - 50) * 10) / 10;
    state.mode = "pinned";
    runSolveAndRender();
  });

  els.btnStartPlus.addEventListener("click", () => {
    state.startMm = Math.round((state.startMm + 50) * 10) / 10;
    state.mode = "pinned";
    runSolveAndRender();
  });

  els.btnAutoStart.addEventListener("click", () => {
    state.mode = "auto";
    runSolveAndRender();
  });

  els.inputLength.addEventListener("input", () => {
    const val = Number(els.inputLength.value);
    if (!Number.isFinite(val) || val < 600) return;
    state.totalLengthMm = val;
    state.mode = "pinned";
    debouncedSolve();
  });

  els.btnCutsAllow.addEventListener("click", () => {
    if (state.allowCuts) return;
    state.allowCuts = true;
    state.mode = "pinned";
    runSolveAndRender();
  });

  els.btnCutsNone.addEventListener("click", () => {
    if (!state.allowCuts) return;
    state.allowCuts = false;
    state.mode = "pinned";
    runSolveAndRender();
  });

  els.lengthPresets.addEventListener("click", (evt) => {
    const btn = evt.target.closest(".chip");
    if (!btn) return;
    state.totalLengthMm = Number(btn.dataset.len);
    state.mode = "pinned";
    runSolveAndRender();
  });

  // Obstacles UI
  els.btnToggleObsForm.addEventListener("click", () => {
    els.obsForm.classList.toggle("hidden");
    if (!els.obsForm.classList.contains("hidden")) els.obsFrom.focus();
  });

  els.btnCancelObs.addEventListener("click", () => {
    els.obsForm.classList.add("hidden");
  });

  els.btnClearObs.addEventListener("click", () => {
    state.obstacles = [];
    runSolveAndRender();
  });

  els.obsForm.addEventListener("submit", (evt) => {
    evt.preventDefault();
    const fromRel = Number(els.obsFrom.value);
    const toRel = Number(els.obsTo.value);
    if (!Number.isFinite(fromRel) || !Number.isFinite(toRel)) return;
    const startAbs = state.startMm + Math.min(fromRel, toRel);
    const endAbs = state.startMm + Math.max(fromRel, toRel);
    state.obstacles.push({
      id: `obs_${Date.now()}`,
      type: "obstacle",
      startMm: startAbs,
      endMm: endAbs,
      label: els.obsLabel.value.trim() || "Obstacle",
    });
    els.obsForm.reset();
    els.obsForm.classList.add("hidden");
    runSolveAndRender();
  });

  // Hardware & Constraints Drawer
  els.btnToggleLock.addEventListener("click", () => {
    setSettingsUnlocked(!state.settingsUnlocked);
  });

  els.btnResetDefaults.addEventListener("click", () => {
    state.cfg = cloneConfig(DEFAULT_CONFIG);
    setSettingsUnlocked(false);
    runSolveAndRender();
  });

  const cfgInputs = [
    els.cfgRungPitch,
    els.cfgRungWidth,
    els.cfgLadderWidth,
    els.cfgArmWidth,
    els.cfgMaxSpan,
    els.cfgMinSpan,
    els.cfgMaxOverhang,
    els.cfgRungBuffer,
    els.cfgBoltThru,
    els.cfgBoltThruTol,
    els.cfgSectionLen,
    els.cfgMinCut,
    els.cfgPanelPhase,
  ];
  for (const inp of cfgInputs) {
    inp.addEventListener("change", readSettingsAndSolve);
  }

  els.rungPitchPresets.addEventListener("click", (evt) => {
    const btn = evt.target.closest(".chip");
    if (!btn || btn.disabled) return;
    els.cfgRungPitch.value = btn.dataset.pitch;
    readSettingsAndSolve();
  });

  // Zoom Controls
  els.btnZoomIn.addEventListener("click", () => {
    state.zoomPxPerMm = Math.min(0.65, state.zoomPxPerMm * 1.25);
    renderInteractivePlan(state.lastResult);
  });

  els.btnZoomOut.addEventListener("click", () => {
    state.zoomPxPerMm = Math.max(0.06, state.zoomPxPerMm / 1.25);
    renderInteractivePlan(state.lastResult);
  });

  els.btnZoomFit.addEventListener("click", () => {
    const sol = state.lastResult?.solution;
    const xLo = Math.min(state.cfg.ceiling.datumMm, state.startMm) - 220;
    const xHi = (sol ? sol.geometry.ladderEndMm : state.startMm + state.totalLengthMm) + 260;
    const vw = Math.max(300, els.planViewport.clientWidth - 4);
    state.zoomPxPerMm = Math.max(0.05, Math.min(0.45, vw / (xHi - xLo)));
    renderInteractivePlan(state.lastResult);
  });

  // Print / Save PDF
  els.btnPrint.addEventListener("click", () => {
    buildPrintSheet();
    window.print();
  });
  window.addEventListener("beforeprint", buildPrintSheet);
}

// ---------------------------------------------------------------------------
// Offline PWA Service Worker Registration
// ---------------------------------------------------------------------------

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    els.offlinePill.textContent = "Local Mode";
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register("./sw.js");
    const markReady = () => {
      els.offlinePill.textContent = "✓ Offline Ready";
      els.offlinePill.className = "pill pill-ok";
    };
    if (reg.active) {
      markReady();
    } else {
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", () => {
          if (nw.state === "activated" || nw.state === "installed") markReady();
        });
      });
    }
  } catch {
    els.offlinePill.textContent = "Online Only";
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

loadState();
setSettingsUnlocked(false);
wireEvents();
runSolveAndRender();
registerServiceWorker();
