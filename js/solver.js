/**
 * Exact deterministic client-side solver for EzyStrut FRN4-900 cable ladder support layouts.
 * Mirrors Python solver.py mathematically (all dimensions in millimetres).
 */

export const EPS = 1e-9;

export const DEFAULT_CONFIG = Object.freeze({
  project: {
    name: "EzyStrut FRN4-900 Cable Ladder Layout",
    drawingRef: "NEL-CNT-NIL-2901-MET-SDG-9044 Rev 1, Detail B & Detail D",
    units: "mm",
  },
  ceiling: {
    datumMm: 0.0,
    patternPhaseOffsetMm: 0.0,
    panelWidthMm: 2380.0,
    panelGapMm: 25.0,
    cycleLengthMm: 2405.0,
    permittedDrillZonesMm: [
      [290.0, 340.0],
      [490.0, 590.0],
      [790.0, 840.0],
      [1290.0, 1340.0],
      [1540.0, 1590.0],
      [1790.0, 1890.0],
      [2040.0, 2090.0],
    ],
    cChannelPositionsMm: [1070.4],
    anchorEdgeClearanceMm: 0.0,
    strictInterior: true,
  },
  postFoot: {
    drawingRef: "NEL-CNT-NIL-2901-MET-SDG-9044 Rev 1, Detail B",
    baseplateLengthMm: 280.0,
    baseplateWidthMm: 150.0,
    boltLongitudinalSpacingMm: 220.0,
    boltTransverseSpacingMm: 100.0,
    holeDiameterMm: 20.0,
    anchorSpec: "4× M16 Hilti HST4-R (min 80 mm embed, 100 mm drill)",
    supportArmWidthMm: 50.0,
  },
  ladder: {
    model: "EzyStrut FRN4-900",
    widthMm: 900.0,
    sideRailWidthMm: 30.0,
    sectionLengthMm: 3000.0,
    minCutLengthMm: 600.0,
    spliceType: "N4",
    splicePlateLengthMm: 160.0,
    rungWidthMm: 40.0,
    rungPitchMm: 300.0,
    firstRungOffsetMm: 150.0,
  },
  constraints: {
    minSpanMm: 400.0,
    maxSpanMm: 1300.0,
    maxEndCantileverMm: 300.0,
    spliceMaxSpanFraction: 0.25,
    spliceMinPostClearanceMm: 100.0,
    rungMinEdgeClearanceMm: 10.0,
    allowBoltThroughRung: true,
    boltThroughRungTolMm: 5.0,
  },
  solver: {
    candidateStepMm: 5.0,
    startSweepStepMm: 5.0,
    trimStepMm: 5.0,
    targetSpanMm: 1050.0,
    spanUniformityWeight: 1.0,
    boltCenteringWeight: 0.5,
    overhangBalanceWeight: 0.01,
  },
});

export function cloneConfig(cfg = DEFAULT_CONFIG) {
  return JSON.parse(JSON.stringify(cfg));
}

function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// Ceiling Drill Zones, C-Channels & Bridging Windows
// ---------------------------------------------------------------------------

function patternOrigin(cfg) {
  return cfg.ceiling.datumMm + (cfg.ceiling.patternPhaseOffsetMm || 0.0);
}

export function expandPanelJoints(cfg, xMin, xMax) {
  const panelOrigin = cfg.ceiling.datumMm; // 0 mm = Panel #1 Start
  const period = cfg.ceiling.cycleLengthMm;
  const kStart = Math.floor((xMin - panelOrigin) / period);
  const kEnd = Math.ceil((xMax - panelOrigin) / period);
  const joints = [];
  for (let k = kStart; k <= kEnd; k++) {
    const pos = round6(panelOrigin + k * period);
    if (pos >= xMin - EPS && pos <= xMax + EPS) {
      joints.push({ panelNumber: k + 1, positionMm: pos });
    }
  }
  return joints;
}

export function panelOffsetForX(xMm, cfg) {
  const panelOrigin = cfg.ceiling.datumMm;
  const period = cfg.ceiling.cycleLengthMm;
  const k = Math.floor((xMm - panelOrigin + EPS) / period);
  const panelStartMm = round6(panelOrigin + k * period);
  return {
    panelNumber: k + 1,
    panelStartMm,
    offsetMm: round6(xMm - panelStartMm),
  };
}

export function expandDrillZones(cfg, xMin, xMax) {
  const datum = patternOrigin(cfg);
  const period = cfg.ceiling.cycleLengthMm;
  const kStart = Math.floor((xMin - datum) / period) - 1;
  const kEnd = Math.ceil((xMax - datum) / period) + 1;
  const zones = [];

  for (let k = kStart; k <= kEnd; k++) {
    const base = datum + k * period;
    for (const [za, zb] of cfg.ceiling.permittedDrillZonesMm) {
      const a = base + za;
      const b = base + zb;
      if (b >= xMin - EPS && a <= xMax + EPS) {
        zones.push([a, b]);
      }
    }
  }
  zones.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  return zones;
}

export function expandPanelGaps(cfg, xMin, xMax) {
  const datum = patternOrigin(cfg);
  const panelW = cfg.ceiling.panelWidthMm ?? 2380.0;
  const gapW = cfg.ceiling.panelGapMm ?? 25.0;
  const period = cfg.ceiling.cycleLengthMm;
  if (gapW <= 0) return [];
  const kStart = Math.floor((xMin - datum) / period) - 1;
  const kEnd = Math.ceil((xMax - datum) / period) + 1;
  const gaps = [];
  for (let k = kStart; k <= kEnd; k++) {
    const startMm = round6(datum + k * period + panelW);
    const endMm = round6(startMm + gapW);
    if (endMm >= xMin - EPS && startMm <= xMax + EPS) {
      gaps.push({ afterPanel: k + 1, startMm, endMm });
    }
  }
  return gaps;
}

export function expandCChannels(cfg, xMin, xMax) {
  const datum = patternOrigin(cfg);
  const period = cfg.ceiling.cycleLengthMm;
  const kStart = Math.floor((xMin - datum) / period) - 1;
  const kEnd = Math.ceil((xMax - datum) / period) + 1;
  const positions = [];

  for (let k = kStart; k <= kEnd; k++) {
    const base = datum + k * period;
    for (const c of cfg.ceiling.cChannelPositionsMm) {
      const pos = base + c;
      if (pos >= xMin - EPS && pos <= xMax + EPS) {
        positions.push({ index: k + 1, positionMm: round6(pos) });
      }
    }
  }
  positions.sort((a, b) => a.positionMm - b.positionMm);
  return positions;
}

export function nearestCChannel(xMm, cfg) {
  const datum = patternOrigin(cfg);
  const period = cfg.ceiling.cycleLengthMm;
  const cPos = cfg.ceiling.cChannelPositionsMm[0] ?? 1070.4;
  const kApprox = Math.round((xMm - datum - cPos) / period);
  let best = null;
  for (let k = kApprox - 1; k <= kApprox + 1; k++) {
    const pos = datum + k * period + cPos;
    const offset = round6(xMm - pos);
    if (!best || Math.abs(offset) < Math.abs(best.offsetMm)) {
      best = { index: k + 1, positionMm: round6(pos), offsetMm: offset };
    }
  }
  return best;
}

export function isBoltInDrillZone(boltX, cfg) {
  const datum = patternOrigin(cfg);
  const period = cfg.ceiling.cycleLengthMm;
  const clearance = cfg.ceiling.anchorEdgeClearanceMm;
  const strict = cfg.ceiling.strictInterior;
  const k = Math.floor((boltX - datum) / period);

  for (let cyc = k - 1; cyc <= k + 1; cyc++) {
    const base = datum + cyc * period;
    for (const [za, zb] of cfg.ceiling.permittedDrillZonesMm) {
      const a = base + za;
      const b = base + zb;
      const margin = Math.min(boltX - a, b - boltX);
      if (strict && clearance === 0.0) {
        if (margin > EPS) return { valid: true, zone: [a, b], marginMm: margin };
      } else {
        if (margin >= clearance - EPS) return { valid: true, zone: [a, b], marginMm: margin };
      }
    }
  }
  return { valid: false, zone: null, marginMm: -1.0 };
}

export function computeBridgingWindows(cfg, xMin, xMax) {
  const h = cfg.postFoot.boltLongitudinalSpacingMm / 2.0;
  const c = cfg.ceiling.anchorEdgeClearanceMm;
  const strict = cfg.ceiling.strictInterior;

  const zones = expandDrillZones(cfg, xMin - h - 1.0, xMax + h + 1.0);
  const windows = [];

  for (const zl of zones) {
    const lLo = zl[0] + c + h;
    const lHi = zl[1] - c + h;
    if (lHi < lLo - EPS) continue;
    for (const zr of zones) {
      const rLo = zr[0] + c - h;
      const rHi = zr[1] - c - h;
      if (rHi < rLo - EPS) continue;
      const wLo = Math.max(lLo, rLo);
      const wHi = Math.min(lHi, rHi);
      const valid = strict && c === 0.0 ? wHi > wLo + EPS : wHi >= wLo - EPS;
      if (valid && wHi >= xMin - EPS && wLo <= xMax + EPS) {
        const startMm = round6(wLo);
        const endMm = round6(wHi);
        windows.push({
          startMm,
          endMm,
          centerMm: 0.5 * (startMm + endMm),
          widthMm: endMm - startMm,
          leftDrillZoneMm: zl,
          rightDrillZoneMm: zr,
        });
      }
    }
  }
  windows.sort((a, b) => a.startMm - b.startMm || a.endMm - b.endMm);
  return windows;
}

// ---------------------------------------------------------------------------
// Section Cut Balancing & Ladder Geometry
// ---------------------------------------------------------------------------

export function computeSectionLengths(
  totalLengthMm,
  sectionLengthMm,
  minCutLengthMm,
  firstSectionTrimMm = 0.0,
  finalSectionOverrideMm = null
) {
  if (totalLengthMm <= sectionLengthMm + EPS) {
    return [round6(totalLengthMm)];
  }

  const l1 = round6(sectionLengthMm - firstSectionTrimMm);
  if (l1 < minCutLengthMm - EPS || l1 > sectionLengthMm + EPS) {
    throw new Error(`Invalid first section length ${l1} mm`);
  }

  const rem = round6(totalLengthMm - l1);
  if (rem <= EPS) return [l1];

  if (rem <= sectionLengthMm + EPS) {
    if (rem >= minCutLengthMm - EPS) return [l1, rem];
    const finalLen = finalSectionOverrideMm !== null ? finalSectionOverrideMm : minCutLengthMm;
    const firstLen = round6(totalLengthMm - finalLen);
    if (firstLen < minCutLengthMm - EPS || firstLen > sectionLengthMm + EPS) {
      throw new Error("Cannot split total length into compliant pieces");
    }
    return [firstLen, round6(finalLen)];
  }

  const nFull = Math.floor((rem + EPS) / sectionLengthMm);
  const tail = round6(rem - nFull * sectionLengthMm);

  if (tail <= EPS) {
    return [l1, ...Array(nFull).fill(round6(sectionLengthMm))];
  }
  if (tail >= minCutLengthMm - EPS) {
    return [l1, ...Array(nFull).fill(round6(sectionLengthMm)), tail];
  }

  // Short tail (0 < tail < minCut): combine with last full section and split >= minCut
  const combined = round6(sectionLengthMm + tail);
  const finalLen = round6(finalSectionOverrideMm !== null ? finalSectionOverrideMm : minCutLengthMm);
  const penultimate = round6(combined - finalLen);
  if (
    finalLen < minCutLengthMm - EPS ||
    finalLen > sectionLengthMm + EPS ||
    penultimate < minCutLengthMm - EPS ||
    penultimate > sectionLengthMm + EPS
  ) {
    throw new Error(`Invalid tail split (${penultimate}, ${finalLen})`);
  }
  return [l1, ...Array(nFull - 1).fill(round6(sectionLengthMm)), penultimate, finalLen];
}

export function buildLadderGeometry(
  requestedStartMm,
  cfg,
  {
    totalLengthMm = 12000.0,
    firstSectionTrimMm = 0.0,
    trimMode = "none",
    preserveTotalLength = true,
    finalSectionOverrideMm = null,
  } = {}
) {
  const secLen = cfg.ladder.sectionLengthMm;
  const minCut = cfg.ladder.minCutLengthMm;
  const rungPitch = cfg.ladder.rungPitchMm;
  const firstOffset = cfg.ladder.firstRungOffsetMm;
  const halfRung = cfg.ladder.rungWidthMm / 2.0;

  let actualTrimMode = trimMode;
  let actualTrim = firstSectionTrimMm;
  let ladderStart = requestedStartMm;
  let sectionLengths;

  if (actualTrim <= EPS) {
    actualTrimMode = "none";
    actualTrim = 0.0;
    sectionLengths = computeSectionLengths(
      totalLengthMm,
      secLen,
      minCut,
      0.0,
      finalSectionOverrideMm
    );
  } else if (actualTrimMode === "fixed_start") {
    const targetLen = preserveTotalLength
      ? totalLengthMm
      : Math.max(minCut, totalLengthMm - actualTrim);
    sectionLengths = computeSectionLengths(
      targetLen,
      secLen,
      minCut,
      actualTrim,
      finalSectionOverrideMm
    );
  } else if (actualTrimMode === "advance_start") {
    ladderStart = requestedStartMm + actualTrim;
    const remTotal = Math.max(minCut, totalLengthMm - actualTrim);
    sectionLengths = computeSectionLengths(
      remTotal,
      secLen,
      minCut,
      actualTrim,
      finalSectionOverrideMm
    );
  } else {
    throw new Error(`Unknown trimMode: ${actualTrimMode}`);
  }

  const totalActual = sectionLengths.reduce((acc, v) => acc + v, 0);
  const ladderEnd = round6(ladderStart + totalActual);

  const splicePositionsMm = [];
  const rungPositionsMm = [];
  let curX = ladderStart;
  const nSections = sectionLengths.length;

  for (let idx = 0; idx < nSections; idx++) {
    const len = sectionLengths[idx];
    const secStart = curX;
    const secEnd = round6(curX + len);
    if (idx < nSections - 1) {
      splicePositionsMm.push(secEnd);
    }

    if (idx === 0 && len < secLen - EPS && nSections > 1) {
      const secRungs = [];
      let pos = secEnd - firstOffset;
      while (pos >= secStart + halfRung - EPS) {
        secRungs.push(round6(pos));
        pos -= rungPitch;
      }
      secRungs.reverse();
      for (const r of secRungs) rungPositionsMm.push(r);
    } else {
      let pos = secStart + firstOffset;
      const limit = len < secLen - EPS ? secEnd - halfRung + EPS : secEnd - EPS;
      while (pos <= limit) {
        rungPositionsMm.push(round6(pos));
        pos += rungPitch;
      }
    }
    curX = secEnd;
  }

  return {
    requestedStartMm: round6(requestedStartMm),
    ladderStartMm: round6(ladderStart),
    ladderEndMm: ladderEnd,
    totalLengthMm: round6(ladderEnd - ladderStart),
    firstSectionTrimMm: round6(actualTrim),
    trimMode: actualTrimMode,
    sectionLengthsMm: sectionLengths,
    splicePositionsMm,
    rungPositionsMm,
  };
}

// ---------------------------------------------------------------------------
// Candidate Sampling & Exact Shortest-Path DP Solver
// ---------------------------------------------------------------------------

export function minRungCenterToCenterMm(cfg) {
  return (
    0.5 * (cfg.ladder.rungWidthMm + cfg.postFoot.supportArmWidthMm) +
    cfg.constraints.rungMinEdgeClearanceMm
  );
}

/**
 * Evaluate post centerline x against ladder rungs.
 * Valid if EITHER:
 *  - Clear between rungs: |x - r| >= (rungWidth + armWidth)/2 + rungMinEdgeClearance
 *  - Bolt-through rung (when enabled): |x - r| <= boltThroughRungTolMm (centered on rung to bolt through)
 */
export function evaluateRungRelation(xMm, rungs, cfg) {
  const halfSum = 0.5 * (cfg.ladder.rungWidthMm + cfg.postFoot.supportArmWidthMm);
  const minRungCC = halfSum + cfg.constraints.rungMinEdgeClearanceMm;
  const allowBt = cfg.constraints.allowBoltThroughRung !== false;
  const btTol = cfg.constraints.boltThroughRungTolMm ?? 5.0;

  if (!rungs || rungs.length === 0) {
    return { valid: true, boltThrough: false, nearestRungMm: xMm, clearGapMm: Infinity, centerOffsetMm: Infinity };
  }

  let nearestR = rungs[0];
  let bestD = Infinity;
  for (const r of rungs) {
    const d = Math.abs(xMm - r);
    if (d < bestD) {
      bestD = d;
      nearestR = r;
    }
  }
  const dist = round6(bestD);

  if (dist >= minRungCC - EPS) {
    return { valid: true, boltThrough: false, nearestRungMm: nearestR, clearGapMm: round6(dist - halfSum), centerOffsetMm: dist };
  }
  if (allowBt && dist <= btTol + EPS) {
    for (const r of rungs) {
      if (r !== nearestR && Math.abs(xMm - r) < minRungCC - EPS) {
        return { valid: false, boltThrough: false, nearestRungMm: nearestR, clearGapMm: round6(dist - halfSum), centerOffsetMm: dist };
      }
    }
    return { valid: true, boltThrough: true, nearestRungMm: nearestR, clearGapMm: 0.0, centerOffsetMm: dist };
  }
  return { valid: false, boltThrough: false, nearestRungMm: nearestR, clearGapMm: round6(dist - halfSum), centerOffsetMm: dist };
}

/**
 * Convert user obstacles/post-blocks into post centerline exclusion intervals [lo, hi].
 * - type === "post": blocks centerline within [x - halfBp, x + halfBp]
 * - type === "obstacle": blocks any baseplate overlapping [startMm, endMm], i.e. [startMm - halfBp, endMm + halfBp]
 * - raw [lo, hi] array: used directly as centerline exclusion interval
 */
export function buildExclusionIntervals(obstacles, cfg) {
  const halfBp = cfg.postFoot.baseplateLengthMm / 2.0;
  const intervals = [];
  for (const obs of obstacles || []) {
    if (Array.isArray(obs)) {
      intervals.push([Math.min(obs[0], obs[1]), Math.max(obs[0], obs[1])]);
    } else if (obs.type === "post") {
      intervals.push([obs.centerMm - halfBp, obs.centerMm + halfBp]);
    } else if (obs.type === "obstacle") {
      const lo = Math.min(obs.startMm, obs.endMm);
      const hi = Math.max(obs.startMm, obs.endMm);
      intervals.push([lo - halfBp, hi + halfBp]);
    }
  }
  return intervals;
}

export function sampleCandidates(
  cfg,
  geometry,
  windows,
  { enforceRungClearance = true, enforceSpliceClearance = true, blockedZonesMm = [] } = {}
) {
  const step = cfg.solver.candidateStepMm;
  const strict = cfg.ceiling.strictInterior && cfg.ceiling.anchorEdgeClearanceMm === 0.0;
  const minSpliceCC = cfg.constraints.spliceMinPostClearanceMm;
  const wBolt = cfg.solver.boltCenteringWeight;
  const allowBt = cfg.constraints.allowBoltThroughRung !== false;
  const btTol = Math.max(cfg.constraints.boltThroughRungTolMm ?? 5.0, 1.0);

  const candidates = [];
  const seenX = new Set();

  for (const win of windows) {
    const lo = Math.max(win.startMm, geometry.ladderStartMm);
    const hi = Math.min(win.endMm, geometry.ladderEndMm);
    if (hi < lo - EPS) continue;

    const kStart = Math.ceil((lo - EPS) / step);
    const kEnd = Math.floor((hi + EPS) / step);
    const halfW = Math.max(0.5 * win.widthMm, 1.0);

    const sampleXs = [];
    for (let k = kStart; k <= kEnd; k++) sampleXs.push(round6(k * step));
    if (enforceRungClearance && allowBt) {
      for (const r of geometry.rungPositionsMm) {
        if (r >= lo - EPS && r <= hi + EPS) sampleXs.push(round6(r));
      }
    }

    for (const x of sampleXs) {
      if (x < geometry.ladderStartMm - EPS || x > geometry.ladderEndMm + EPS) continue;
      if (strict) {
        if (!(x > win.startMm + EPS && x < win.endMm - EPS)) continue;
      } else {
        if (!(x >= win.startMm - EPS && x <= win.endMm + EPS)) continue;
      }
      if (seenX.has(x)) continue;

      if (blockedZonesMm.length > 0) {
        let blocked = false;
        for (const [bLo, bHi] of blockedZonesMm) {
          if (x >= bLo - EPS && x <= bHi + EPS) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
      }

      let btPenalty = 0.0;
      if (enforceRungClearance) {
        const rel = evaluateRungRelation(x, geometry.rungPositionsMm, cfg);
        if (!rel.valid) continue;
        if (rel.boltThrough) {
          const frac = rel.centerOffsetMm / btTol;
          btPenalty = 0.35 + 0.25 * frac * frac;
        }
      }

      if (enforceSpliceClearance) {
        let clashes = false;
        for (const s of geometry.splicePositionsMm) {
          if (Math.abs(x - s) < minSpliceCC - EPS) {
            clashes = true;
            break;
          }
        }
        if (clashes) continue;
      }

      seenX.add(x);
      const normOffset = (x - win.centerMm) / halfW;
      const nodeCost = wBolt * normOffset * normOffset + btPenalty;
      candidates.push({ xMm: x, window: win, nodeCost });
    }
  }

  candidates.sort((a, b) => a.xMm - b.xMm);
  return candidates;
}

function splicesInSpanValid(uX, vX, splices, maxFrac, minClearance) {
  const span = vX - uX;
  for (const s of splices) {
    if (s > uX + EPS && s < vX - EPS) {
      const dLeft = s - uX;
      const dRight = vX - s;
      if (dLeft < minClearance - EPS || dRight < minClearance - EPS) return false;
      if (Math.min(dLeft, dRight) > maxFrac * span + EPS) return false;
    }
  }
  return true;
}

export function solveForGeometry(
  cfg,
  geometry,
  {
    mode = "pinned",
    enforceRungClearance = true,
    enforceSpliceRule = true,
    blockedZonesMm = [],
  } = {}
) {
  const windows = computeBridgingWindows(cfg, geometry.ladderStartMm, geometry.ladderEndMm);
  const candidates = sampleCandidates(cfg, geometry, windows, {
    enforceRungClearance,
    enforceSpliceClearance: enforceSpliceRule,
    blockedZonesMm,
  });
  const n = candidates.length;
  if (n === 0) return null;

  const minSpan = cfg.constraints.minSpanMm;
  const maxSpan = cfg.constraints.maxSpanMm;
  const maxCant = cfg.constraints.maxEndCantileverMm;
  const targetSpan = cfg.solver.targetSpanMm;
  const wSpan = cfg.solver.spanUniformityWeight;
  const wOh = cfg.solver.overhangBalanceWeight;
  const maxFrac = cfg.constraints.spliceMaxSpanFraction;
  const minSpliceClr = cfg.constraints.spliceMinPostClearanceMm;
  const splices = geometry.splicePositionsMm;

  const xs = candidates.map((c) => c.xMm);
  const firstSplice = splices.length > 0 ? splices[0] : Infinity;
  const lastSplice = splices.length > 0 ? splices[splices.length - 1] : -Infinity;

  const INF_COUNT = 1e9;
  const bestCount = new Int32Array(n).fill(INF_COUNT);
  const bestCost = new Float64Array(n).fill(Infinity);
  const prevIdx = new Int32Array(n).fill(-1);
  const startIdx = new Int32Array(n).fill(-1);

  for (let i = 0; i < n; i++) {
    if (xs[i] <= geometry.ladderStartMm + maxCant + EPS) {
      if (!enforceSpliceRule || xs[i] < firstSplice - EPS) {
        bestCount[i] = 1;
        bestCost[i] = candidates[i].nodeCost;
        startIdx[i] = i;
      }
    } else {
      break;
    }
  }

  for (let i = 0; i < n; i++) {
    const cI = bestCount[i];
    if (cI === INF_COUNT) continue;
    const costI = bestCost[i];
    const xI = xs[i];
    const sI = startIdx[i];

    for (let j = i + 1; j < n; j++) {
      const span = xs[j] - xI;
      if (span < minSpan - EPS) continue;
      if (span > maxSpan + EPS) break;

      if (enforceSpliceRule && splices.length > 0) {
        if (!splicesInSpanValid(xI, xs[j], splices, maxFrac, minSpliceClr)) continue;
      }

      const newCount = cI + 1;
      const dTarget = (span - targetSpan) / 100.0;
      const newCost = costI + wSpan * dTarget * dTarget + candidates[j].nodeCost;

      if (
        newCount < bestCount[j] ||
        (newCount === bestCount[j] && newCost < bestCost[j] - 1e-12)
      ) {
        bestCount[j] = newCount;
        bestCost[j] = newCost;
        prevIdx[j] = i;
        startIdx[j] = sI;
      }
    }
  }

  let bestEndIdx = -1;
  let bestEndCount = INF_COUNT;
  let bestEndCost = Infinity;

  for (let j = n - 1; j >= 0; j--) {
    if (xs[j] < geometry.ladderEndMm - maxCant - EPS) break;
    if (bestCount[j] === INF_COUNT) continue;
    if (enforceSpliceRule && xs[j] <= lastSplice + EPS) continue;

    const startOh = xs[startIdx[j]] - geometry.ladderStartMm;
    const endOh = geometry.ladderEndMm - xs[j];
    const dOh = (startOh - endOh) / 100.0;
    const totalCost = bestCost[j] + wOh * dOh * dOh;

    if (
      bestCount[j] < bestEndCount ||
      (bestCount[j] === bestEndCount && totalCost < bestEndCost - 1e-12)
    ) {
      bestEndCount = bestCount[j];
      bestEndCost = totalCost;
      bestEndIdx = j;
    }
  }

  if (bestEndIdx === -1) return null;

  const path = [];
  let cur = bestEndIdx;
  while (cur !== -1) {
    path.push(cur);
    cur = prevIdx[cur];
  }
  path.reverse();

  const chosen = path.map((idx) => candidates[idx]);
  return buildSolutionObject(cfg, geometry, chosen, windows, bestEndCost, mode);
}

function buildSolutionObject(cfg, geometry, chosen, windows, totalCost, mode) {
  const h = cfg.postFoot.boltLongitudinalSpacingMm / 2.0;
  const halfSumRungArm = 0.5 * (cfg.ladder.rungWidthMm + cfg.postFoot.supportArmWidthMm);

  const posts = [];
  const spans = [];

  for (let idx = 0; idx < chosen.length; idx++) {
    const cand = chosen[idx];
    const pid = `P${idx + 1}`;
    const x = cand.xMm;
    const leftBolt = round6(x - h);
    const rightBolt = round6(x + h);
    const zl = cand.window.leftDrillZoneMm;
    const zr = cand.window.rightDrillZoneMm;
    const boltMargin = Math.min(leftBolt - zl[0], zl[1] - leftBolt, rightBolt - zr[0], zr[1] - rightBolt);

    let spanPrev = null;
    if (idx > 0) {
      spanPrev = round6(x - chosen[idx - 1].xMm);
      spans.push(spanPrev);
    }

    const rel = evaluateRungRelation(x, geometry.rungPositionsMm, cfg);
    const nearestRung = rel.nearestRungMm;
    const rungClear = rel.clearGapMm;
    const boltThroughRung = rel.boltThrough;
    const rungCenterOffsetMm = rel.centerOffsetMm;

    let nearestSpId = null;
    let nearestSpMm = null;
    let nearestSpDist = null;
    if (geometry.splicePositionsMm.length > 0) {
      let bestSpD = Infinity;
      for (let si = 0; si < geometry.splicePositionsMm.length; si++) {
        const d = Math.abs(x - geometry.splicePositionsMm[si]);
        if (d < bestSpD) {
          bestSpD = d;
          nearestSpId = `S${si + 1}`;
          nearestSpMm = geometry.splicePositionsMm[si];
          nearestSpDist = round6(d);
        }
      }
    }

    const cch = nearestCChannel(x, cfg);
    const panelInfo = panelOffsetForX(x, cfg);

    posts.push({
      postId: pid,
      centerlineMm: x,
      distFromLadderStartMm: round6(x - geometry.ladderStartMm),
      panelNumber: panelInfo.panelNumber,
      panelStartMm: panelInfo.panelStartMm,
      offsetFromPanelStartMm: panelInfo.offsetMm,
      leftBoltMm: leftBolt,
      rightBoltMm: rightBolt,
      windowStartMm: cand.window.startMm,
      windowEndMm: cand.window.endMm,
      leftDrillZoneMm: zl,
      rightDrillZoneMm: zr,
      minBoltEdgeMarginMm: round6(boltMargin),
      spanFromPrevMm: spanPrev,
      nearestRungMm: nearestRung,
      rungClearGapMm: rungClear,
      boltThroughRung,
      rungCenterOffsetMm,
      nearestSpliceId: nearestSpId,
      nearestSpliceMm: nearestSpMm,
      nearestSpliceDistMm: nearestSpDist,
      nearestCChannelIndex: cch.index,
      nearestCChannelMm: cch.positionMm,
      cChannelOffsetMm: cch.offsetMm,
    });
  }

  const splices = [];
  for (let si = 0; si < geometry.splicePositionsMm.length; si++) {
    const spPos = geometry.splicePositionsMm[si];
    const spId = `S${si + 1}`;
    let leftP = null;
    let rightP = null;
    for (let i = 0; i < posts.length - 1; i++) {
      if (posts[i].centerlineMm < spPos && spPos < posts[i + 1].centerlineMm) {
        leftP = posts[i];
        rightP = posts[i + 1];
        break;
      }
    }
    if (!leftP || !rightP) continue;

    const localSpan = round6(rightP.centerlineMm - leftP.centerlineMm);
    const dLeft = round6(spPos - leftP.centerlineMm);
    const dRight = round6(rightP.centerlineMm - spPos);
    const nearestPostId = dLeft <= dRight ? leftP.postId : rightP.postId;
    const nearestPostDistMm = Math.min(dLeft, dRight);
    const spanFraction = localSpan > 0 ? round6(nearestPostDistMm / localSpan) : Infinity;

    splices.push({
      spliceId: spId,
      positionMm: spPos,
      distFromLadderStartMm: round6(spPos - geometry.ladderStartMm),
      leftPostId: leftP.postId,
      rightPostId: rightP.postId,
      leftPostMm: leftP.centerlineMm,
      rightPostMm: rightP.centerlineMm,
      localSpanMm: localSpan,
      distToLeftPostMm: dLeft,
      distToRightPostMm: dRight,
      nearestPostId,
      nearestPostDistMm,
      spanFraction,
    });
  }

  const startOh = round6(posts[0].centerlineMm - geometry.ladderStartMm);
  const endOh = round6(geometry.ladderEndMm - posts[posts.length - 1].centerlineMm);
  const meanSpan = spans.length > 0 ? spans.reduce((a, b) => a + b, 0) / spans.length : 0.0;
  const spanStd =
    spans.length > 0
      ? Math.sqrt(spans.reduce((a, s) => a + (s - meanSpan) ** 2, 0) / spans.length)
      : 0.0;

  const clearGaps = posts.filter((p) => !p.boltThroughRung).map((p) => p.rungClearGapMm);
  const boltThroughRungCount = posts.filter((p) => p.boltThroughRung).length;

  return {
    geometry,
    posts,
    splices,
    bridgingWindows: windows,
    postCount: posts.length,
    totalCost: round6(totalCost),
    startOverhangMm: startOh,
    endOverhangMm: endOh,
    minSpanMm: spans.length > 0 ? Math.min(...spans) : 0.0,
    maxSpanMm: spans.length > 0 ? Math.max(...spans) : 0.0,
    meanSpanMm: round2(meanSpan),
    spanStdMm: round2(spanStd),
    minBoltEdgeMarginMm: Math.min(...posts.map((p) => p.minBoltEdgeMarginMm)),
    minRungClearGapMm: clearGaps.length > 0 ? Math.min(...clearGaps) : 0.0,
    boltThroughRungCount,
    maxSpliceSpanFraction:
      splices.length > 0 ? Math.max(...splices.map((s) => s.spanFraction)) : 0.0,
    minSplicePostDistMm:
      splices.length > 0 ? Math.min(...splices.map((s) => s.nearestPostDistMm)) : Infinity,
    mode,
  };
}

// ---------------------------------------------------------------------------
// Auto-Optimize, Pinned Start + Exact-Length Trim Cut & Diagnostics
// ---------------------------------------------------------------------------

function solveWithTailBalance(
  cfg,
  pinnedStartMm,
  totalLengthMm,
  trimMm,
  trimMode,
  preserveTotalLength,
  blockedZonesMm,
  mode
) {
  let geom;
  try {
    geom = buildLadderGeometry(pinnedStartMm, cfg, {
      totalLengthMm,
      firstSectionTrimMm: trimMm,
      trimMode,
      preserveTotalLength,
    });
  } catch {
    return null;
  }

  const sol = solveForGeometry(cfg, geom, { mode, blockedZonesMm });
  if (sol) return sol;

  const secLen = cfg.ladder.sectionLengthMm;
  const minCut = cfg.ladder.minCutLengthMm;
  const lens = geom.sectionLengthsMm;
  if (
    preserveTotalLength &&
    trimMode === "fixed_start" &&
    lens.length >= 2 &&
    lens[lens.length - 1] <= minCut + EPS &&
    lens[lens.length - 2] < secLen - EPS
  ) {
    const combined = round6(lens[lens.length - 2] + lens[lens.length - 1]);
    const maxFinal = Math.min(secLen, combined - minCut);
    for (let candFinal = minCut + 50.0; candFinal <= maxFinal + EPS; candFinal += 50.0) {
      let altGeom;
      try {
        altGeom = buildLadderGeometry(pinnedStartMm, cfg, {
          totalLengthMm,
          firstSectionTrimMm: trimMm,
          trimMode,
          preserveTotalLength: true,
          finalSectionOverrideMm: round6(candFinal),
        });
      } catch {
        break;
      }
      const altSol = solveForGeometry(cfg, altGeom, { mode, blockedZonesMm });
      if (altSol) return altSol;
    }
  }
  return null;
}

export function optimizeStartDatum(
  cfg,
  { totalLengthMm = 12000.0, blockedZonesMm = [], allowCuts = true } = {}
) {
  const period = cfg.ceiling.cycleLengthMm;
  const step = cfg.solver.startSweepStepMm;
  const numSteps = Math.round(period / step);

  let bestSol = null;
  let feasibleCount = 0;

  for (let k = 0; k < numSteps; k++) {
    const startMm = round6(cfg.ceiling.datumMm + k * step);
    if (startMm >= cfg.ceiling.datumMm + period - EPS) break;
    const sol = solveWithTailBalance(
      cfg,
      startMm,
      totalLengthMm,
      0.0,
      "none",
      true,
      blockedZonesMm,
      "auto"
    );
    if (!sol) continue;
    feasibleCount++;
    if (
      !bestSol ||
      sol.postCount < bestSol.postCount ||
      (sol.postCount === bestSol.postCount && sol.totalCost < bestSol.totalCost - 1e-12)
    ) {
      bestSol = sol;
    }
  }

  // If no 0-cut start exists across the full 2,405 mm bay pitch and cuts are allowed,
  // sweep across [0, period) in 25 mm steps using strategic cuts to find the globally optimal start.
  if (!bestSol && allowCuts) {
    const secLen = cfg.ladder.sectionLengthMm;
    const cutStep = 25.0;
    const nCutSteps = Math.round(period / cutStep);
    let bestCuts = Infinity;
    for (let k = 0; k < nCutSteps; k++) {
      const startMm = round6(cfg.ceiling.datumMm + k * cutStep);
      if (startMm >= cfg.ceiling.datumMm + period - EPS) break;
      const sol = solveLongRunStrategicCuts(cfg, startMm, totalLengthMm, { blockedZonesMm });
      if (!sol) continue;
      feasibleCount++;
      const nCuts = sol.geometry.sectionLengthsMm.filter((l) => Math.abs(l - secLen) > 0.5).length;
      if (
        !bestSol ||
        sol.postCount < bestSol.postCount ||
        (sol.postCount === bestSol.postCount && nCuts < bestCuts) ||
        (sol.postCount === bestSol.postCount && nCuts === bestCuts && sol.totalCost < bestSol.totalCost - 1e-12)
      ) {
        bestSol = sol;
        bestCuts = nCuts;
      }
    }
  }

  return {
    testedStarts: numSteps,
    feasibleStarts: feasibleCount,
    optimalStartMm: bestSol ? bestSol.geometry.ladderStartMm : null,
    minPostCount: bestSol ? bestSol.postCount : null,
    solution: bestSol,
  };
}

export function diagnoseInfeasibility(
  cfg,
  pinnedStartMm,
  {
    totalLengthMm = 12000.0,
    preserveTotalLength = true,
    blockedZonesMm = [],
    allowCuts = true,
  } = {}
) {
  const geom = buildLadderGeometry(pinnedStartMm, cfg, { totalLengthMm });
  const windows = computeBridgingWindows(cfg, geom.ladderStartMm, geom.ladderEndMm);
  const maxCant = cfg.constraints.maxEndCantileverMm;

  const candsNoFilter = sampleCandidates(cfg, geom, windows, {
    enforceRungClearance: false,
    enforceSpliceClearance: false,
    blockedZonesMm,
  });
  const candsFiltered = sampleCandidates(cfg, geom, windows, {
    enforceRungClearance: true,
    enforceSpliceClearance: true,
    blockedZonesMm,
  });

  const details = [];
  let primaryConflict = "Combined geometric constraints prevent an uncut solution.";

  const startCeil = candsNoFilter.filter((c) => c.xMm <= geom.ladderStartMm + maxCant + EPS);
  const startValid = candsFiltered.filter((c) => c.xMm <= geom.ladderStartMm + maxCant + EPS);
  const endCeil = candsNoFilter.filter((c) => c.xMm >= geom.ladderEndMm - maxCant - EPS);
  const endValid = candsFiltered.filter((c) => c.xMm >= geom.ladderEndMm - maxCant - EPS);

  if (startCeil.length === 0) {
    primaryConflict = "Start Cantilever vs Ceiling Drill-Zone Conflict";
    const nextWin = windows.find((w) => w.endMm > geom.ladderStartMm + EPS);
    let msg = `No valid ceiling bridging window within ${maxCant} mm of start [${geom.ladderStartMm.toFixed(0)}, ${(geom.ladderStartMm + maxCant).toFixed(0)}] mm.`;
    if (nextWin) {
      msg += ` Nearest window starts at ${nextWin.startMm.toFixed(0)} mm (overhang ${(nextWin.startMm - geom.ladderStartMm).toFixed(0)} mm > ${maxCant} mm MAX).`;
    }
    details.push(msg);
  } else if (startValid.length === 0) {
    primaryConflict = "Start Cantilever vs Rung/Splice Clash";
    details.push(
      `Ceiling window exists within ${maxCant} mm of start, but all posts clash with rungs (< ${minRungCenterToCenterMm(cfg).toFixed(0)} mm C/C).`
    );
  }

  if (endCeil.length === 0) {
    if (primaryConflict.startsWith("Combined")) {
      primaryConflict = "End Cantilever vs Ceiling Drill-Zone Conflict";
    }
    const prevWin = [...windows].reverse().find((w) => w.startMm < geom.ladderEndMm - EPS);
    let msg = `No valid ceiling bridging window within ${maxCant} mm of ladder end [${(geom.ladderEndMm - maxCant).toFixed(0)}, ${geom.ladderEndMm.toFixed(0)}] mm.`;
    if (prevWin) {
      msg += ` Nearest preceding window ends at ${prevWin.endMm.toFixed(0)} mm (overhang ${(geom.ladderEndMm - prevWin.endMm).toFixed(0)} mm > ${maxCant} mm MAX).`;
    }
    details.push(msg);
  } else if (endValid.length === 0) {
    if (primaryConflict.startsWith("Combined")) {
      primaryConflict = "End Cantilever vs Rung/Splice Clash";
    }
    details.push(
      `Ceiling window exists within ${maxCant} mm of ladder end, but all candidate posts clash with ladder rungs.`
    );
  }

  if (startValid.length > 0 && endValid.length > 0) {
    const solNoSplice = solveForGeometry(cfg, geom, {
      mode: "diagnostic",
      enforceRungClearance: true,
      enforceSpliceRule: false,
      blockedZonesMm,
    });
    const solNoRung = solveForGeometry(cfg, geom, {
      mode: "diagnostic",
      enforceRungClearance: false,
      enforceSpliceRule: true,
      blockedZonesMm,
    });
    const solCeilOnly = solveForGeometry(cfg, geom, {
      mode: "diagnostic",
      enforceRungClearance: false,
      enforceSpliceRule: false,
      blockedZonesMm,
    });

    if (solNoSplice) {
      primaryConflict = "Splice Joint Rule (Detail D) Conflict";
      details.push(
        "Uncut splice position(s) land too far from support posts (> 25% of local span or < 100 mm post clearance)."
      );
    } else if (solNoRung) {
      primaryConflict = "Rung Clash vs Max Span Connectivity Conflict";
      details.push(
        `Rung clashes (${cfg.ladder.rungWidthMm} mm rung / ${cfg.postFoot.supportArmWidthMm} mm arm) break span continuity (<= ${cfg.constraints.maxSpanMm} mm MAX).`
      );
    } else if (solCeilOnly) {
      primaryConflict = "Combined Rung Clash + Detail D Splice Conflict";
      details.push(
        "Ceiling drill windows allow a valid span chain, but rung clearance and Detail D splice 1/4-span rules jointly conflict."
      );
    } else {
      primaryConflict =
        blockedZonesMm.length > 0
          ? "Blocked Obstacle / Max Span Connectivity Conflict"
          : "Maximum Span Connectivity Conflict";
      details.push(
        `No chain of spans in [${cfg.constraints.minSpanMm}, ${cfg.constraints.maxSpanMm}] mm connects start to end` +
          (blockedZonesMm.length > 0 ? " around the blocked post/obstacle zones." : ".")
      );
    }
  }

  // Sweep minimum Section 1 trim cut (preserving exact total length) for short/medium runs (<= 24 m)
  // Longer runs (> 24 m) wrap through ceiling dead zones and are solved directly by Tier 2 strategic cuts.
  const trimStep = cfg.solver.trimStepMm;
  const maxTrim = Math.max(0.0, cfg.ladder.sectionLengthMm - cfg.ladder.minCutLengthMm);
  const numTrimSteps = Math.floor((maxTrim + EPS) / trimStep);

  let minTrimFixedMm = null;
  let fixedTrimSolution = null;

  if (allowCuts && totalLengthMm > cfg.ladder.sectionLengthMm + EPS && totalLengthMm <= 24000.0 + EPS) {
    for (let k = 1; k <= numTrimSteps; k++) {
      const trimMm = round6(k * trimStep);
      const tSol = solveWithTailBalance(
        cfg,
        pinnedStartMm,
        totalLengthMm,
        trimMm,
        "fixed_start",
        preserveTotalLength,
        blockedZonesMm,
        "pinned_trimmed_fixed_start"
      );
      if (tSol) {
        minTrimFixedMm = trimMm;
        fixedTrimSolution = tSol;
        break;
      }
    }
  }

  // Nearest feasible uncut start datum (only run when <= 24 m and no fixed-start trim found)
  const period = cfg.ceiling.cycleLengthMm;
  const sweepStep = cfg.solver.startSweepStepMm;
  let nearestUncut = null;
  let nearestDelta = Infinity;
  const baseCycle = Math.floor((pinnedStartMm - cfg.ceiling.datumMm) / period);
  const nSweep = Math.round(period / sweepStep);

  if (!fixedTrimSolution && totalLengthMm <= 24000.0 + EPS) {
    for (let i = 0; i < nSweep; i++) {
      const modS = round6(cfg.ceiling.datumMm + i * sweepStep);
      const tSol = solveWithTailBalance(
        cfg,
        modS,
        totalLengthMm,
        0.0,
        "none",
        true,
        [],
        "diagnostic"
      );
      if (tSol) {
        for (const cyc of [baseCycle - 1, baseCycle, baseCycle + 1]) {
          const candStart = round6(modS + cyc * period);
          const delta = Math.abs(candStart - pinnedStartMm);
          if (delta < nearestDelta) {
            // If obstacles are active, verify the candidate start actually clears them too
            if (blockedZonesMm.length > 0) {
              const chk = solveWithTailBalance(
                cfg,
                candStart,
                totalLengthMm,
                0.0,
                "none",
                true,
                blockedZonesMm,
                "diagnostic"
              );
              if (!chk) continue;
            }
            nearestDelta = delta;
            nearestUncut = candStart;
          }
        }
      }
    }
  }

  return {
    pinnedStartMm,
    primaryConflict,
    details,
    minTrimFixedStartMm: minTrimFixedMm,
    fixedStartTrimmedSolution: fixedTrimSolution,
    nearestFeasibleUncutStartMm: nearestUncut,
  };
}

export function buildGeometryFromSections(
  requestedStartMm,
  sectionLengthsMm,
  cfg,
  { trimMode = "strategic_cuts" } = {}
) {
  const secLen = cfg.ladder.sectionLengthMm;
  const rungPitch = cfg.ladder.rungPitchMm;
  const firstOffset = cfg.ladder.firstRungOffsetMm;
  const halfRung = cfg.ladder.rungWidthMm / 2.0;

  const splicePositionsMm = [];
  const rungPositionsMm = [];
  let curX = requestedStartMm;
  const nSections = sectionLengthsMm.length;

  for (let idx = 0; idx < nSections; idx++) {
    const len = sectionLengthsMm[idx];
    const secStart = curX;
    const secEnd = round6(curX + len);
    if (idx < nSections - 1) {
      splicePositionsMm.push(secEnd);
    }

    if (idx === 0 && len < secLen - EPS && nSections > 1) {
      const secRungs = [];
      let pos = secEnd - firstOffset;
      while (pos >= secStart + halfRung - EPS) {
        secRungs.push(round6(pos));
        pos -= rungPitch;
      }
      secRungs.reverse();
      for (const r of secRungs) rungPositionsMm.push(r);
    } else {
      let pos = secStart + firstOffset;
      const limit = len < secLen - EPS ? secEnd - halfRung + EPS : secEnd - EPS;
      while (pos <= limit) {
        rungPositionsMm.push(round6(pos));
        pos += rungPitch;
      }
    }
    curX = secEnd;
  }

  const firstTrim =
    sectionLengthsMm.length > 0 && sectionLengthsMm[0] < secLen - EPS
      ? round6(secLen - sectionLengthsMm[0])
      : 0.0;

  return {
    requestedStartMm: round6(requestedStartMm),
    ladderStartMm: round6(requestedStartMm),
    ladderEndMm: curX,
    totalLengthMm: round6(curX - requestedStartMm),
    firstSectionTrimMm: firstTrim,
    trimMode,
    sectionLengthsMm: [...sectionLengthsMm],
    splicePositionsMm,
    rungPositionsMm,
  };
}

/**
 * Tier 2 Solver for long runs (20m - 120m+) or heavy obstacles:
 * Incrementally lays full 3,000 mm sections whenever possible and inserts minimal strategic
 * trim cuts when splice/rung phase hits a ceiling dead zone, then runs exact global DP.
 */
export function solveLongRunStrategicCuts(
  cfg,
  startMm,
  totalLengthMm,
  { blockedZonesMm = [] } = {}
) {
  const secLen = cfg.ladder.sectionLengthMm;
  const minCut = cfg.ladder.minCutLengthMm;
  const minSpan = cfg.constraints.minSpanMm;
  const maxSpan = cfg.constraints.maxSpanMm;
  const maxCant = cfg.constraints.maxEndCantileverMm;
  const maxFrac = cfg.constraints.spliceMaxSpanFraction;
  const minSpClr = cfg.constraints.spliceMinPostClearanceMm;
  const minRungCC = minRungCenterToCenterMm(cfg);
  const rungPitch = cfg.ladder.rungPitchMm;
  const firstOff = cfg.ladder.firstRungOffsetMm;
  const halfRung = cfg.ladder.rungWidthMm / 2.0;
  const endMm = round6(startMm + totalLengthMm);

  const allWindows = computeBridgingWindows(cfg, startMm, endMm);
  // Pre-sample ceiling + obstacle candidates (without rung/splice filtering) once for O(1) slice lookups
  const baseCands = sampleCandidates(cfg, {
    ladderStartMm: startMm,
    ladderEndMm: endMm,
    rungPositionsMm: [],
    splicePositionsMm: [],
  }, allWindows, {
    enforceRungClearance: false,
    enforceSpliceClearance: false,
    blockedZonesMm,
  });
  if (baseCands.length === 0) return null;

  function sectionRungs(secStart, secEnd, len, isFirstAndNotLast) {
    const rungs = [];
    if (isFirstAndNotLast && len < secLen - EPS) {
      let pos = secEnd - firstOff;
      while (pos >= secStart + halfRung - EPS) {
        rungs.push(round6(pos));
        pos -= rungPitch;
      }
      rungs.reverse();
    } else {
      let pos = secStart + firstOff;
      const lim = len < secLen - EPS ? secEnd - halfRung + EPS : secEnd - EPS;
      while (pos <= lim) {
        rungs.push(round6(pos));
        pos += rungPitch;
      }
    }
    return rungs;
  }

  /**
   * Advance frontier of reachable post X's across one new section [secStart, secEnd].
   * Returns new frontier of reachable posts inside [secEnd - maxSpan, secEnd + maxSpan]
   * that sit cleanly past the new splice (or within end cantilever if isFinal).
   */
  function advanceSection(frontierXs, secStart, len, isFirst, isFinal) {
    const secEnd = round6(secStart + len);
    const curRungs = sectionRungs(secStart, secEnd, len, isFirst && !isFinal);
    // Also add provisional first rungs of the next section so handoff posts past splice clear them!
    const nextRungs = [];
    if (!isFinal) {
      let pos = secEnd + firstOff;
      while (pos <= secEnd + maxSpan) {
        nextRungs.push(round6(pos));
        pos += rungPitch;
      }
    }
    const localRungs = curRungs.concat(nextRungs);
    const localSplices = isFinal ? [] : [secEnd];

    const loX = isFirst ? startMm : Math.min(...frontierXs);
    const hiX = isFinal ? endMm : Math.min(endMm, secEnd + maxSpan);

    // Filter baseCands inside [loX, hiX] that clear new section rungs & splice
    const localXs = [];
    const frontierSet = new Set(frontierXs);
    for (const c of baseCands) {
      const x = c.xMm;
      if (x < loX - EPS) continue;
      if (x > hiX + EPS) break;
      if (!isFirst && x < secStart - EPS && !frontierSet.has(x)) continue;

      // Check splice clearance at secEnd (and secStart if not first)
      if (!isFinal && Math.abs(x - secEnd) < minSpClr - EPS) continue;
      if (!isFirst && Math.abs(x - secStart) < minSpClr - EPS) continue;

      // Check rung clearance (or bolt-through-rung alignment) for posts in [secStart - minRungCC, hiX]
      if (x >= secStart - minRungCC - EPS) {
        const rel = evaluateRungRelation(x, localRungs, cfg);
        if (!rel.valid) continue;
      }
      localXs.push(x);
    }

    const m = localXs.length;
    if (m === 0) return null;

    const reach = new Uint8Array(m);
    if (isFirst) {
      for (let i = 0; i < m; i++) {
        if (localXs[i] <= startMm + maxCant + EPS && (isFinal || localXs[i] < secEnd - EPS)) {
          reach[i] = 1;
        }
      }
    } else {
      for (let i = 0; i < m; i++) {
        if (frontierSet.has(localXs[i])) reach[i] = 1;
      }
    }

    for (let i = 0; i < m; i++) {
      if (!reach[i]) continue;
      const xI = localXs[i];
      for (let j = i + 1; j < m; j++) {
        const span = localXs[j] - xI;
        if (span < minSpan - EPS) continue;
        if (span > maxSpan + EPS) break;
        if (
          localSplices.length > 0 &&
          !splicesInSpanValid(xI, localXs[j], localSplices, maxFrac, minSpClr)
        ) {
          continue;
        }
        reach[j] = 1;
      }
    }

    if (isFinal) {
      for (let j = m - 1; j >= 0; j--) {
        if (localXs[j] < endMm - maxCant - EPS) break;
        if (reach[j]) return [localXs[j]];
      }
      return null;
    }

    // Collect reachable handoff posts strictly past splice secEnd (within maxSpan past secEnd)
    const nextFrontier = [];
    for (let j = 0; j < m; j++) {
      if (reach[j] && localXs[j] > secEnd + minSpClr - EPS) {
        nextFrontier.push(localXs[j]);
      }
    }
    return nextFrontier.length > 0 ? nextFrontier : null;
  }

  const secLens = [];
  let curX = startMm;
  let frontier = [];

  while (round6(endMm - curX) > EPS) {
    const rem = round6(endMm - curX);
    const isFirst = secLens.length === 0;

    if (rem <= secLen + EPS) {
      if (rem >= minCut - EPS && advanceSection(frontier, curX, rem, isFirst, true)) {
        secLens.push(rem);
        curX = endMm;
        break;
      }
      return null;
    }

    // If remaining length fits in 2 sections, try finishing cleanly
    if (rem <= 2 * secLen + EPS) {
      const tail = round6(rem - secLen);
      let finished = false;
      if (tail >= minCut - EPS) {
        const f1 = advanceSection(frontier, curX, secLen, isFirst, false);
        if (f1 && advanceSection(f1, round6(curX + secLen), tail, false, true)) {
          secLens.push(secLen, tail);
          curX = endMm;
          finished = true;
        }
      }
      if (!finished) {
        const hiA = Math.min(secLen, rem - minCut);
        const loA = Math.max(minCut, rem - secLen);
        for (let a = Math.floor(hiA / 10) * 10; a >= loA - EPS; a -= 10) {
          const la = round6(a);
          const lb = round6(rem - la);
          if (la < minCut - EPS || lb < minCut - EPS || lb > secLen + EPS) continue;
          const f1 = advanceSection(frontier, curX, la, isFirst, false);
          if (f1 && advanceSection(f1, round6(curX + la), lb, false, true)) {
            secLens.push(la, lb);
            curX = endMm;
            finished = true;
            break;
          }
        }
      }
      if (finished) break;
    }

    // Prefer an uncut 3,000 mm section whenever remaining >= minCut
    if (rem - secLen >= minCut - EPS) {
      const fFull = advanceSection(frontier, curX, secLen, isFirst, false);
      if (fFull) {
        secLens.push(secLen);
        curX = round6(curX + secLen);
        frontier = fFull;
        continue;
      }
    }

    // Otherwise find longest compliant cut length <= secLen - 10 (minimal waste)
    const hiC = Math.min(secLen - 10, rem - minCut);
    let placed = false;
    for (let c = Math.floor(hiC / 10) * 10; c >= minCut - EPS; c -= 10) {
      const lc = round6(c);
      const fCut = advanceSection(frontier, curX, lc, isFirst, false);
      if (fCut) {
        secLens.push(lc);
        curX = round6(curX + lc);
        frontier = fCut;
        placed = true;
        break;
      }
    }
    if (!placed) return null;
  }

  const finalGeom = buildGeometryFromSections(startMm, secLens, cfg, {
    trimMode: "strategic_cuts",
  });
  return solveForGeometry(cfg, finalGeom, {
    mode: "strategic_cuts",
    blockedZonesMm,
  });
}

/**
 * Unified site solver entrypoint used by the PWA:
 *  - allowCuts = false: STRICT uncut standard lengths only (N x sectionLengthMm). No trims or strategic cuts.
 *  - Mode "auto": sweeps start datum across [0, cycleLength) for uncut optimal run
 *  - Mode "pinned": tries Tier 0 (uncut), then (if allowCuts) Tier 1 (min Section 1 trim preserving exact total length),
 *    then (if allowCuts) Tier 2 (minimal strategic multi-cut for long runs / heavy obstacles), or returns exact conflict report.
 */
export function solveSiteRun(
  cfg,
  { startMm = 1640.0, totalLengthMm = 12000.0, mode = "pinned", obstacles = [], allowCuts = true } = {}
) {
  const blockedZonesMm = buildExclusionIntervals(obstacles, cfg);
  const secLen = cfg.ladder.sectionLengthMm;

  // When No Cuts is selected, enforce an exact integer multiple of standard section length (no cut tail piece)
  let effectiveLengthMm = totalLengthMm;
  let snappedForNoCuts = false;
  if (!allowCuts) {
    const nSec = Math.max(1, Math.round(totalLengthMm / secLen));
    const snapped = round6(nSec * secLen);
    if (Math.abs(snapped - totalLengthMm) > EPS) {
      effectiveLengthMm = snapped;
      snappedForNoCuts = true;
    }
  }

  if (mode === "auto") {
    const sweep = optimizeStartDatum(cfg, {
      totalLengthMm: effectiveLengthMm,
      blockedZonesMm,
      allowCuts,
    });
    if (sweep.solution) {
      const hasCuts = sweep.solution.geometry.sectionLengthsMm.some((l) => Math.abs(l - secLen) > 0.5);
      return {
        status: hasCuts ? "strategic_cuts" : "optimal_auto",
        solution: sweep.solution,
        report: null,
        sweep,
        allowCuts,
        effectiveLengthMm,
        snappedForNoCuts,
        violations: verifySolution(cfg, sweep.solution, { blockedZonesMm }),
      };
    }
    if (!allowCuts) {
      const nSec = Math.round(effectiveLengthMm / secLen);
      return {
        status: "infeasible",
        solution: null,
        report: {
          pinnedStartMm: startMm,
          primaryConflict: "No Uncut Layout Possible Across Entire Ceiling Cycle",
          details: [
            `With "No Cuts" enabled (${nSec} × ${secLen} mm = ${effectiveLengthMm} mm), no start position in [0, ${cfg.ceiling.cycleLengthMm}) mm satisfies all drill-zone, rung, span, and Detail D splice constraints simultaneously.`,
            "Either shorten the run to a feasible uncut length (e.g. 12 m) or switch to 'Allow Cuts' to calculate minimal strategic cuts.",
          ],
          minTrimFixedStartMm: null,
          fixedStartTrimmedSolution: null,
          nearestFeasibleUncutStartMm: null,
        },
        sweep,
        allowCuts,
        effectiveLengthMm,
        snappedForNoCuts,
        violations: [],
      };
    }
    // Fall back to strategic cuts starting from startMm if long run has no 0-cut start
    const stratSol = solveLongRunStrategicCuts(cfg, startMm, effectiveLengthMm, { blockedZonesMm });
    if (stratSol) {
      return {
        status: "strategic_cuts",
        solution: stratSol,
        report: null,
        sweep,
        allowCuts,
        effectiveLengthMm,
        snappedForNoCuts,
        violations: verifySolution(cfg, stratSol, { blockedZonesMm }),
      };
    }
    const report = diagnoseInfeasibility(cfg, startMm, {
      totalLengthMm: effectiveLengthMm,
      preserveTotalLength: true,
      blockedZonesMm,
      allowCuts,
    });
    return {
      status: "infeasible",
      solution: null,
      report,
      sweep,
      allowCuts,
      effectiveLengthMm,
      snappedForNoCuts,
      violations: [],
    };
  }

  // Pinned start mode: Tier 0 (uncut)
  const uncutGeom = buildLadderGeometry(startMm, cfg, { totalLengthMm: effectiveLengthMm });
  const uncutSol = solveForGeometry(cfg, uncutGeom, { mode: "pinned", blockedZonesMm });
  if (uncutSol) {
    return {
      status: "uncut_feasible",
      solution: uncutSol,
      report: null,
      sweep: null,
      allowCuts,
      effectiveLengthMm,
      snappedForNoCuts,
      violations: verifySolution(cfg, uncutSol, { blockedZonesMm }),
    };
  }

  const report = diagnoseInfeasibility(cfg, startMm, {
    totalLengthMm: effectiveLengthMm,
    preserveTotalLength: true,
    blockedZonesMm,
    allowCuts,
  });

  if (!allowCuts) {
    return {
      status: "infeasible",
      solution: null,
      report,
      sweep: null,
      allowCuts,
      effectiveLengthMm,
      snappedForNoCuts,
      violations: [],
    };
  }

  // Tier 1 (min Section 1 trim preserving exact total length)
  if (report && report.fixedStartTrimmedSolution) {
    return {
      status: "trimmed_section1",
      solution: report.fixedStartTrimmedSolution,
      report,
      sweep: null,
      allowCuts,
      effectiveLengthMm,
      snappedForNoCuts,
      violations: verifySolution(cfg, report.fixedStartTrimmedSolution, { blockedZonesMm }),
    };
  }

  // Tier 2 (minimal strategic multi-cut for long runs / heavy obstacles)
  const stratSol = solveLongRunStrategicCuts(cfg, startMm, effectiveLengthMm, { blockedZonesMm });
  if (stratSol) {
    return {
      status: "strategic_cuts",
      solution: stratSol,
      report,
      sweep: null,
      allowCuts,
      effectiveLengthMm,
      snappedForNoCuts,
      violations: verifySolution(cfg, stratSol, { blockedZonesMm }),
    };
  }

  return {
    status: "infeasible",
    solution: null,
    report,
    sweep: null,
    allowCuts,
    effectiveLengthMm,
    snappedForNoCuts,
    violations: [],
  };
}

export function solvePinnedStart(
  cfg,
  pinnedStartMm,
  { totalLengthMm = 12000.0, preserveTotalLength = true, blockedZonesMm = [] } = {}
) {
  const sol = solveWithTailBalance(
    cfg,
    pinnedStartMm,
    totalLengthMm,
    0.0,
    "none",
    preserveTotalLength,
    blockedZonesMm,
    "pinned"
  );
  if (sol) return { solution: sol, report: null };
  const report = diagnoseInfeasibility(cfg, pinnedStartMm, {
    totalLengthMm,
    preserveTotalLength,
    blockedZonesMm,
  });
  return { solution: null, report };
}

// ---------------------------------------------------------------------------
// Independent Verification
// ---------------------------------------------------------------------------

export function verifySolution(cfg, sol, { blockedZonesMm = [] } = {}) {
  const violations = [];
  const geom = sol.geometry;
  const posts = sol.posts;
  const h = cfg.postFoot.boltLongitudinalSpacingMm / 2.0;
  const minRungCC = minRungCenterToCenterMm(cfg);

  if (!posts || posts.length === 0) return ["Solution has zero posts."];

  for (const p of posts) {
    for (const [bLo, bHi] of blockedZonesMm) {
      if (p.centerlineMm >= bLo - EPS && p.centerlineMm <= bHi + EPS) {
        violations.push(`${p.postId} falls inside blocked zone [${bLo}, ${bHi}] mm.`);
      }
    }
  }

  const startOh = posts[0].centerlineMm - geom.ladderStartMm;
  const endOh = geom.ladderEndMm - posts[posts.length - 1].centerlineMm;
  if (startOh < -EPS || startOh > cfg.constraints.maxEndCantileverMm + EPS) {
    violations.push(`Start cantilever ${startOh.toFixed(1)} mm exceeds ${cfg.constraints.maxEndCantileverMm} mm MAX.`);
  }
  if (endOh < -EPS || endOh > cfg.constraints.maxEndCantileverMm + EPS) {
    violations.push(`End cantilever ${endOh.toFixed(1)} mm exceeds ${cfg.constraints.maxEndCantileverMm} mm MAX.`);
  }

  for (const p of posts) {
    const okL = isBoltInDrillZone(p.centerlineMm - h, cfg);
    const okR = isBoltInDrillZone(p.centerlineMm + h, cfg);
    if (!okL.valid) violations.push(`${p.postId} left bolt outside permitted drill zones.`);
    if (!okR.valid) violations.push(`${p.postId} right bolt outside permitted drill zones.`);
  }

  for (let i = 1; i < posts.length; i++) {
    const span = posts[i].centerlineMm - posts[i - 1].centerlineMm;
    if (span < cfg.constraints.minSpanMm - EPS) {
      violations.push(`Span ${posts[i - 1].postId}-${posts[i].postId} = ${span.toFixed(1)} mm < MIN.`);
    }
    if (span > cfg.constraints.maxSpanMm + EPS) {
      violations.push(`Span ${posts[i - 1].postId}-${posts[i].postId} = ${span.toFixed(1)} mm > MAX.`);
    }
  }

  for (let si = 0; si < geom.splicePositionsMm.length; si++) {
    const sp = geom.splicePositionsMm[si];
    for (const p of posts) {
      if (Math.abs(p.centerlineMm - sp) < cfg.constraints.spliceMinPostClearanceMm - EPS) {
        violations.push(`Splice S${si + 1} within ${cfg.constraints.spliceMinPostClearanceMm} mm of ${p.postId}.`);
      }
    }
    let enclosing = null;
    for (let i = 0; i < posts.length - 1; i++) {
      if (posts[i].centerlineMm < sp && sp < posts[i + 1].centerlineMm) {
        enclosing = [posts[i], posts[i + 1]];
        break;
      }
    }
    if (!enclosing) {
      violations.push(`Splice S${si + 1} not enclosed between two posts.`);
    } else {
      const span = enclosing[1].centerlineMm - enclosing[0].centerlineMm;
      const nearest = Math.min(sp - enclosing[0].centerlineMm, enclosing[1].centerlineMm - sp);
      if (nearest > cfg.constraints.spliceMaxSpanFraction * span + EPS) {
        violations.push(`Splice S${si + 1} exceeds 1/4-span rule.`);
      }
    }
  }

  for (const p of posts) {
    const rel = evaluateRungRelation(p.centerlineMm, geom.rungPositionsMm, cfg);
    if (!rel.valid) {
      violations.push(
        `${p.postId} clashes with rung at ${rel.nearestRungMm} mm (offset ${rel.centerOffsetMm} mm).`
      );
    }
  }

  return violations;
}
