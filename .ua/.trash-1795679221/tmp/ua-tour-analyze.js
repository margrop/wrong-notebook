#!/usr/bin/env node
"use strict";

/**
 * Tour topology analyzer.
 * Usage: node ua-tour-analyze.js <input.json> <output.json>
 * Input: { nodes: [{id,name,filePath,summary,type}], edges: [{source,target,type}], layers: [{id,name,description}] }
 */

const fs = require("fs");

function main() {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3];
  if (!inputPath || !outputPath) {
    console.error("Usage: node ua-tour-analyze.js <input.json> <output.json>");
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  const nodes = data.nodes || [];
  const edges = data.edges || [];
  const layers = data.layers || [];

  const nodeById = new Map();
  for (const n of nodes) nodeById.set(n.id, n);

  // ---- Degree counts ----
  const fanIn = new Map();
  const fanOut = new Map();
  for (const n of nodes) {
    fanIn.set(n.id, 0);
    fanOut.set(n.id, 0);
  }
  for (const e of edges) {
    if (!nodeById.has(e.source) || !nodeById.has(e.target)) continue;
    fanOut.set(e.source, (fanOut.get(e.source) || 0) + 1);
    fanIn.set(e.target, (fanIn.get(e.target) || 0) + 1);
  }

  const nameOf = (id) => (nodeById.get(id) ? nodeById.get(id).name : id);
  const summaryOf = (id) => (nodeById.get(id) ? nodeById.get(id).summary || "" : "");

  // A. Fan-in ranking (top 20)
  const fanInRanking = [...fanIn.entries()]
    .map(([id, v]) => ({ id, fanIn: v, name: nameOf(id) }))
    .sort((a, b) => b.fanIn - a.fanIn || a.id.localeCompare(b.id))
    .slice(0, 20);

  // B. Fan-out ranking (top 20)
  const fanOutRanking = [...fanOut.entries()]
    .map(([id, v]) => ({ id, fanOut: v, name: nameOf(id) }))
    .sort((a, b) => b.fanOut - a.fanOut || a.id.localeCompare(b.id))
    .slice(0, 20);

  // C. Entry point candidates
  const ENTRY_FILENAMES = new Set([
    "index.ts", "index.js", "index.tsx", "index.jsx", "main.ts", "main.js",
    "app.ts", "app.js", "server.ts", "server.js", "mod.rs", "main.go",
    "main.py", "main.rs", "manage.py", "app.py", "wsgi.py", "asgi.py",
    "run.py", "__main__.py", "Application.java", "Main.java", "Program.cs",
    "config.ru", "index.php", "App.swift", "Application.kt", "main.cpp", "main.c",
  ]);

  const fanOutValues = [...fanOut.values()].sort((a, b) => b - a);
  const fanInValues = [...fanIn.values()].sort((a, b) => a - b);
  const top10FanOutThreshold = fanOutValues[Math.max(0, Math.floor(fanOutValues.length * 0.1) - 1)] || 0;
  const bottom25FanInThreshold = fanInValues[Math.max(0, Math.floor(fanInValues.length * 0.25) - 1)] || 0;

  const entryScores = [];
  for (const n of nodes) {
    let score = 0;
    const fp = n.filePath || "";
    const depth = fp.split("/").length; // root file = 1, src/index.ts = 2
    if (n.type === "document") {
      const isMd = /\.md$/i.test(n.name || "");
      if (n.name === "README.md" && depth === 1) score += 5;
      else if (isMd && depth === 1) score += 2;
    } else if (n.type === "file") {
      if (ENTRY_FILENAMES.has(n.name)) score += 3;
      if (depth <= 2) score += 1;
      if ((fanOut.get(n.id) || 0) >= top10FanOutThreshold && top10FanOutThreshold > 0) score += 1;
      if ((fanIn.get(n.id) || 0) <= bottom25FanInThreshold) score += 1;
    }
    if (score > 0) {
      entryScores.push({ id: n.id, score, name: n.name, summary: n.summary || "" });
    }
  }
  entryScores.sort((a, b) => b.score - a.score || (fanOut.get(b.id) || 0) - (fanOut.get(a.id) || 0));
  const entryPointCandidates = entryScores.slice(0, 5);

  // D. BFS from top code entry point over imports/calls edges (forward)
  const TRAVERSAL_TYPES = new Set(["imports", "calls"]);
  const adj = new Map();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    if (!TRAVERSAL_TYPES.has(e.type)) continue;
    if (!adj.has(e.source) || !nodeById.has(e.target)) continue;
    adj.get(e.source).push(e.target);
  }

  const codeEntry = entryPointCandidates.find(
    (c) => nodeById.get(c.id) && nodeById.get(c.id).type === "file"
  );
  const bfsResult = { startNode: null, order: [], depthMap: {}, byDepth: {} };
  if (codeEntry) {
    const start = codeEntry.id;
    bfsResult.startNode = start;
    const depth = new Map([[start, 0]]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift();
      bfsResult.order.push(cur);
      const d = depth.get(cur);
      (bfsResult.byDepth[d] = bfsResult.byDepth[d] || []).push(cur);
      bfsResult.depthMap[cur] = d;
      for (const next of adj.get(cur) || []) {
        if (!depth.has(next)) {
          depth.set(next, d + 1);
          queue.push(next);
        }
      }
    }
  }

  // E. Non-code inventory
  const nonCodeFiles = { documentation: [], infrastructure: [], data: [], config: [] };
  const brief = (n) => ({ id: n.id, name: n.name, type: n.type, summary: n.summary || "" });
  for (const n of nodes) {
    if (n.type === "document") nonCodeFiles.documentation.push(brief(n));
    else if (["service", "pipeline", "resource"].includes(n.type)) nonCodeFiles.infrastructure.push(brief(n));
    else if (["table", "schema", "endpoint"].includes(n.type)) nonCodeFiles.data.push(brief(n));
    else if (n.type === "config") nonCodeFiles.config.push(brief(n));
  }

  // F. Tightly coupled clusters
  const directed = new Set();
  const pairCount = new Map(); // "a|b" (sorted) -> number of directed imports/calls edges between the pair
  const neighbors = new Map(); // id -> Set of ids connected via imports/calls (either direction)
  for (const n of nodes) neighbors.set(n.id, new Set());
  for (const e of edges) {
    if (!TRAVERSAL_TYPES.has(e.type)) continue;
    if (!nodeById.has(e.source) || !nodeById.has(e.target)) continue;
    if (e.source === e.target) continue;
    directed.add(e.source + String.fromCharCode(62) + e.target);
    const key = [e.source, e.target].sort().join("||");
    pairCount.set(key, (pairCount.get(key) || 0) + 1);
    neighbors.get(e.source).add(e.target);
    neighbors.get(e.target).add(e.source);
  }

  // Seed clusters from bidirectional pairs (mutual imports/calls)
  const seeds = [];
  for (const key of pairCount.keys()) {
    const [a, b] = key.split("||");
    if (directed.has(a + ">" + b) && directed.has(b + ">" + a)) {
      seeds.push([a, b]);
    }
  }

  const countInternalEdges = (members) => {
    const set = new Set(members);
    let c = 0;
    for (const key of pairCount.keys()) {
      const [a, b] = key.split("||");
      if (set.has(a) && set.has(b)) c += pairCount.get(key);
    }
    return c;
  };

  const clusters = [];
  const seenCluster = new Set();
  for (const seed of seeds) {
    const members = new Set(seed);
    // Expand: add nodes connected to 2+ current members, until size 5
    let changed = true;
    while (changed && members.size < 5) {
      changed = false;
      const candidates = new Map();
      for (const m of members) {
        for (const nb of neighbors.get(m) || []) {
          if (members.has(nb)) continue;
          candidates.set(nb, (candidates.get(nb) || 0) + 1);
        }
      }
      let best = null;
      for (const [cand, cnt] of candidates) {
        if (cnt >= 2 && (!best || cnt > best[1])) best = [cand, cnt];
      }
      if (best) {
        members.add(best[0]);
        changed = true;
      }
    }
    const sorted = [...members].sort();
    const sig = sorted.join("|");
    if (seenCluster.has(sig)) continue;
    seenCluster.add(sig);
    // Skip clusters that are a subset of an already-recorded cluster
    let redundant = false;
    for (const prev of clusters) {
      if (sorted.every((m) => prev.nodes.includes(m))) {
        redundant = true;
        break;
      }
    }
    if (redundant) continue;
    clusters.push({ nodes: sorted, edgeCount: countInternalEdges(sorted) });
  }
  clusters.sort((a, b) => b.edgeCount - a.edgeCount || b.nodes.length - a.nodes.length);
  const topClusters = clusters.slice(0, 10);

  // G. Layers
  const layerInfo = {
    count: layers.length,
    list: layers.map((l) => ({ id: l.id, name: l.name, description: l.description || "" })),
  };

  // H. Node summary index
  const nodeSummaryIndex = {};
  for (const n of nodes) {
    nodeSummaryIndex[n.id] = { name: n.name, type: n.type, summary: n.summary || "" };
  }

  const result = {
    scriptCompleted: true,
    entryPointCandidates,
    fanInRanking,
    fanOutRanking,
    bfsTraversal: bfsResult,
    nonCodeFiles,
    clusters: topClusters,
    layers: layerInfo,
    nodeSummaryIndex,
    totalNodes: nodes.length,
    totalEdges: edges.length,
  };

  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2));
  console.error(
    "OK: entries=" + entryPointCandidates.length +
    " bfsStart=" + bfsResult.startNode +
    " bfsReached=" + bfsResult.order.length +
    " clusters=" + topClusters.length
  );
}

try {
  main();
} catch (err) {
  console.error("Fatal:", err && err.stack ? err.stack : String(err));
  process.exit(1);
}
