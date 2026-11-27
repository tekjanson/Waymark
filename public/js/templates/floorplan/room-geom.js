/* ============================================================
   floorplan/room-geom.js — Polygon room geometry, area/label helpers,
   and touching/overlapping room merge (polygon union)
   ============================================================ */

export const MIN_ROOM_W = 40;
export const MIN_ROOM_H = 34;

export function isPolygonRoom(room) {
  return Boolean(room && Array.isArray(room.points) && room.points.length >= 3);
}

export function roomToPoints(room) {
  if (!room) return [];
  if (isPolygonRoom(room)) {
    return room.points.map(p => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }));
  }
  const l = Number(room.x) || 0;
  const t = Number(room.y) || 0;
  const w = Math.max(MIN_ROOM_W, Number(room.width) || 120);
  const h = Math.max(MIN_ROOM_H, Number(room.height) || 80);
  return [
    { x: l, y: t },
    { x: l + w, y: t },
    { x: l + w, y: t + h },
    { x: l, y: t + h },
  ];
}

export function pointsBounds(pts) {
  if (!Array.isArray(pts) || !pts.length) {
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, cx: 0, cy: 0 };
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const p of pts) {
    const x = Number(p.x) || 0;
    const y = Number(p.y) || 0;
    if (x < left) left = x;
    if (y < top) top = y;
    if (x > right) right = x;
    if (y > bottom) bottom = y;
  }
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  return {
    left,
    top,
    right,
    bottom,
    width,
    height,
    cx: left + width / 2,
    cy: top + height / 2,
  };
}

export function syncRoomBoundsFromPoints(room) {
  if (!isPolygonRoom(room)) return room;
  const b = pointsBounds(room.points);
  room.x = b.left;
  room.y = b.top;
  room.width = Math.max(1, b.width);
  room.height = Math.max(1, b.height);
  return room;
}

/** Signed area via Shoelace formula. In SVG Y-down coords, CW winding > 0. */
export function polygonSignedArea(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += (a.x * b.y) - (b.x * a.y);
  }
  return sum * 0.5;
}

export function ensureWindingCW(pts) {
  if (!Array.isArray(pts)) return [];
  const copy = pts.map(p => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }));
  return polygonSignedArea(copy) < 0 ? copy.reverse() : copy;
}

export function polygonAreaUnits2(pts) {
  return Math.abs(polygonSignedArea(pts));
}

export function polygonAreaSqFt(room, unitsPerFoot = 10) {
  const pts = roomToPoints(room);
  return polygonAreaUnits2(pts) / (unitsPerFoot * unitsPerFoot);
}

export function pointToSegmentDistance(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = (vx * vx) + (vy * vy);
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, (((px - ax) * vx) + ((py - ay) * vy)) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

export function pointInPolygon(px, py, pts) {
  if (!Array.isArray(pts) || pts.length < 3) return false;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (pointToSegmentDistance(px, py, a.x, a.y, b.x, b.y) <= 1e-4) return true;
  }
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect = ((yi > py) !== (yj > py))
      && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointDistanceToPolygon(px, py, pts) {
  if (!Array.isArray(pts) || pts.length < 3) return Infinity;
  if (pointInPolygon(px, py, pts)) return 0;
  let best = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = pointToSegmentDistance(px, py, a.x, a.y, b.x, b.y);
    if (d < best) best = d;
  }
  return best;
}

function minDistanceToPolygonEdges(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = pointToSegmentDistance(px, py, a.x, a.y, b.x, b.y);
    if (d < best) best = d;
  }
  return best;
}

export function simplifyPolygon(pts, colinearEps = 0.5) {
  if (!Array.isArray(pts) || pts.length < 3) return [];
  let work = [];
  for (const raw of pts) {
    const p = { x: Math.round((Number(raw.x) || 0) * 100) / 100, y: Math.round((Number(raw.y) || 0) * 100) / 100 };
    const prev = work[work.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 0.5) {
      work.push(p);
    }
  }
  while (work.length > 3 && Math.hypot(work[0].x - work[work.length - 1].x, work[0].y - work[work.length - 1].y) < 0.5) {
    work.pop();
  }
  if (work.length < 3) return work;

  let changed = true;
  while (changed && work.length > 3) {
    changed = false;
    for (let i = 0; i < work.length; i += 1) {
      const a = work[(i - 1 + work.length) % work.length];
      const b = work[i];
      const c = work[(i + 1) % work.length];
      const acx = c.x - a.x;
      const acy = c.y - a.y;
      const len = Math.hypot(acx, acy);
      if (len < 1e-6) {
        work.splice(i, 1);
        changed = true;
        break;
      }
      const distLine = Math.abs((acx * (b.y - a.y)) - (acy * (b.x - a.x))) / len;
      const dot = ((b.x - a.x) * acx) + ((b.y - a.y) * acy);
      if (distLine <= colinearEps && dot >= -colinearEps * len && dot <= (len * len) + (colinearEps * len)) {
        work.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return ensureWindingCW(work);
}

/** Outward-normal oriented edges of a room (CW in SVG Y-down coords). */
export function roomEdges(room) {
  const pts = ensureWindingCW(roomToPoints(room));
  const edges = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;
    // In SVG Y-down coords, CW edge (dx, dy) has interior to its right (-dy, dx)
    // and exterior/outward normal to its left (dy, -dx).
    edges.push({
      x1: a.x,
      y1: a.y,
      x2: b.x,
      y2: b.y,
      nx: dy / len,
      ny: -dx / len,
    });
  }
  return edges;
}

export function roomLabelPoint(room) {
  const pts = roomToPoints(room);
  const b = pointsBounds(pts);
  if (!isPolygonRoom(room)) {
    return { x: b.cx, y: b.cy };
  }
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p0 = pts[i];
    const p1 = pts[(i + 1) % pts.length];
    const cross = (p0.x * p1.y) - (p1.x * p0.y);
    a += cross;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }
  a *= 0.5;
  if (Math.abs(a) > 1e-4) {
    const pcx = cx / (6 * a);
    const pcy = cy / (6 * a);
    if (pointInPolygon(pcx, pcy, pts) && minDistanceToPolygonEdges(pcx, pcy, pts) >= 10) {
      return { x: pcx, y: pcy };
    }
  }
  let best = null;
  let bestClearance = -1;
  const consider = (tx, ty) => {
    if (!pointInPolygon(tx, ty, pts)) return;
    const c = minDistanceToPolygonEdges(tx, ty, pts);
    if (c > bestClearance) {
      bestClearance = c;
      best = { x: tx, y: ty };
    }
  };
  for (let gy = 1; gy <= 9; gy += 1) {
    for (let gx = 1; gx <= 9; gx += 1) {
      consider(b.left + (b.width * gx) / 10, b.top + (b.height * gy) / 10);
    }
  }
  for (let i = 0; i < pts.length; i += 1) {
    for (let j = i + 1; j < pts.length; j += 1) {
      consider((pts[i].x + pts[j].x) * 0.5, (pts[i].y + pts[j].y) * 0.5);
    }
  }
  return best || { x: b.cx, y: b.cy };
}

function clusterCoords(values, tol = 1.5) {
  const sorted = [...values].sort((a, b) => a - b);
  const clusters = [];
  for (const v of sorted) {
    const last = clusters[clusters.length - 1];
    if (!last || Math.abs(v - last.rep) > tol) {
      clusters.push({ rep: v, vals: [v] });
    } else {
      last.vals.push(v);
      last.rep = last.vals.reduce((s, n) => s + n, 0) / last.vals.length;
    }
  }
  const mapCoord = (v) => {
    let best = v;
    let bestD = Infinity;
    for (const c of clusters) {
      const d = Math.abs(v - c.rep);
      if (d < bestD) { bestD = d; best = c.rep; }
    }
    return Math.round(best * 100) / 100;
  };
  const unique = [];
  for (const c of clusters) {
    const r = Math.round(c.rep * 100) / 100;
    if (!unique.length || Math.abs(r - unique[unique.length - 1]) > 0.05) {
      unique.push(r);
    }
  }
  return { unique, mapCoord };
}

function cwAngleFromBack(inDx, inDy, outDx, outDy) {
  const bx = -inDx;
  const by = -inDy;
  const cross = (bx * outDy) - (by * outDx);
  const dot = (bx * outDx) + (by * outDy);
  let ang = Math.atan2(cross, dot);
  if (ang <= 1e-9) ang += Math.PI * 2;
  return ang;
}

function traceDirectedLoops(edges) {
  const keyPt = p => `${Math.round(p.x * 100)},${Math.round(p.y * 100)}`;
  const byStart = new Map();
  edges.forEach((e, idx) => {
    const k = keyPt(e.a);
    if (!byStart.has(k)) byStart.set(k, []);
    byStart.get(k).push({ ...e, idx, used: false });
  });

  const loops = [];
  for (const [startKey, list] of byStart.entries()) {
    for (const first of list) {
      if (first.used) continue;
      first.used = true;
      const pts = [first.a];
      let cur = first;
      let guard = 0;
      while (guard < edges.length + 4) {
        guard += 1;
        const endKey = keyPt(cur.b);
        if (endKey === startKey) break;
        pts.push(cur.b);
        const candidates = (byStart.get(endKey) || []).filter(c => !c.used);
        if (!candidates.length) break;
        let chosen = candidates[0];
        if (candidates.length > 1) {
          const inDx = cur.b.x - cur.a.x;
          const inDy = cur.b.y - cur.a.y;
          let bestAng = -1;
          for (const cand of candidates) {
            const ang = cwAngleFromBack(inDx, inDy, cand.b.x - cand.a.x, cand.b.y - cand.a.y);
            if (ang > bestAng) {
              bestAng = ang;
              chosen = cand;
            }
          }
        }
        chosen.used = true;
        cur = chosen;
      }
      if (pts.length >= 3) loops.push(pts);
    }
  }
  return loops;
}

function mergeOrthogonalPolygons(polys, touchTol) {
  const rawXs = [];
  const rawYs = [];
  for (const poly of polys) {
    for (const p of poly) {
      rawXs.push(p.x);
      rawYs.push(p.y);
    }
  }
  const cx = clusterCoords(rawXs, 1.5);
  const cy = clusterCoords(rawYs, 1.5);
  const xs = cx.unique;
  const ys = cy.unique;
  if (xs.length < 2 || ys.length < 2) return { ok: false, reason: 'disjoint' };

  const snappedPolys = polys.map(poly => poly.map(p => ({ x: cx.mapCoord(p.x), y: cy.mapCoord(p.y) })));
  const cols = xs.length - 1;
  const rows = ys.length - 1;
  const origFilled = Array.from({ length: cols }, () => Array(rows).fill(false));
  for (let i = 0; i < cols; i += 1) {
    const mx = (xs[i] + xs[i + 1]) * 0.5;
    for (let j = 0; j < rows; j += 1) {
      const my = (ys[j] + ys[j + 1]) * 0.5;
      if (snappedPolys.some(poly => pointInPolygon(mx, my, poly))) {
        origFilled[i][j] = true;
      }
    }
  }

  const filled = origFilled.map(col => col.slice());
  // Bridge small touching gaps <= touchTol in X or Y between adjacent filled spans
  for (let i = 1; i < cols - 1; i += 1) {
    if ((xs[i + 1] - xs[i]) <= touchTol) {
      for (let j = 0; j < rows; j += 1) {
        if (origFilled[i - 1][j] && origFilled[i + 1][j]) filled[i][j] = true;
      }
    }
  }
  for (let j = 1; j < rows - 1; j += 1) {
    if ((ys[j + 1] - ys[j]) <= touchTol) {
      for (let i = 0; i < cols; i += 1) {
        if (origFilled[i][j - 1] && origFilled[i][j + 1]) filled[i][j] = true;
      }
    }
  }

  // BFS 4-connectivity check
  const visited = Array.from({ length: cols }, () => Array(rows).fill(false));
  let components = 0;
  for (let i = 0; i < cols; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      if (!filled[i][j] || visited[i][j]) continue;
      components += 1;
      if (components > 1) return { ok: false, reason: 'disjoint' };
      const queue = [[i, j]];
      visited[i][j] = true;
      while (queue.length) {
        const [ci, cj] = queue.shift();
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [di, dj] of dirs) {
          const ni = ci + di;
          const nj = cj + dj;
          if (ni >= 0 && ni < cols && nj >= 0 && nj < rows && filled[ni][nj] && !visited[ni][nj]) {
            visited[ni][nj] = true;
            queue.push([ni, nj]);
          }
        }
      }
    }
  }
  if (components !== 1) return { ok: false, reason: 'disjoint' };

  const edges = [];
  for (let i = 0; i < cols; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      if (!filled[i][j]) continue;
      const x0 = xs[i];
      const x1 = xs[i + 1];
      const y0 = ys[j];
      const y1 = ys[j + 1];
      if (j === 0 || !filled[i][j - 1]) edges.push({ a: { x: x0, y: y0 }, b: { x: x1, y: y0 } });
      if (i === cols - 1 || !filled[i + 1][j]) edges.push({ a: { x: x1, y: y0 }, b: { x: x1, y: y1 } });
      if (j === rows - 1 || !filled[i][j + 1]) edges.push({ a: { x: x1, y: y1 }, b: { x: x0, y: y1 } });
      if (i === 0 || !filled[i - 1][j]) edges.push({ a: { x: x0, y: y1 }, b: { x: x0, y: y0 } });
    }
  }

  const loops = traceDirectedLoops(edges);
  const outerLoops = [];
  for (const loop of loops) {
    const area = polygonSignedArea(loop);
    if (area < -1) return { ok: false, reason: 'hole' };
    if (area > 1) outerLoops.push(loop);
  }
  if (outerLoops.length !== 1) return { ok: false, reason: 'disjoint' };
  return { ok: true, points: simplifyPolygon(outerLoops[0], 0.5) };
}

function mergeGeneralPolygons(polys) {
  const allEdges = [];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i += 1) {
      allEdges.push({ a: poly[i], b: poly[(i + 1) % poly.length] });
    }
  }

  const subSegs = [];
  for (let i = 0; i < allEdges.length; i += 1) {
    const e1 = allEdges[i];
    const ts = [0, 1];
    const dx1 = e1.b.x - e1.a.x;
    const dy1 = e1.b.y - e1.a.y;
    const len1 = Math.hypot(dx1, dy1);
    if (len1 < 0.5) continue;

    for (let j = 0; j < allEdges.length; j += 1) {
      if (i === j) continue;
      const e2 = allEdges[j];
      const dx2 = e2.b.x - e2.a.x;
      const dy2 = e2.b.y - e2.a.y;
      const denom = (dx1 * dy2) - (dy1 * dx2);
      if (Math.abs(denom) > 1e-6) {
        const t = (((e2.a.x - e1.a.x) * dy2) - ((e2.a.y - e1.a.y) * dx2)) / denom;
        const u = (((e2.a.x - e1.a.x) * dy1) - ((e2.a.y - e1.a.y) * dx1)) / denom;
        if (t > 1e-4 && t < 1 - 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) ts.push(t);
      } else {
        // Collinear/near-collinear: project e2 endpoints onto e1
        for (const p of [e2.a, e2.b]) {
          if (pointToSegmentDistance(p.x, p.y, e1.a.x, e1.a.y, e1.b.x, e1.b.y) <= 0.5) {
            const t = (((p.x - e1.a.x) * dx1) + ((p.y - e1.a.y) * dy1)) / (len1 * len1);
            if (t > 1e-4 && t < 1 - 1e-4) ts.push(t);
          }
        }
      }
    }

    ts.sort((a, b) => a - b);
    const uniqT = [ts[0]];
    for (let k = 1; k < ts.length; k += 1) {
      if ((ts[k] - uniqT[uniqT.length - 1]) * len1 > 0.25) uniqT.push(ts[k]);
    }
    if (uniqT[uniqT.length - 1] < 1 - 1e-4) uniqT[uniqT.length - 1] = 1;

    for (let k = 0; k < uniqT.length - 1; k += 1) {
      const t0 = uniqT[k];
      const t1 = uniqT[k + 1];
      const a = { x: Math.round((e1.a.x + t0 * dx1) * 100) / 100, y: Math.round((e1.a.y + t0 * dy1) * 100) / 100 };
      const b = { x: Math.round((e1.a.x + t1 * dx1) * 100) / 100, y: Math.round((e1.a.y + t1 * dy1) * 100) / 100 };
      if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) continue;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const strictlyInsideAny = polys.some(poly => pointInPolygon(mx, my, poly) && minDistanceToPolygonEdges(mx, my, poly) > 0.5);
      if (!strictlyInsideAny) subSegs.push({ a, b });
    }
  }

  // Cancel opposite overlapping segments, deduplicate identical ones
  const kept = [];
  const nearPt = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) <= 0.75;
  for (const seg of subSegs) {
    const oppIdx = kept.findIndex(k => nearPt(k.a, seg.b) && nearPt(k.b, seg.a));
    if (oppIdx !== -1) {
      kept.splice(oppIdx, 1);
      continue;
    }
    const sameIdx = kept.findIndex(k => nearPt(k.a, seg.a) && nearPt(k.b, seg.b));
    if (sameIdx === -1) kept.push(seg);
  }

  const loops = traceDirectedLoops(kept);
  const outerLoops = [];
  for (const loop of loops) {
    const area = polygonSignedArea(loop);
    if (area < -1) return { ok: false, reason: 'hole' };
    if (area > 1) outerLoops.push(loop);
  }
  if (outerLoops.length !== 1) return { ok: false, reason: 'disjoint' };
  return { ok: true, points: simplifyPolygon(outerLoops[0], 0.5) };
}

export function mergeRoomPolygons(polygons, touchTol = 8) {
  const normalized = (polygons || [])
    .map(p => simplifyPolygon(ensureWindingCW(p), 0.5))
    .filter(p => p.length >= 3 && polygonAreaUnits2(p) >= 1);
  if (normalized.length < 2) return { ok: false, reason: 'disjoint' };

  const isOrthogonal = normalized.every(poly => poly.every((pt, idx) => {
    const nxt = poly[(idx + 1) % poly.length];
    return Math.abs(nxt.x - pt.x) <= 0.75 || Math.abs(nxt.y - pt.y) <= 0.75;
  }));

  if (isOrthogonal) return mergeOrthogonalPolygons(normalized, touchTol);
  return mergeGeneralPolygons(normalized);
}

export function isWallOnRemovedMergeSeam(wallEndpoints, originalRoomPolys, mergedPoly, tol = 8) {
  if (!wallEndpoints || !Array.isArray(originalRoomPolys) || !Array.isArray(mergedPoly)) return false;
  const { x1, y1, x2, y2 } = wallEndpoints;
  if (Math.hypot(x2 - x1, y2 - y1) < 1) return false;
  if (pointDistanceToPolygon(x1, y1, mergedPoly) > tol || pointDistanceToPolygon(x2, y2, mergedPoly) > tol) {
    return false;
  }
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  if (!pointInPolygon(mx, my, mergedPoly) || minDistanceToPolygonEdges(mx, my, mergedPoly) <= 3) {
    return false;
  }

  // Must lie along an edge of at least one original room with >= 8u overlap
  const wLen = Math.hypot(x2 - x1, y2 - y1);
  const wux = (x2 - x1) / wLen;
  const wuy = (y2 - y1) / wLen;
  for (const poly of originalRoomPolys) {
    for (let i = 0; i < poly.length; i += 1) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const eLen = Math.hypot(b.x - a.x, b.y - a.y);
      if (eLen < 1) continue;
      const eux = (b.x - a.x) / eLen;
      const euy = (b.y - a.y) / eLen;
      const dot = Math.abs((wux * eux) + (wuy * euy));
      if (dot < 0.98) continue;
      const dist1 = Math.abs(((b.x - a.x) * (y1 - a.y)) - ((b.y - a.y) * (x1 - a.x))) / eLen;
      const dist2 = Math.abs(((b.x - a.x) * (y2 - a.y)) - ((b.y - a.y) * (x2 - a.x))) / eLen;
      if (dist1 > tol || dist2 > tol) continue;
      const t1 = (((x1 - a.x) * eux) + ((y1 - a.y) * euy));
      const t2 = (((x2 - a.x) * eux) + ((y2 - a.y) * euy));
      const overlap = Math.min(eLen, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2));
      if (overlap >= 8) return true;
    }
  }
  return false;
}
