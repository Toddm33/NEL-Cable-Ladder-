/**
 * True 1:1 aspect ratio SVG engineering drawing renderer for both:
 *  - Interactive scrollable/zoomable on-site plan (with tap-to-inspect/block posts)
 *  - Clean multi-strip print / Save-as-PDF engineering work sheet
 */

import { expandCChannels, expandDrillZones, expandPanelGaps, expandPanelJoints } from "./solver.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

/**
 * Render a single true 1:1 SVG strip covering Ceiling Datum X in [xLo, xHi] mm.
 * Note: SVG Y increases downward, so we map engineering +Y upward via ySvg(y) = yMax - y.
 */
export function renderPlanStripSvg(
  cfg,
  sol,
  {
    xLo,
    xHi,
    obstacles = [],
    selectedPostId = null,
    interactive = true,
    pixelsPerMm = 0.22,
    stripLabel = null,
    drawnSpliceLabels = null,
  } = {}
) {
  const geom = sol ? sol.geometry : null;
  const halfLad = cfg.ladder.widthMm / 2.0; // 450
  const railW = cfg.ladder.sideRailWidthMm; // 30
  const rungW = cfg.ladder.rungWidthMm; // 40
  const armW = cfg.postFoot.supportArmWidthMm; // 50
  const bpLen = cfg.postFoot.baseplateLengthMm; // 280
  const bpWid = cfg.postFoot.baseplateWidthMm; // 150
  const boltDx = cfg.postFoot.boltLongitudinalSpacingMm / 2.0; // 110
  const boltDy = cfg.postFoot.boltTransverseSpacingMm / 2.0; // 50
  const holeR = cfg.postFoot.holeDiameterMm / 2.0; // 10
  const spLen = cfg.ladder.splicePlateLengthMm; // 160

  // Vertical layout in mm (true 1:1 with X!)
  const yCeil = 720.0;
  const ceilStripH = 210.0;
  const yMinMm = -700.0;
  const yMaxMm = 1120.0;
  const widthMm = xHi - xLo;
  const heightMm = yMaxMm - yMinMm; // 1820 mm

  const sy = (yEng) => yMaxMm - yEng;
  const uid = `p${Math.round(xLo)}_${Math.round(xHi)}_${interactive ? "i" : "p"}`.replace(/-/g, "m");

  const svg = el("svg", {
    viewBox: `${xLo} 0 ${widthMm} ${heightMm}`,
    preserveAspectRatio: "xMidYMid meet",
    class: interactive ? "plan-svg interactive-svg" : "plan-svg print-svg",
  });

  if (interactive) {
    svg.style.width = `${Math.round(widthMm * pixelsPerMm)}px`;
    svg.style.height = `${Math.round(heightMm * pixelsPerMm)}px`;
  } else {
    svg.style.width = "100%";
    svg.style.height = "auto";
  }

  // Defs: hatch patterns & arrowheads
  const defs = el("defs");

  const noDrillPat = el("pattern", {
    id: `nodrill-${uid}`,
    width: 60,
    height: 60,
    patternUnits: "userSpaceOnUse",
    patternTransform: "rotate(45)",
  });
  noDrillPat.appendChild(el("rect", { width: 60, height: 60, fill: "#FEE2E2" }));
  noDrillPat.appendChild(
    el("line", { x1: 0, y1: 0, x2: 0, y2: 60, stroke: "#F87171", "stroke-width": 7, opacity: 0.45 })
  );
  defs.appendChild(noDrillPat);

  const blockedPat = el("pattern", {
    id: `blocked-${uid}`,
    width: 50,
    height: 50,
    patternUnits: "userSpaceOnUse",
    patternTransform: "rotate(-45)",
  });
  blockedPat.appendChild(el("rect", { width: 50, height: 50, fill: "#FEF3C7", opacity: 0.85 }));
  blockedPat.appendChild(
    el("line", { x1: 0, y1: 0, x2: 0, y2: 50, stroke: "#D97706", "stroke-width": 10, opacity: 0.55 })
  );
  defs.appendChild(blockedPat);

  for (const [mId, color] of [
    ["arr-dark", "#0F172A"],
    ["arr-teal", "#0F766E"],
  ]) {
    const marker = el("marker", {
      id: `${mId}-${uid}`,
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 7,
      markerHeight: 7,
      orient: "auto-start-reverse",
    });
    marker.appendChild(el("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: color }));
    defs.appendChild(marker);
  }
  svg.appendChild(defs);

  // Canvas background
  svg.appendChild(el("rect", { x: xLo, y: 0, width: widthMm, height: heightMm, fill: "#FAFBFC" }));

  // Subtle 500 mm vertical grid + axis ticks along bottom
  const gGrid = el("g", { class: "layer-grid" });
  const gridStart = Math.ceil(xLo / 500) * 500;
  for (let gx = gridStart; gx <= xHi; gx += 500) {
    gGrid.appendChild(
      el("line", {
        x1: gx,
        y1: 0,
        x2: gx,
        y2: heightMm,
        stroke: gx % 1000 === 0 ? "#CBD5E1" : "#E2E8F0",
        "stroke-width": gx % 1000 === 0 ? 3 : 1.5,
      })
    );
    gGrid.appendChild(
      el(
        "text",
        {
          x: gx,
          y: heightMm - 18,
          "text-anchor": "middle",
          "font-size": 34,
          fill: "#64748B",
          "font-family": "ui-monospace, SFMono-Regular, Menlo, monospace",
        },
        `${gx}`
      )
    );
  }
  svg.appendChild(gGrid);

  // ---- A. Ceiling No-Drill + Permitted Drill Zones + C-Channels ----
  const gCeil = el("g", { class: "layer-ceiling" });
  const ceilTopY = sy(yCeil + ceilStripH / 2.0);
  gCeil.appendChild(
    el("rect", {
      x: xLo,
      y: ceilTopY,
      width: widthMm,
      height: ceilStripH,
      fill: `url(#nodrill-${uid})`,
      stroke: "#94A3B8",
      "stroke-width": 4,
    })
  );

  for (const [za, zb] of expandDrillZones(cfg, xLo, xHi)) {
    const ca = Math.max(za, xLo);
    const cb = Math.min(zb, xHi);
    if (cb > ca) {
      gCeil.appendChild(
        el("rect", {
          x: ca,
          y: ceilTopY,
          width: cb - ca,
          height: ceilStripH,
          fill: "#BBF7D0",
          stroke: "#15803D",
          "stroke-width": 3,
        })
      );
    }
  }

  // 25 mm nominal (20-30 mm) NO-DRILL inter-panel gaps between 2,380 mm concrete panels
  for (const gap of expandPanelGaps(cfg, xLo, xHi)) {
    if (gap.afterPanel < 1) continue;
    const ca = Math.max(gap.startMm, xLo);
    const cb = Math.min(gap.endMm, xHi);
    if (cb > ca) {
      gCeil.appendChild(
        el("rect", {
          x: ca,
          y: ceilTopY - 12,
          width: cb - ca,
          height: ceilStripH + 24,
          fill: "#475569",
          stroke: "#0F172A",
          "stroke-width": 3,
        })
      );
    }
  }

  // Concrete ceiling panel starts every 2,405 mm (2,380 mm panel + 25 mm gap; 0 mm = Panel #1 Start)
  for (const pj of expandPanelJoints(cfg, xLo, xHi)) {
    const px = pj.positionMm;
    if (Math.abs(px - cfg.ceiling.datumMm) < 1e-6) continue; // Drawn prominently below as Panel #1 Start
    gCeil.appendChild(
      el("line", {
        x1: px,
        y1: ceilTopY - 36,
        x2: px,
        y2: ceilTopY + ceilStripH + 20,
        stroke: "#0F172A",
        "stroke-width": 7,
        "stroke-dasharray": "28 12 6 12",
        opacity: 0.75,
      })
    );
    gCeil.appendChild(
      el(
        "text",
        {
          x: px + 14,
          y: ceilTopY - 12,
          "text-anchor": "start",
          "font-size": 27,
          "font-weight": "800",
          fill: "#0F172A",
          stroke: "white",
          "stroke-width": 7,
          "paint-order": "stroke",
        },
        `PANEL #${pj.panelNumber} (${Math.round(px)})`
      )
    );
  }

  for (const cch of expandCChannels(cfg, xLo, xHi)) {
    const cc = cch.positionMm;
    gCeil.appendChild(
      el("line", {
        x1: cc,
        y1: ceilTopY - 22,
        x2: cc,
        y2: ceilTopY + ceilStripH + 22,
        stroke: "#DC2626",
        "stroke-width": 9,
        "stroke-dasharray": "22 14",
      })
    );
    gCeil.appendChild(
      el(
        "text",
        {
          x: cc,
          y: ceilTopY + ceilStripH + 54,
          "text-anchor": "middle",
          "font-size": 30,
          "font-weight": "700",
          fill: "#B91C1C",
        },
        `C-CH #${cch.index}`
      )
    );
    gCeil.appendChild(
      el(
        "text",
        {
          x: cc,
          y: ceilTopY + ceilStripH + 86,
          "text-anchor": "middle",
          "font-size": 26,
          fill: "#991B1B",
        },
        `${cc}`
      )
    );
  }
  svg.appendChild(gCeil);

  // ---- B. Blocked Posts / Obstacle Overlays ----
  if (obstacles && obstacles.length > 0) {
    const gObs = el("g", { class: "layer-obstacles" });
    for (const obs of obstacles) {
      let oLo, oHi, oLabel;
      if (obs.type === "post") {
        oLo = obs.centerMm - bpLen / 2.0;
        oHi = obs.centerMm + bpLen / 2.0;
        oLabel = `BLOCKED ${Math.round(obs.centerMm)}`;
      } else {
        oLo = Math.min(obs.startMm, obs.endMm);
        oHi = Math.max(obs.startMm, obs.endMm);
        oLabel = obs.label || "OBSTACLE";
      }
      const ca = Math.max(oLo, xLo);
      const cb = Math.min(oHi, xHi);
      if (cb > ca) {
        gObs.appendChild(
          el("rect", {
            x: ca,
            y: sy(yCeil + ceilStripH / 2.0 + 18),
            width: cb - ca,
            height: yCeil + ceilStripH / 2.0 + 18 + halfLad + 40,
            fill: `url(#blocked-${uid})`,
            stroke: "#D97706",
            "stroke-width": 6,
            "stroke-dasharray": "20 12",
            opacity: 0.72,
          })
        );
        gObs.appendChild(
          el(
            "text",
            {
              x: 0.5 * (ca + cb),
              y: sy(yCeil - ceilStripH / 2.0 - 45),
              "text-anchor": "middle",
              "font-size": 28,
              "font-weight": "700",
              fill: "#92400E",
            },
            oLabel
          )
        );
      }
    }
    svg.appendChild(gObs);
  }

  // Helper for dimension arrows
  const drawDim = (x1, x2, yEng, label, { color = "#0F172A", marker = "arr-dark", above = true } = {}) => {
    const yS = sy(yEng);
    const gD = el("g", { class: "dim-arrow" });
    gD.appendChild(
      el("line", {
        x1,
        y1: yS,
        x2,
        y2: yS,
        stroke: color,
        "stroke-width": 4.5,
        "marker-start": `url(#${marker}-${uid})`,
        "marker-end": `url(#${marker}-${uid})`,
      })
    );
    const mid = 0.5 * (x1 + x2);
    const ty = above ? yS - 18 : yS + 42;
    // White halo for crisp text readability
    gD.appendChild(
      el(
        "text",
        {
          x: mid,
          y: ty,
          "text-anchor": "middle",
          "font-size": 36,
          "font-weight": "700",
          fill: color,
          stroke: "white",
          "stroke-width": 10,
          "paint-order": "stroke",
        },
        label
      )
    );
    svg.appendChild(gD);
  };

  // ---- C. Concrete Panel #1 Start (0 mm Datum Reference) ----
  const datum = cfg.ceiling.datumMm;
  if (datum >= xLo && datum <= xHi) {
    svg.appendChild(
      el("line", {
        x1: datum,
        y1: 20,
        x2: datum,
        y2: heightMm - 55,
        stroke: "#0F172A",
        "stroke-width": 8,
        "stroke-dasharray": "36 16 8 16",
      })
    );
    svg.appendChild(
      el("rect", {
        x: datum + 14,
        y: 20,
        width: 390,
        height: 82,
        rx: 12,
        fill: "#0F172A",
      })
    );
    svg.appendChild(
      el(
        "text",
        { x: datum + 32, y: 54, "font-size": 30, "font-weight": "700", fill: "#FFFFFF" },
        "PANEL #1 START"
      )
    );
    svg.appendChild(
      el(
        "text",
        { x: datum + 32, y: 88, "font-size": 28, "font-weight": "600", fill: "#CBD5E1" },
        "0 mm PANEL DATUM"
      )
    );
    if (geom && geom.ladderStartMm <= xHi && geom.ladderStartMm > datum + 50) {
      drawDim(datum, geom.ladderStartMm, -545, `PANEL START → LADDER: ${Math.round(geom.ladderStartMm - datum)} mm`, {
        color: "#0F172A",
        above: false,
      });
    }
    if (sol && sol.posts.length > 0 && sol.posts[0].centerlineMm <= xHi && sol.posts[0].centerlineMm > datum + 150) {
      drawDim(datum, sol.posts[0].centerlineMm, 930, `PANEL START → P1: ${Math.round(sol.posts[0].centerlineMm - datum)} mm`, {
        color: "#0F172A",
        above: true,
      });
    }
  }

  if (!geom) {
    return svg;
  }

  // ---- D. Full 900 mm Wide FRN4-900 Ladder ----
  const gLad = el("g", { class: "layer-ladder" });
  const ladA = Math.max(geom.ladderStartMm, xLo);
  const ladB = Math.min(geom.ladderEndMm, xHi);
  if (ladB > ladA) {
    // Interior
    gLad.appendChild(
      el("rect", {
        x: ladA,
        y: sy(halfLad - railW),
        width: ladB - ladA,
        height: cfg.ladder.widthMm - 2 * railW,
        fill: "#F8FAFC",
      })
    );

    // 40 mm wide rungs
    for (const r of geom.rungPositionsMm) {
      if (r + rungW / 2 >= xLo && r - rungW / 2 <= xHi) {
        const ra = Math.max(r - rungW / 2, xLo);
        const rb = Math.min(r + rungW / 2, xHi);
        gLad.appendChild(
          el("rect", {
            x: ra,
            y: sy(halfLad - railW),
            width: rb - ra,
            height: cfg.ladder.widthMm - 2 * railW,
            fill: "#CBD5E1",
            stroke: "#64748B",
            "stroke-width": 2.5,
          })
        );
      }
    }

    // Steel side rails
    for (const yTop of [halfLad, -halfLad + railW]) {
      gLad.appendChild(
        el("rect", {
          x: ladA,
          y: sy(yTop),
          width: ladB - ladA,
          height: railW,
          fill: "#64748B",
          stroke: "#1E293B",
          "stroke-width": 4,
        })
      );
    }
  }
  svg.appendChild(gLad);

  // Start / End lines & overhang arrows
  if (geom.ladderStartMm >= xLo && geom.ladderStartMm <= xHi) {
    svg.appendChild(
      el("line", {
        x1: geom.ladderStartMm,
        y1: sy(halfLad + 55),
        x2: geom.ladderStartMm,
        y2: sy(-halfLad - 135),
        stroke: "#0F766E",
        "stroke-width": 6,
        "stroke-dasharray": "18 12",
      })
    );
    svg.appendChild(
      el(
        "text",
        {
          x: geom.ladderStartMm,
          y: sy(halfLad + 75),
          "text-anchor": "middle",
          "font-size": 30,
          "font-weight": "700",
          fill: "#0F766E",
          stroke: "white",
          "stroke-width": 8,
          "paint-order": "stroke",
        },
        `START ${Math.round(geom.ladderStartMm)}`
      )
    );
    if (sol && sol.posts.length > 0 && sol.posts[0].centerlineMm <= xHi) {
      if (sol.startOverhangMm > 0) {
        drawDim(
          geom.ladderStartMm,
          sol.posts[0].centerlineMm,
          -620,
          `START OH: ${Math.round(sol.startOverhangMm)} mm`,
          { color: "#0F766E", marker: "arr-teal", above: false }
        );
      }
    }
  }

  if (geom.ladderEndMm >= xLo && geom.ladderEndMm <= xHi) {
    svg.appendChild(
      el("line", {
        x1: geom.ladderEndMm,
        y1: sy(halfLad + 55),
        x2: geom.ladderEndMm,
        y2: sy(-halfLad - 135),
        stroke: "#0F766E",
        "stroke-width": 6,
        "stroke-dasharray": "18 12",
      })
    );
    svg.appendChild(
      el(
        "text",
        {
          x: geom.ladderEndMm,
          y: sy(halfLad + 75),
          "text-anchor": "middle",
          "font-size": 30,
          "font-weight": "700",
          fill: "#0F766E",
          stroke: "white",
          "stroke-width": 8,
          "paint-order": "stroke",
        },
        `END ${Math.round(geom.ladderEndMm)}`
      )
    );
    if (sol && sol.posts.length > 0 && sol.posts[sol.posts.length - 1].centerlineMm >= xLo) {
      if (sol.endOverhangMm > 0) {
        drawDim(
          sol.posts[sol.posts.length - 1].centerlineMm,
          geom.ladderEndMm,
          -595,
          `END OH: ${Math.round(sol.endOverhangMm)} mm`,
          { color: "#0F766E", marker: "arr-teal", above: false }
        );
      }
    }
  }

  // ---- E. Purple N4 Splice Plates ----
  if (sol) {
    const gSp = el("g", { class: "layer-splices" });
    for (const sp of sol.splices) {
      const px = sp.positionMm;
      if (px >= xLo - spLen && px <= xHi + spLen) {
        gSp.appendChild(
          el("line", {
            x1: px,
            y1: sy(halfLad + 50),
            x2: px,
            y2: sy(-halfLad - 50),
            stroke: "#7E22CE",
            "stroke-width": 5,
            "stroke-dasharray": "12 10",
          })
        );
        for (const yTop of [halfLad + 6, -halfLad + railW + 6]) {
          gSp.appendChild(
            el("rect", {
              x: px - spLen / 2,
              y: sy(yTop),
              width: spLen,
              height: railW + 12,
              fill: "#9333EA",
              stroke: "#581C87",
              "stroke-width": 4,
              rx: 4,
            })
          );
        }
        const canLabel =
          px >= xLo + 180 &&
          px <= xHi - 180 &&
          (!drawnSpliceLabels || !drawnSpliceLabels.has(sp.spliceId));
        if (canLabel) {
          if (drawnSpliceLabels) drawnSpliceLabels.add(sp.spliceId);
          gSp.appendChild(
            el("rect", {
              x: px - 185,
              y: sy(-halfLad - 74),
              width: 370,
              height: 82,
              rx: 10,
              fill: "#FAF5FF",
              stroke: "#A855F7",
              "stroke-width": 3,
            })
          );
          gSp.appendChild(
            el(
              "text",
              {
                x: px,
                y: sy(-halfLad - 106),
                "text-anchor": "middle",
                "font-size": 28,
                "font-weight": "700",
                fill: "#6B21A8",
              },
              `N4 ${sp.spliceId} (+${Math.round(sp.distFromLadderStartMm)})`
            )
          );
          gSp.appendChild(
            el(
              "text",
              {
                x: px,
                y: sy(-halfLad - 140),
                "text-anchor": "middle",
                "font-size": 25,
                "font-weight": "600",
                fill: "#7E22CE",
              },
              `${Math.round(sp.nearestPostDistMm)} mm to ${sp.nearestPostId} (${(sp.spanFraction * 100).toFixed(1)}%)`
            )
          );
        }
      }
    }
    svg.appendChild(gSp);
  }

  // ---- F. Posts: 50 mm Blue Support Arms, 280x150 Baseplates, 4x M16 Bolts ----
  if (sol) {
    const gPosts = el("g", { class: "layer-posts" });
    for (const p of sol.posts) {
      const px = p.centerlineMm;
      if (px < xLo - bpLen || px > xHi + bpLen) continue;
      const isSel = selectedPostId === p.postId;

      const gP = el("g", {
        class: `post-group${isSel ? " selected" : ""}`,
        "data-post-id": p.postId,
        style: interactive ? "cursor: pointer;" : "",
      });

      // Vertical alignment dashed line
      gP.appendChild(
        el("line", {
          x1: px,
          y1: sy(yCeil + bpWid / 2 + 25),
          x2: px,
          y2: sy(-halfLad - 38),
          stroke: isSel ? "#EA580C" : "#2563EB",
          "stroke-width": isSel ? 6 : 3.5,
          "stroke-dasharray": "16 12",
          opacity: isSel ? 0.95 : 0.6,
        })
      );

      // 50 mm support arm (blue = clear between rungs, teal = bolt-through rung center)
      const isBt = !!p.boltThroughRung;
      gP.appendChild(
        el("rect", {
          x: px - armW / 2,
          y: sy(halfLad + 34),
          width: armW,
          height: cfg.ladder.widthMm + 68,
          fill: isSel ? "#F97316" : isBt ? "#0D9488" : "#2563EB",
          stroke: isSel ? "#9A3412" : isBt ? "#115E59" : "#1E3A8A",
          "stroke-width": isSel ? 6 : 4,
          opacity: 0.9,
        })
      );

      if (isBt) {
        gP.appendChild(
          el("circle", {
            cx: px,
            cy: sy(0),
            r: 18,
            fill: "#FFFFFF",
            stroke: isSel ? "#9A3412" : "#115E59",
            "stroke-width": 5,
          })
        );
        gP.appendChild(
          el("circle", {
            cx: px,
            cy: sy(0),
            r: 6,
            fill: isSel ? "#9A3412" : "#115E59",
          })
        );
      }

      // 280 x 150 mm baseplate
      gP.appendChild(
        el("rect", {
          x: px - bpLen / 2,
          y: sy(yCeil + bpWid / 2),
          width: bpLen,
          height: bpWid,
          fill: isSel ? "#FFEDD5" : "#E2E8F0",
          stroke: isSel ? "#C2410C" : "#0F172A",
          "stroke-width": isSel ? 8 : 5,
          rx: 6,
        })
      );

      // 4x Ø20 holes / M16 bolts at (±110, ±50)
      for (const sdx of [-boltDx, boltDx]) {
        for (const sdy of [-boltDy, boltDy]) {
          gP.appendChild(
            el("circle", {
              cx: px + sdx,
              cy: sy(yCeil + sdy),
              r: holeR,
              fill: "#DC2626",
              stroke: "#7F1D1D",
              "stroke-width": 3.5,
            })
          );
        }
      }

      // Post ID badge above baseplate
      if (px >= xLo + 50 && px <= xHi - 50) {
        gP.appendChild(
          el("rect", {
            x: px - 86,
            y: sy(yCeil + bpWid / 2 + 126),
            width: 172,
            height: 92,
            rx: 12,
            fill: isSel ? "#EA580C" : "#EFF6FF",
            stroke: isSel ? "#9A3412" : "#3B82F6",
            "stroke-width": 4,
          })
        );
        gP.appendChild(
          el(
            "text",
            {
              x: px,
              y: sy(yCeil + bpWid / 2 + 86),
              "text-anchor": "middle",
              "font-size": 34,
              "font-weight": "800",
              fill: isSel ? "#FFFFFF" : "#1E3A8A",
            },
            p.postId
          )
        );
        gP.appendChild(
          el(
            "text",
            {
              x: px,
              y: sy(yCeil + bpWid / 2 + 48),
              "text-anchor": "middle",
              "font-size": 28,
              "font-weight": "700",
              fill: isSel ? "#FFEDD5" : "#1D4ED8",
            },
            `${Math.round(px)}`
          )
        );

        // Rung gap / Bolt-Thru badge below arm
        gP.appendChild(
          el(
            "text",
            {
              x: px,
              y: sy(-halfLad - 66),
              "text-anchor": "middle",
              "font-size": 26,
              "font-weight": "800",
              fill: isBt ? "#0F766E" : "#1D4ED8",
              stroke: "white",
              "stroke-width": 7,
              "paint-order": "stroke",
            },
            isBt ? "BOLT THRU" : `gap ${Math.round(p.rungClearGapMm)}`
          )
        );
      }

      // Large transparent touch target for effortless mobile tapping
      if (interactive) {
        gP.appendChild(
          el("rect", {
            x: px - bpLen / 2 - 20,
            y: sy(yCeil + bpWid / 2 + 135),
            width: bpLen + 40,
            height: yCeil + bpWid / 2 + 135 + halfLad + 85,
            fill: "transparent",
          })
        );
      }

      gPosts.appendChild(gP);
    }
    svg.appendChild(gPosts);

    // ---- G. Center-to-Center Span Dimension Arrows ----
    for (let i = 0; i < sol.posts.length - 1; i++) {
      const pA = sol.posts[i];
      const pB = sol.posts[i + 1];
      if (pA.centerlineMm >= xLo + bpLen / 2 - 15 && pB.centerlineMm <= xHi - bpLen / 2 + 15) {
        const span = Math.round(pB.centerlineMm - pA.centerlineMm);
        drawDim(pA.centerlineMm, pB.centerlineMm, 1020, `${span} mm`, {
          color: "#0F172A",
          marker: "arr-dark",
          above: true,
        });
      }
    }
  }

  // Optional strip label badge inside print strips
  if (stripLabel) {
    svg.appendChild(
      el(
        "text",
        {
          x: xLo + 30,
          y: 44,
          "font-size": 34,
          "font-weight": "800",
          fill: "#334155",
          stroke: "white",
          "stroke-width": 10,
          "paint-order": "stroke",
        },
        stripLabel
      )
    );
  }

  return svg;
}

/**
 * Compute equal-width strips for multi-strip Print / Save-as-PDF layout.
 */
export function computePrintStrips(cfg, sol, maxStripMm = 5400) {
  const geom = sol.geometry;
  const posts = sol.posts;
  const xMinGlobal = Math.min(cfg.ceiling.datumMm, geom.ladderStartMm) - 200;
  const xMaxGlobal = geom.ladderEndMm + 240;
  const totalExtent = xMaxGlobal - xMinGlobal;
  const nStrips = Math.max(1, Math.ceil(totalExtent / maxStripMm));

  if (nStrips === 1 || posts.length < 3) {
    return [[xMinGlobal, xMaxGlobal]];
  }

  const pad = 280;
  const raw = [];
  let curStart = xMinGlobal;
  for (let s = 0; s < nStrips - 1; s++) {
    const targetX = xMinGlobal + ((s + 1) * totalExtent) / nStrips;
    let bestP = posts[1];
    let bestD = Infinity;
    for (let i = 1; i < posts.length - 1; i++) {
      const d = Math.abs(posts[i].centerlineMm - targetX);
      if (d < bestD) {
        bestD = d;
        bestP = posts[i];
      }
    }
    raw.push([curStart, bestP.centerlineMm + pad]);
    curStart = bestP.centerlineMm - pad;
  }
  raw.push([curStart, xMaxGlobal]);

  const maxW = Math.ceil(Math.max(...raw.map(([a, b]) => b - a)) / 100) * 100;
  return raw.map(([lo, hi], idx) => {
    const extra = maxW - (hi - lo);
    if (idx === 0) return [lo, hi + extra];
    if (idx === raw.length - 1) return [lo - extra, hi];
    return [lo - extra / 2, hi + extra / 2];
  });
}
