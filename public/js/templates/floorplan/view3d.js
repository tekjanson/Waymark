/* ============================================================
   floorplan/view3d.js — Interactive 3D perspective view & 3D wall drawing

   Provides a true perspective orbit viewport where walls extrude in 3D
   according to each wall's `wallHeight` (ft), floors stack at configurable
   elevations (`floorElevations`), lower floors can be toggled faintly,
   and users can draw new walls/rooms directly in 3D space.
   ============================================================ */

import { UNITS_PER_FOOT, formatFeet } from './symbols.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export const DEFAULT_WALL_HEIGHT_FT = 9;
export const DEFAULT_FLOOR_STEP_FT = 10;
export const DEFAULT_DOOR_WIDTH_FT = 3;
export const DEFAULT_WINDOW_WIDTH_FT = 2;
export const DEFAULT_OPENING_LENGTH_FT = 0.5;
export const DEFAULT_DOOR_HEIGHT_FT = 7;
export const DEFAULT_WINDOW_HEIGHT_FT = 4;
export const DEFAULT_DOOR_SILL_FT = 0;
export const DEFAULT_WINDOW_SILL_FT = 3;

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function getOpeningDimensionsFt(item, subtype = 'window') {
  const isDoor = subtype === 'door';
  const rawW = Number(item?.width);
  const widthFt = Number.isFinite(rawW) && rawW > 0
    ? round2(rawW / UNITS_PER_FOOT)
    : (isDoor ? DEFAULT_DOOR_WIDTH_FT : DEFAULT_WINDOW_WIDTH_FT);
  const rawL = Number(item?.openingLength);
  const lengthFt = Number.isFinite(rawL) && rawL > 0 ? round2(rawL) : DEFAULT_OPENING_LENGTH_FT;
  const rawH = Number(item?.openingHeight);
  const heightFt = Number.isFinite(rawH) && rawH > 0
    ? round2(rawH)
    : (isDoor ? DEFAULT_DOOR_HEIGHT_FT : DEFAULT_WINDOW_HEIGHT_FT);
  const hasSill = item?.sillHeight !== '' && item?.sillHeight != null;
  const rawSill = hasSill ? Number(item.sillHeight) : NaN;
  const sillFt = Number.isFinite(rawSill) && rawSill >= 0
    ? round2(rawSill)
    : (isDoor ? DEFAULT_DOOR_SILL_FT : DEFAULT_WINDOW_SILL_FT);
  return { widthFt, lengthFt, heightFt, sillFt };
}

export function getWallHeightFt(wall, fallback = DEFAULT_WALL_HEIGHT_FT) {
  const h = Number(wall?.wallHeight);
  if (Number.isFinite(h) && h > 0) return h;
  const fb = Number(fallback);
  return Number.isFinite(fb) && fb > 0 ? fb : DEFAULT_WALL_HEIGHT_FT;
}

export function getFloorElevationFt(floor, floorElevations) {
  const f = Math.max(1, Number(floor) || 1);
  if (floorElevations) {
    if (Object.prototype.hasOwnProperty.call(floorElevations, f)) {
      const val = Number(floorElevations[f]);
      if (Number.isFinite(val)) return val;
    }
    if (Object.prototype.hasOwnProperty.call(floorElevations, String(f))) {
      const val = Number(floorElevations[String(f)]);
      if (Number.isFinite(val)) return val;
    }
  }
  return (f - 1) * DEFAULT_FLOOR_STEP_FT;
}

function svgEl(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (key === 'className') node.setAttribute('class', val);
    else if (key === 'style' && typeof val === 'object') Object.assign(node.style, val);
    else node.setAttribute(key, String(val));
  }
  for (const child of [].concat(children)) {
    if (child == null) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function classify(item) {
  const type = String(item.type || item.label || '').toLowerCase();
  const layer = String(item.layer || '').toLowerCase();
  if (type.includes('room')) return 'room';
  if (type.includes('wall')) return 'wall';
  if (type.includes('door') || type.includes('window') || type.includes('opening') || type.includes('stairs')) return 'fixture';
  if (type.includes('outlet') || type.includes('switch') || type.includes('light') || layer.includes('electrical')) return 'electrical';
  if (type.includes('sink') || type.includes('toilet') || type.includes('pipe') || type.includes('drain') || layer.includes('plumbing')) return 'plumbing';
  if (layer.includes('structure') && !type.includes('door') && !type.includes('window')) return 'wall';
  return 'fixture';
}

function wallEndpoints(wall) {
  const x1 = Number(wall.x) || 0;
  const y1 = Number(wall.y) || 0;
  if (typeof wall.x2 === 'number' && typeof wall.y2 === 'number') {
    return { x1, y1, x2: wall.x2, y2: wall.y2 };
  }
  const length = Number(wall.length) || 0;
  const width = Number(wall.width) || 0;
  const height = Number(wall.height) || 0;
  if (length !== 0 && Math.abs(length) >= Math.abs(height) && Math.abs(length) >= Math.abs(width)) {
    return { x1, y1, x2: x1 + length, y2: y1 };
  }
  if (height !== 0 && Math.abs(height) >= Math.abs(width)) {
    return { x1, y1, x2: x1, y2: y1 + height };
  }
  if (width !== 0) {
    return { x1, y1, x2: x1 + width, y2: y1 };
  }
  return { x1, y1, x2: x1 + 120, y2: y1 };
}

function itemFloor(item) {
  const f = Number(item?.floor);
  return Number.isFinite(f) && f > 0 ? f : 1;
}

function ptsAttr(pts) {
  return pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function shadeHex(baseRgb, factor) {
  const r = clamp(Math.round(baseRgb[0] * factor), 0, 255);
  const g = clamp(Math.round(baseRgb[1] * factor), 0, 255);
  const b = clamp(Math.round(baseRgb[2] * factor), 0, 255);
  return `rgb(${r},${g},${b})`;
}

export function createFloorplan3dController({ svg, getState, callbacks }) {
  const VW = 960;
  const VH = 620;
  const FOV_DEG = 46;
  const FOCAL = (VW / 2) / Math.tan((FOV_DEG * Math.PI) / 360);

  const camera = {
    target: { x: 480, y: 310, z: 45 },
    yaw: 2.05,
    pitch: 0.58,
    distance: 980,
  };

  let drawPreview = null;
  let orbitDrag = null;

  function basis() {
    const cosP = Math.cos(camera.pitch);
    const sinP = Math.sin(camera.pitch);
    const cosY = Math.cos(camera.yaw);
    const sinY = Math.sin(camera.yaw);
    const eye = {
      x: camera.target.x + camera.distance * cosP * cosY,
      y: camera.target.y + camera.distance * cosP * sinY,
      z: camera.target.z + camera.distance * sinP,
    };
    const fwd = { x: -cosP * cosY, y: -cosP * sinY, z: -sinP };
    const right = { x: sinY, y: -cosY, z: 0 };
    const camUp = { x: -sinP * cosY, y: -sinP * sinY, z: cosP };
    return { eye, fwd, right, camUp };
  }

  function projectWith(b, px, py, pz) {
    const rx = px - b.eye.x;
    const ry = py - b.eye.y;
    const rz = pz - b.eye.z;
    const depth = (rx * b.fwd.x) + (ry * b.fwd.y) + (rz * b.fwd.z);
    if (depth < 12) return null;
    const lat = (rx * b.right.x) + (ry * b.right.y) + (rz * b.right.z);
    const up = (rx * b.camUp.x) + (ry * b.camUp.y) + (rz * b.camUp.z);
    return {
      x: (VW / 2) + (lat / depth) * FOCAL,
      y: (VH / 2) - (up / depth) * FOCAL,
      depth,
    };
  }

  function clientToSvg(clientX, clientY) {
    const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
    if (ctm && typeof svg.createSVGPoint === 'function') {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const local = pt.matrixTransform(ctm.inverse());
      return { x: local.x, y: local.y };
    }
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * VW,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * VH,
    };
  }

  function unprojectToPlane(sx, sy, planeZ) {
    const b = basis();
    const u = (sx - VW / 2) / FOCAL;
    const v = (VH / 2 - sy) / FOCAL;
    const dx = b.fwd.x + u * b.right.x + v * b.camUp.x;
    const dy = b.fwd.y + u * b.right.y + v * b.camUp.y;
    const dz = b.fwd.z + u * b.right.z + v * b.camUp.z;
    if (Math.abs(dz) < 1e-4) return null;
    const t = (planeZ - b.eye.z) / dz;
    if (t <= 0 || t > 20000) return null;
    return {
      x: clamp(b.eye.x + t * dx, -5000, 5000),
      y: clamp(b.eye.y + t * dy, -5000, 5000),
      z: planeZ,
    };
  }

  function drawGridAtZ(parent, b, z, majorStep, bounds, style) {
    const minX = Math.floor(bounds.minX / majorStep) * majorStep;
    const maxX = Math.ceil(bounds.maxX / majorStep) * majorStep;
    const minY = Math.floor(bounds.minY / majorStep) * majorStep;
    const maxY = Math.ceil(bounds.maxY / majorStep) * majorStep;
    for (let x = minX; x <= maxX; x += majorStep) {
      const a = projectWith(b, x, minY, z);
      const c = projectWith(b, x, maxY, z);
      if (a && c) {
        parent.append(svgEl('line', {
          x1: a.x, y1: a.y, x2: c.x, y2: c.y,
          stroke: style.stroke, 'stroke-width': style.sw, opacity: style.opacity,
        }));
      }
    }
    for (let y = minY; y <= maxY; y += majorStep) {
      const a = projectWith(b, minX, y, z);
      const c = projectWith(b, maxX, y, z);
      if (a && c) {
        parent.append(svgEl('line', {
          x1: a.x, y1: a.y, x2: c.x, y2: c.y,
          stroke: style.stroke, 'stroke-width': style.sw, opacity: style.opacity,
        }));
      }
    }
  }

  function buildWallBoxFaces(b, x1, y1, x2, y2, z0, z1, halfThick = 2.2) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1) return [];
    const nx = (-dy / len) * halfThick;
    const ny = (dx / len) * halfThick;
    const corners0 = [
      { x: x1 + nx, y: y1 + ny, z: z0 },
      { x: x2 + nx, y: y2 + ny, z: z0 },
      { x: x2 - nx, y: y2 - ny, z: z0 },
      { x: x1 - nx, y: y1 - ny, z: z0 },
    ];
    const corners1 = corners0.map(p => ({ x: p.x, y: p.y, z: z1 }));

    const faceDefs = [
      { pts: [corners0[0], corners0[1], corners1[1], corners1[0]], shade: 0.96, name: 'sideA' },
      { pts: [corners0[2], corners0[3], corners1[3], corners1[2]], shade: 0.80, name: 'sideB' },
      { pts: [corners0[3], corners0[0], corners1[0], corners1[3]], shade: 0.72, name: 'capStart' },
      { pts: [corners0[1], corners0[2], corners1[2], corners1[1]], shade: 0.88, name: 'capEnd' },
      { pts: [corners1[0], corners1[1], corners1[2], corners1[3]], shade: 1.08, name: 'top' },
    ];

    const out = [];
    faceDefs.forEach((f) => {
      const proj = f.pts.map(pt => projectWith(b, pt.x, pt.y, pt.z));
      if (proj.some(p => !p)) return;
      const depth = proj.reduce((s, p) => s + p.depth, 0) / proj.length;
      out.push({ pts: proj, shade: f.shade, depth, name: f.name });
    });
    out.sort((a, c) => c.depth - a.depth);
    return out;
  }

  function render() {
    if (!svg) return;
    const state = getState();
    const b = basis();
    svg.innerHTML = '';

    svg.append(svgEl('defs', {}, [
      svgEl('linearGradient', { id: 'wm-3d-sky', x1: '0', y1: '0', x2: '0', y2: '1' }, [
        svgEl('stop', { offset: '0%', 'stop-color': '#0f172a' }),
        svgEl('stop', { offset: '60%', 'stop-color': '#1e293b' }),
        svgEl('stop', { offset: '100%', 'stop-color': '#334155' }),
      ]),
    ]));
    svg.append(svgEl('rect', { x: 0, y: 0, width: VW, height: VH, fill: 'url(#wm-3d-sky)' }));

    const activeFloor = Math.max(1, Number(state.currentFloor) || 1);
    const activeElevFt = getFloorElevationFt(activeFloor, state.floorElevations);
    const activeElevZ = activeElevFt * UNITS_PER_FOOT;
    const defaultWallH = Number(state.defaultWallHeight) || DEFAULT_WALL_HEIGHT_FT;

    const gridBounds = { minX: 40, maxX: 920, minY: 40, maxY: 600 };
    const gridGroup = svgEl('g', { className: 'floorplan-3d-grid-layer', style: { pointerEvents: 'none' } });
    drawGridAtZ(gridGroup, b, 0, 80, gridBounds, { stroke: '#475569', sw: 0.9, opacity: 0.45 });
    if (Math.abs(activeElevZ) > 0.1) {
      const planeCorners = [
        projectWith(b, gridBounds.minX, gridBounds.minY, activeElevZ),
        projectWith(b, gridBounds.maxX, gridBounds.minY, activeElevZ),
        projectWith(b, gridBounds.maxX, gridBounds.maxY, activeElevZ),
        projectWith(b, gridBounds.minX, gridBounds.maxY, activeElevZ),
      ];
      if (planeCorners.every(Boolean)) {
        gridGroup.append(svgEl('polygon', {
          points: ptsAttr(planeCorners),
          fill: 'rgba(56, 189, 248, 0.06)',
          stroke: '#38bdf8',
          'stroke-width': 1,
          'stroke-dasharray': '5 5',
          opacity: 0.7,
        }));
      }
      drawGridAtZ(gridGroup, b, activeElevZ, 80, gridBounds, { stroke: '#38bdf8', sw: 0.8, opacity: 0.28 });
    }
    svg.append(gridGroup);

    const wallItems = new Map();
    (state.items || []).forEach((it) => {
      if ((it.kind || classify(it)) === 'wall') wallItems.set(String(it.id), it);
    });

    const primitives = [];

    (state.items || []).forEach((item) => {
      if (callbacks.isItemVisible && !callbacks.isItemVisible(item)) return;
      const fl = itemFloor(item);
      const isCurrent = fl === activeFloor;
      const isLower = fl < activeFloor;
      const isUpper = fl > activeFloor;
      if (isLower && !state.alignBelow) return;
      if (isUpper && state.showUpperFloors3d === false) return;

      const floorElevFt = getFloorElevationFt(fl, state.floorElevations);
      const z0 = floorElevFt * UNITS_PER_FOOT;
      const floorGap = Math.abs(activeFloor - fl);
      const opacity = isCurrent ? 1 : (isLower ? (floorGap === 1 ? 0.35 : 0.2) : 0.48);
      const isSelected = isCurrent && callbacks.isSelected && callbacks.isSelected(item.id);
      const kind = item.kind || classify(item);

      if (kind === 'room') {
        const w = Math.max(60, item.width || 120);
        const h = Math.max(40, item.height || 80);
        const corners = [
          projectWith(b, item.x, item.y, z0),
          projectWith(b, item.x + w, item.y, z0),
          projectWith(b, item.x + w, item.y + h, z0),
          projectWith(b, item.x, item.y + h, z0),
        ];
        if (corners.some(c => !c)) return;
        const depth = (corners.reduce((s, p) => s + p.depth, 0) / 4) + 12;
        const center = projectWith(b, item.x + w / 2, item.y + h / 2, z0 + 1);
        primitives.push({
          depth,
          draw(parent) {
            const attrs = {
              className: `floorplan-3d-room floorplan-3d-item${isSelected ? ' floorplan-selected' : ''}${isLower ? ' floorplan-underlay' : ''}`,
              'data-floorplan-3d-room': String(item.id),
              'data-floor': String(fl),
              'data-elevation': String(floorElevFt),
              opacity,
            };
            if (isCurrent) attrs['data-floorplan-item'] = String(item.id);
            else attrs.style = { pointerEvents: 'none' };
            const g = svgEl('g', attrs);
            g.append(svgEl('polygon', {
              points: ptsAttr(corners),
              fill: isSelected ? '#93c5fd' : (isLower ? '#64748b' : '#bfdbfe'),
              'fill-opacity': isCurrent ? '0.45' : '0.28',
              stroke: isSelected ? '#2563eb' : (isLower ? '#94a3b8' : '#60a5fa'),
              'stroke-width': isSelected ? '2' : '1.4',
            }));
            const sqft = Math.round((w / UNITS_PER_FOOT) * (h / UNITS_PER_FOOT));
            const showSqft = state.showRoomSqft !== false && item.showSqft !== false;
            const hasLabel = Boolean(item.label && !/^(room|space)$/i.test(String(item.label).trim()));
            if (center && hasLabel) {
              g.append(svgEl('text', {
                x: center.x,
                y: showSqft ? center.y - 4 : center.y,
                'text-anchor': 'middle',
                'font-size': 11,
                'font-weight': 700,
                fill: isCurrent ? '#f8fafc' : '#cbd5e1',
                style: { pointerEvents: 'none' },
              }, [String(item.label)]));
            }
            if (center && showSqft) {
              g.append(svgEl('text', {
                x: center.x,
                y: hasLabel ? center.y + 10 : center.y + 3,
                className: 'floorplan-3d-room-sqft',
                'text-anchor': 'middle',
                'font-size': 9.5,
                'font-weight': 700,
                fill: isCurrent ? '#bfdbfe' : '#94a3b8',
                style: { pointerEvents: 'none' },
              }, [`${sqft} sq ft`]));
            }
            parent.append(g);
          },
        });
      }

      if (kind === 'wall') {
        const e = wallEndpoints(item);
        const wallHFt = getWallHeightFt(item, defaultWallH);
        const z1 = z0 + wallHFt * UNITS_PER_FOOT;
        const faces = buildWallBoxFaces(b, e.x1, e.y1, e.x2, e.y2, z0, z1, 2.2);
        if (!faces.length) return;
        const midProj = projectWith(b, (e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2, (z0 + z1) / 2);
        const depth = midProj ? midProj.depth : faces[0].depth;
        const baseColor = isSelected ? [96, 165, 250] : (isLower ? [148, 163, 184] : [203, 213, 225]);
        const strokeColor = isSelected ? '#2563eb' : (isLower ? '#64748b' : '#475569');

        primitives.push({
          depth,
          draw(parent) {
            const attrs = {
              className: `floorplan-3d-wall floorplan-3d-item${isSelected ? ' floorplan-selected' : ''}${isLower ? ' floorplan-underlay' : ''}`,
              'data-floorplan-3d-wall': String(item.id),
              'data-wall-height': String(wallHFt),
              'data-floor': String(fl),
              'data-elevation': String(floorElevFt),
              opacity,
            };
            if (isCurrent) attrs['data-floorplan-item'] = String(item.id);
            else attrs.style = { pointerEvents: 'none' };
            const g = svgEl('g', attrs);
            faces.forEach((f) => {
              g.append(svgEl('polygon', {
                points: ptsAttr(f.pts),
                fill: shadeHex(baseColor, f.shade),
                stroke: strokeColor,
                'stroke-width': isSelected ? '1.6' : '1',
                'stroke-linejoin': 'round',
              }));
            });
            parent.append(g);
          },
        });
      }

      if (kind === 'fixture') {
        const text = `${item.type || ''} ${item.label || ''}`.toLowerCase();
        const isDoor = text.includes('door');
        const isWin = text.includes('window');
        if (isDoor || isWin) {
          const subtype = isDoor ? 'door' : 'window';
          const dims = getOpeningDimensionsFt(item, subtype);
          const rad = ((Number(item.angle) || 0) * Math.PI) / 180;
          const halfW = Math.max(5, (dims.widthFt * UNITS_PER_FOOT) / 2);
          const x1 = item.x - Math.cos(rad) * halfW;
          const y1 = item.y - Math.sin(rad) * halfW;
          const x2 = item.x + Math.cos(rad) * halfW;
          const y2 = item.y + Math.sin(rad) * halfW;
          const oz0 = z0 + dims.sillFt * UNITS_PER_FOOT;
          const oz1 = oz0 + Math.max(4, dims.heightFt * UNITS_PER_FOOT);
          const halfThick = Math.max(2.6, (dims.lengthFt * UNITS_PER_FOOT) / 2);
          const faces = buildWallBoxFaces(b, x1, y1, x2, y2, oz0, oz1, halfThick);
          if (!faces.length) return;
          const midProj = projectWith(b, item.x, item.y, (oz0 + oz1) / 2);
          const depth = (midProj ? midProj.depth : faces[0].depth) - 2.5;
          const baseColor = isSelected ? [96, 165, 250] : (isDoor ? [146, 64, 14] : [125, 211, 252]);
          const strokeColor = isSelected ? '#2563eb' : (isDoor ? '#451a03' : '#0284c7');
          const mBot = isWin ? projectWith(b, item.x, item.y, oz0) : null;
          const mTop = isWin ? projectWith(b, item.x, item.y, oz1) : null;

          primitives.push({
            depth,
            draw(parent) {
              const attrs = {
                className: `floorplan-3d-opening floorplan-3d-${subtype} floorplan-3d-item${isSelected ? ' floorplan-selected' : ''}${isLower ? ' floorplan-underlay' : ''}`,
                'data-floorplan-3d-opening': String(item.id),
                'data-opening-subtype': subtype,
                'data-opening-width': String(dims.widthFt),
                'data-opening-length': String(dims.lengthFt),
                'data-opening-height': String(dims.heightFt),
                'data-sill-height': String(dims.sillFt),
                'data-floor': String(fl),
                opacity,
              };
              if (isCurrent) attrs['data-floorplan-item'] = String(item.id);
              else attrs.style = { pointerEvents: 'none' };
              const g = svgEl('g', attrs);
              faces.forEach((f) => {
                g.append(svgEl('polygon', {
                  points: ptsAttr(f.pts),
                  fill: shadeHex(baseColor, f.shade),
                  'fill-opacity': isWin ? '0.78' : '0.96',
                  stroke: strokeColor,
                  'stroke-width': isSelected ? '1.8' : '1.2',
                  'stroke-linejoin': 'round',
                }));
              });
              if (mBot && mTop) {
                g.append(svgEl('line', {
                  x1: mBot.x, y1: mBot.y, x2: mTop.x, y2: mTop.y,
                  stroke: strokeColor, 'stroke-width': 1.2,
                }));
              }
              parent.append(g);
            },
          });
        }
      }
    });

    primitives.sort((a, c) => c.depth - a.depth);
    const sceneGroup = svgEl('g', { className: 'floorplan-3d-scene' });
    primitives.forEach(p => p.draw(sceneGroup));
    svg.append(sceneGroup);

    if (drawPreview) {
      const previewGroup = svgEl('g', { className: 'floorplan-3d-preview', style: { pointerEvents: 'none' } });
      const z0 = drawPreview.planeZ;
      const z1 = z0 + defaultWallH * UNITS_PER_FOOT;
      const s = drawPreview.start;
      const e = drawPreview.end;

      if (drawPreview.kind === 'wall') {
        const faces = buildWallBoxFaces(b, s.x, s.y, e.x, e.y, z0, z1, 2.2);
        faces.forEach((f) => {
          previewGroup.append(svgEl('polygon', {
            points: ptsAttr(f.pts),
            fill: 'rgba(56, 189, 248, 0.45)',
            stroke: '#38bdf8',
            'stroke-width': '1.5',
            'stroke-dasharray': '5 3',
          }));
        });
        const labelPt = projectWith(b, (s.x + e.x) / 2, (s.y + e.y) / 2, z1 + 10);
        if (labelPt) {
          const len = Math.hypot(e.x - s.x, e.y - s.y);
          previewGroup.append(svgEl('text', {
            x: labelPt.x, y: labelPt.y,
            'text-anchor': 'middle', 'font-size': 12, 'font-weight': 800, fill: '#bae6fd',
          }, [`${formatFeet(len)} · H ${defaultWallH}'`]));
        }
      } else if (drawPreview.kind === 'wall-rect') {
        const left = Math.min(s.x, e.x);
        const right = Math.max(s.x, e.x);
        const top = Math.min(s.y, e.y);
        const bottom = Math.max(s.y, e.y);
        const segs = [
          [left, top, right, top],
          [right, top, right, bottom],
          [right, bottom, left, bottom],
          [left, bottom, left, top],
        ];
        segs.forEach(([x1, y1, x2, y2]) => {
          buildWallBoxFaces(b, x1, y1, x2, y2, z0, z1, 2.2).forEach((f) => {
            previewGroup.append(svgEl('polygon', {
              points: ptsAttr(f.pts),
              fill: 'rgba(56, 189, 248, 0.35)',
              stroke: '#38bdf8',
              'stroke-width': '1.2',
            }));
          });
        });
      } else if (drawPreview.kind === 'room') {
        const left = Math.min(s.x, e.x);
        const right = Math.max(s.x, e.x);
        const top = Math.min(s.y, e.y);
        const bottom = Math.max(s.y, e.y);
        const corners = [
          projectWith(b, left, top, z0),
          projectWith(b, right, top, z0),
          projectWith(b, right, bottom, z0),
          projectWith(b, left, bottom, z0),
        ];
        if (corners.every(Boolean)) {
          previewGroup.append(svgEl('polygon', {
            points: ptsAttr(corners),
            fill: 'rgba(96, 165, 250, 0.25)',
            stroke: '#60a5fa',
            'stroke-width': '2',
            'stroke-dasharray': '6 4',
          }));
        }
      }
      svg.append(previewGroup);
    }

    // Active floor/elevation badge in top-left of 3D canvas
    const badgeText = `Floor ${activeFloor} · Elev ${activeElevFt} ft · Wall H ${defaultWallH} ft`;
    const badgeW = Math.max(210, badgeText.length * 6.8 + 20);
    svg.append(svgEl('rect', { x: 14, y: 14, width: badgeW, height: 26, rx: 8, fill: 'rgba(15, 23, 42, 0.78)', stroke: 'rgba(148, 163, 184, 0.35)', 'stroke-width': 1 }));
    svg.append(svgEl('text', { x: 24, y: 31, 'font-size': 11, 'font-weight': 700, fill: '#e2e8f0' }, [badgeText]));
  }

  function orbitBy(dYaw, dPitch) {
    camera.yaw += dYaw;
    camera.pitch = clamp(camera.pitch + dPitch, 0.12, 1.48);
    render();
  }

  function zoomBy(factor) {
    camera.distance = clamp(camera.distance * factor, 180, 3200);
    render();
  }

  function focusFloor(elevZ) {
    const state = getState();
    const wallH = (Number(state.defaultWallHeight) || DEFAULT_WALL_HEIGHT_FT) * UNITS_PER_FOOT;
    camera.target.z = (Number(elevZ) || 0) + wallH * 0.5;
    render();
  }

  function resetCamera(bounds, elevZ = 0) {
    if (bounds) {
      camera.target.x = (bounds.minX + bounds.maxX) / 2;
      camera.target.y = (bounds.minY + bounds.maxY) / 2;
    } else {
      camera.target.x = 480;
      camera.target.y = 310;
    }
    const state = getState();
    const wallH = (Number(state.defaultWallHeight) || DEFAULT_WALL_HEIGHT_FT) * UNITS_PER_FOOT;
    camera.target.z = (Number(elevZ) || 0) + wallH * 0.5;
    camera.yaw = 2.05;
    camera.pitch = 0.58;
    camera.distance = 980;
    render();
  }

  svg.addEventListener('contextmenu', (e) => { e.preventDefault(); });

  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const delta = clamp(event.deltaY || 0, -180, 180);
    zoomBy(Math.exp(delta * 0.0014));
  }, { passive: false });

  svg.addEventListener('pointerdown', (event) => {
    const state = getState();
    if (state.viewMode !== '3d') return;
    const isOrbitTrigger = event.button === 2 || event.button === 1 || state.spaceDown;
    const tool = state.tool;

    if (isOrbitTrigger) {
      event.preventDefault();
      orbitDrag = { clientX: event.clientX, clientY: event.clientY, yaw: camera.yaw, pitch: camera.pitch, moved: false };
      svg.setPointerCapture?.(event.pointerId);
      return;
    }

    if (event.button !== 0) return;

    if (tool === 'wall' || tool === 'wall-rect' || tool === 'room') {
      event.preventDefault();
      const activeFloor = Math.max(1, Number(state.currentFloor) || 1);
      const planeZ = getFloorElevationFt(activeFloor, state.floorElevations) * UNITS_PER_FOOT;
      const pt = clientToSvg(event.clientX, event.clientY);
      const hit = unprojectToPlane(pt.x, pt.y, planeZ);
      if (!hit) return;
      const snapped = callbacks.snapPoint ? callbacks.snapPoint({ x: hit.x, y: hit.y }, tool) : { x: hit.x, y: hit.y };
      drawPreview = { kind: tool, start: snapped, end: snapped, planeZ };
      svg.setPointerCapture?.(event.pointerId);
      render();
      return;
    }

    const itemEl = event.target && event.target.closest ? event.target.closest('[data-floorplan-item]') : null;
    if (tool === 'erase' && itemEl) {
      event.preventDefault();
      callbacks.eraseItem?.(itemEl.getAttribute('data-floorplan-item'));
      return;
    }

    if (tool === 'select') {
      if (itemEl) {
        event.preventDefault();
        callbacks.selectItem?.(itemEl.getAttribute('data-floorplan-item'), Boolean(event.shiftKey || event.ctrlKey || event.metaKey));
        return;
      }
      event.preventDefault();
      orbitDrag = { clientX: event.clientX, clientY: event.clientY, yaw: camera.yaw, pitch: camera.pitch, moved: false, deselectOnClick: true };
      svg.setPointerCapture?.(event.pointerId);
    }
  });

  svg.addEventListener('pointermove', (event) => {
    if (orbitDrag) {
      const dx = event.clientX - orbitDrag.clientX;
      const dy = event.clientY - orbitDrag.clientY;
      if (Math.hypot(dx, dy) > 3) orbitDrag.moved = true;
      camera.yaw = orbitDrag.yaw - dx * 0.008;
      camera.pitch = clamp(orbitDrag.pitch + dy * 0.008, 0.12, 1.48);
      render();
      return;
    }
    if (drawPreview) {
      const pt = clientToSvg(event.clientX, event.clientY);
      const hit = unprojectToPlane(pt.x, pt.y, drawPreview.planeZ);
      if (!hit) return;
      drawPreview.end = callbacks.snapPoint ? callbacks.snapPoint({ x: hit.x, y: hit.y }, drawPreview.kind) : { x: hit.x, y: hit.y };
      render();
    }
  });

  const endPointer = (event) => {
    if (event.pointerId !== undefined) svg.releasePointerCapture?.(event.pointerId);
    if (orbitDrag) {
      const shouldDeselect = orbitDrag.deselectOnClick && !orbitDrag.moved;
      orbitDrag = null;
      if (shouldDeselect) callbacks.clearSelection?.();
      return;
    }
    if (drawPreview) {
      const { kind, start, end } = drawPreview;
      drawPreview = null;
      callbacks.commit3dDraw?.(kind, start, end);
      render();
    }
  };

  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener('pointercancel', endPointer);

  return { render, orbitBy, zoomBy, resetCamera, focusFloor };
}
