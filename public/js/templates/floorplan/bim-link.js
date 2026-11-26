/* ============================================================
   floorplan/bim-link.js — Compass orientation, room ceilings,
   surface mounting defaults, and BIM <-> Knowledge Graph linking
   ============================================================ */

import { UNITS_PER_FOOT } from './symbols.js';

export const CEILING_STYLES = ['flat', 'vaulted', 'cathedral', 'tray', 'coffered', 'dropped', 'exposed'];
export const MOUNT_SURFACES = ['floor', 'wall', 'ceiling'];
export const DEFAULT_CEILING_HEIGHT_FT = 9;
export const DEFAULT_ROOM_SUGGESTIONS = [
  'Kitchen',
  'Living Room',
  'Sitting Room',
  'Dining Room',
  'Master Bedroom',
  'Bedroom',
  'Office',
  'Media Room',
  'Bathroom',
  'Foyer',
  'Garage',
  'Laundry',
  'Hallway',
  'Sunroom',
];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function slugifyId(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/* ---------- Compass & Cardinal Orientation ---------- */

/** Normalize north angle in degrees [0, 360).
 * 0° = Top edge of canvas (-Y) faces true North.
 * 90° = Right edge (+X) faces true North.
 * 180° = Bottom edge (+Y) faces true North.
 * 270° = Left edge (-X) faces true North.
 */
export function normalizeNorthAngle(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return round2(((n % 360) + 360) % 360);
}

const CARDINAL_DIRS = [
  { abbr: 'N', label: 'North' },
  { abbr: 'NE', label: 'Northeast' },
  { abbr: 'E', label: 'East' },
  { abbr: 'SE', label: 'Southeast' },
  { abbr: 'S', label: 'South' },
  { abbr: 'SW', label: 'Southwest' },
  { abbr: 'W', label: 'West' },
  { abbr: 'NW', label: 'Northwest' },
];

/** Convert a canvas vector (dx, dy) and canvas northAngle into a cardinal facing. */
export function vectorToCardinal(dx, dy, northAngle = 0) {
  const n = normalizeNorthAngle(northAngle);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6)) {
    return { bearingDeg: n, cardinal: 'N', label: 'North' };
  }
  // Canvas angle clockwise from Up (0, -1): atan2(dx, -dy) -> 0 at top, 90 at right, 180 at bottom, 270 at left
  const canvasAzimuth = (((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360;
  // Bearing relative to North axis (since northAngle points to canvas North)
  const bearingDeg = round2(((canvasAzimuth - n) % 360 + 360) % 360);
  const octant = Math.round(bearingDeg / 45) % 8;
  const entry = CARDINAL_DIRS[octant];
  return { bearingDeg, cardinal: entry.abbr, label: entry.label };
}

export function canvasEdgeCardinals(northAngle = 0) {
  return {
    top: vectorToCardinal(0, -1, northAngle).cardinal,
    right: vectorToCardinal(1, 0, northAngle).cardinal,
    bottom: vectorToCardinal(0, 1, northAngle).cardinal,
    left: vectorToCardinal(-1, 0, northAngle).cardinal,
  };
}

function getRoomBoxLocal(room) {
  const w = Math.max(40, Number(room.width) || 120);
  const h = Math.max(34, Number(room.height) || 80);
  return {
    left: Number(room.x) || 0,
    top: Number(room.y) || 0,
    right: (Number(room.x) || 0) + w,
    bottom: (Number(room.y) || 0) + h,
    width: w,
    height: h,
    cx: (Number(room.x) || 0) + w / 2,
    cy: (Number(room.y) || 0) + h / 2,
  };
}

/** Outward cardinal facing for a wall item on a floor. */
export function wallFacingDirection(wall, roomsOnFloor = [], northAngle = 0) {
  const x1 = Number(wall.x) || 0;
  const y1 = Number(wall.y) || 0;
  const x2 = typeof wall.x2 === 'number' ? wall.x2 : x1 + (Number(wall.width) || Number(wall.length) || 120);
  const y2 = typeof wall.y2 === 'number' ? wall.y2 : y1 + (Number(wall.height) || 0);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  let nx = dy / len;
  let ny = -dx / len;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;

  // Point normal away from closest adjacent room center when attached to a room
  let bestRoom = null;
  let bestDist = Infinity;
  for (const r of roomsOnFloor) {
    if (!r) continue;
    const rb = getRoomBoxLocal(r);
    const tol = 14;
    if (mx >= rb.left - tol && mx <= rb.right + tol && my >= rb.top - tol && my <= rb.bottom + tol) {
      const d = Math.hypot(mx - rb.cx, my - rb.cy);
      if (d < bestDist) {
        bestDist = d;
        bestRoom = rb;
      }
    }
  }
  if (bestRoom) {
    const outX = mx - bestRoom.cx;
    const outY = my - bestRoom.cy;
    if ((nx * outX) + (ny * outY) < 0) {
      nx = -nx;
      ny = -ny;
    }
  }
  return vectorToCardinal(nx, ny, northAngle);
}

/** Cardinal facing perpendicular to an opening (door or window). */
export function openingFacingDirection(opening, roomsOnFloor = [], northAngle = 0) {
  const rad = ((Number(opening.angle) || 0) * Math.PI) / 180;
  // Wall runs along (cos, sin); outward normal starts at (sin, -cos) or away from closest room
  let nx = Math.sin(rad);
  let ny = -Math.cos(rad);
  const ox = Number(opening.x) || 0;
  const oy = Number(opening.y) || 0;
  let bestRoom = null;
  let bestDist = Infinity;
  for (const r of roomsOnFloor) {
    if (!r) continue;
    const rb = getRoomBoxLocal(r);
    const tol = 16;
    if (ox >= rb.left - tol && ox <= rb.right + tol && oy >= rb.top - tol && oy <= rb.bottom + tol) {
      const d = Math.hypot(ox - rb.cx, oy - rb.cy);
      if (d < bestDist) {
        bestDist = d;
        bestRoom = rb;
      }
    }
  }
  if (bestRoom) {
    const outX = ox - bestRoom.cx;
    const outY = oy - bestRoom.cy;
    if ((nx * outX) + (ny * outY) < 0) {
      nx = -nx;
      ny = -ny;
    }
  }
  return vectorToCardinal(nx, ny, northAngle);
}

/** Determine which exterior cardinal directions a room faces (edges not bordered by another room). */
export function roomCardinalFacings(room, roomsOnFloor = [], northAngle = 0) {
  if (!room) return [];
  const box = getRoomBoxLocal(room);
  const tol = 16;
  const others = (roomsOnFloor || []).filter(r => r && String(r.id) !== String(room.id)).map(getRoomBoxLocal);

  const overlapSpan = (a1, a2, b1, b2) => Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));
  const hasNeighborOn = (edge) => others.some((ob) => {
    if (edge === 'top') return Math.abs(ob.bottom - box.top) <= tol && overlapSpan(box.left, box.right, ob.left, ob.right) >= 16;
    if (edge === 'bottom') return Math.abs(ob.top - box.bottom) <= tol && overlapSpan(box.left, box.right, ob.left, ob.right) >= 16;
    if (edge === 'left') return Math.abs(ob.right - box.left) <= tol && overlapSpan(box.top, box.bottom, ob.top, ob.bottom) >= 16;
    if (edge === 'right') return Math.abs(ob.left - box.right) <= tol && overlapSpan(box.top, box.bottom, ob.top, ob.bottom) >= 16;
    return false;
  });

  const dirs = [];
  if (!hasNeighborOn('top')) dirs.push(vectorToCardinal(0, -1, northAngle).label);
  if (!hasNeighborOn('right')) dirs.push(vectorToCardinal(1, 0, northAngle).label);
  if (!hasNeighborOn('bottom')) dirs.push(vectorToCardinal(0, 1, northAngle).label);
  if (!hasNeighborOn('left')) dirs.push(vectorToCardinal(-1, 0, northAngle).label);
  return Array.from(new Set(dirs));
}

/* ---------- Ceilings, Mounting Surfaces & Room Containment ---------- */

export function getRoomCeilingHeightFt(room, defaultWallHeight = DEFAULT_CEILING_HEIGHT_FT) {
  const fallback = clamp(Number(defaultWallHeight) || DEFAULT_CEILING_HEIGHT_FT, 4, 40);
  if (room && Number.isFinite(Number(room.ceilingHeight)) && Number(room.ceilingHeight) > 0) {
    return clamp(round2(room.ceilingHeight), 4, 40);
  }
  return round2(fallback);
}

export function getRoomCeilingStyle(room) {
  const s = String(room?.ceilingStyle || 'flat').trim().toLowerCase();
  return CEILING_STYLES.includes(s) ? s : 'flat';
}

export function defaultMountForSymbol(symbolKey, kind = '', labelText = '') {
  const key = String(symbolKey || '').trim().toLowerCase();
  const low = `${key} ${kind} ${labelText}`.toLowerCase();

  // Ceiling-mounted fixtures
  if (
    ['light-ceiling', 'light-recessed', 'pendant-light', 'chandelier', 'ceiling-fan', 'smoke-detector', 'strip-light'].includes(key)
    || /\b(ceiling\s*(light|fan|fixture)|recessed|can\s*light|pendant|chandelier|smoke\s*(detector|alarm)|strip\s*light)\b/.test(low)
  ) {
    const isDrop = ['pendant-light', 'chandelier', 'ceiling-fan'].includes(key) || /pendant|chandelier|fan/.test(low);
    const bimCategory = (key === 'ceiling-fan' || /fan/.test(low))
      ? 'IfcFan'
      : (key === 'smoke-detector' || /smoke/.test(low))
        ? 'IfcAlarm'
        : 'IfcLightFixture';
    return {
      mountSurface: 'ceiling',
      elevationFt: isDrop ? 7.5 : 8.8,
      heightFt: isDrop ? 1.5 : 0.35,
      bimCategory,
    };
  }

  // Wall-mounted electrical, media, sensors & cabinetry
  if (
    ['outlet', 'outlet-gfci', 'outlet-quad', 'smart-plug'].includes(key)
    || /\b(outlet|gfci|receptacle|socket|smart\s*plug)\b/.test(low)
  ) {
    return { mountSurface: 'wall', elevationFt: 1.5, heightFt: 0.4, bimCategory: 'IfcOutlet' };
  }
  if (key === 'tv-outlet' || /tv\s*\/\s*data|data\s*jack|coax/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 1.5, heightFt: 0.4, bimCategory: 'IfcCommunicationsAppliance' };
  }
  if (['switch', 'switch-3way', 'dimmer'].includes(key) || /\b(switch|dimmer|3-way)\b/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 4.0, heightFt: 0.4, bimCategory: 'IfcSwitchingDevice' };
  }
  if (key === 'thermostat' || /thermostat/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 5.0, heightFt: 0.5, bimCategory: 'IfcSensor' };
  }
  if (key === 'wall-sconce' || /sconce/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 6.0, heightFt: 1.0, bimCategory: 'IfcLightFixture' };
  }
  if (key === 'tv' || /\b(tv|television|display)\b/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 4.0, heightFt: 2.8, bimCategory: 'IfcAudioVisualAppliance' };
  }
  if (key === 'camera' || /\bcamera\b/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 7.5, heightFt: 0.6, bimCategory: 'IfcSensor' };
  }
  if (key === 'motion-sensor' || /\b(motion|pir|sensor)\b/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 6.5, heightFt: 0.4, bimCategory: 'IfcSensor' };
  }
  if (key === 'electrical-panel' || /panel|breaker/.test(low)) {
    return { mountSurface: 'wall', elevationFt: 4.5, heightFt: 2.5, bimCategory: 'IfcElectricDistributionBoard' };
  }
  if (key === 'mirror' || key === 'cabinet') {
    return { mountSurface: 'wall', elevationFt: 4.5, heightFt: 2.5, bimCategory: 'IfcFurnishingElement' };
  }

  // Floor / desk-mounted lamps, computers, cluster hardware & furniture
  if (key === 'floor-lamp' || /floor\s*lamp/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 0, heightFt: 5.5, bimCategory: 'IfcLightFixture' };
  }
  if (key === 'lamp' || key === 'table-lamp' || /\blamp\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.2, heightFt: 1.6, bimCategory: 'IfcLightFixture' };
  }
  if (key === 'computer' || key === 'workstation' || /\b(computer|pc|desktop|workstation)\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.5, heightFt: 1.8, bimCategory: 'IfcCommunicationsAppliance' };
  }
  if (key === 'monitor' || /\bmonitor\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.6, heightFt: 1.5, bimCategory: 'IfcAudioVisualAppliance' };
  }
  if (key === 'laptop' || /\blaptop\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.5, heightFt: 0.9, bimCategory: 'IfcCommunicationsAppliance' };
  }
  if (key === 'cluster-node' || /\b(cluster|server|node|pi3b|android)\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.5, heightFt: 1.5, bimCategory: 'IfcCommunicationsAppliance' };
  }
  if (key === 'router' || /\b(router|mesh|ap|switch)\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.5, heightFt: 0.6, bimCategory: 'IfcCommunicationsAppliance' };
  }
  if (key === 'smart-speaker' || /\b(speaker|nest|home\s*mini|echo|google\s*home)\b/.test(low)) {
    return { mountSurface: 'floor', elevationFt: 2.5, heightFt: 0.7, bimCategory: 'IfcAudioVisualAppliance' };
  }
  if (key === 'floor-outlet') {
    return { mountSurface: 'floor', elevationFt: 0, heightFt: 0.2, bimCategory: 'IfcOutlet' };
  }
  if (String(kind).toLowerCase() === 'plumbing') {
    return { mountSurface: 'floor', elevationFt: 0, heightFt: 2.8, bimCategory: 'IfcSanitaryTerminal' };
  }
  if (String(kind).toLowerCase() === 'electrical') {
    return { mountSurface: 'wall', elevationFt: 4.0, heightFt: 0.5, bimCategory: 'IfcDistributionControlElement' };
  }
  return { mountSurface: 'floor', elevationFt: 0, heightFt: 2.5, bimCategory: 'IfcFurnishingElement' };
}

export function resolveContainingRoom(item, items = []) {
  if (!item) return null;
  const floor = Math.max(1, Number(item.floor) || 1);
  const ix = Number(item.x);
  const iy = Number(item.y);
  if (!Number.isFinite(ix) || !Number.isFinite(iy)) return null;

  const rooms = (items || []).filter((it) => {
    if (!it || (it.kind || '').toLowerCase() !== 'room') return false;
    return Math.max(1, Number(it.floor) || 1) === floor;
  });

  // 1. Strict point-in-room check (prefer smallest containing room in case of nested zones)
  let best = null;
  let bestArea = Infinity;
  for (const r of rooms) {
    const b = getRoomBoxLocal(r);
    if (ix >= b.left && ix <= b.right && iy >= b.top && iy <= b.bottom) {
      const area = b.width * b.height;
      if (area < bestArea) {
        bestArea = area;
        best = r;
      }
    }
  }
  if (!best) {
    // 2. Margin check (within 12 units of perimeter for wall-mounted items)
    let bestDist = Infinity;
    for (const r of rooms) {
      const b = getRoomBoxLocal(r);
      const tol = 12;
      if (ix >= b.left - tol && ix <= b.right + tol && iy >= b.top - tol && iy <= b.bottom + tol) {
        const d = Math.hypot(ix - b.cx, iy - b.cy);
        if (d < bestDist) {
          bestDist = d;
          best = r;
        }
      }
    }
  }
  if (!best) return null;
  const roomSlug = best.kgNodeId
    ? String(best.kgNodeId).replace(/^room:/, '')
    : (best.roomId || slugifyId(best.label || best.id));
  return {
    room: best,
    roomItemId: String(best.id),
    roomId: roomSlug,
    roomLabel: String(best.label || '').trim() || roomSlug || 'Room',
    ceilingHeightFt: getRoomCeilingHeightFt(best),
  };
}

export function getItemElevationFt(item, items = [], defaultWallHeight = DEFAULT_CEILING_HEIGHT_FT) {
  const def = defaultMountForSymbol(item?.symbolKey, item?.kind, `${item?.label || ''} ${item?.type || ''}`);
  const mount = MOUNT_SURFACES.includes(String(item?.mountSurface || '').toLowerCase())
    ? String(item.mountSurface).toLowerCase()
    : def.mountSurface;
  if (Number.isFinite(Number(item?.elevationFt)) && item.elevationFt !== '' && item.elevationFt !== null) {
    return clamp(round2(item.elevationFt), 0, 40);
  }
  if (mount === 'ceiling') {
    const roomInfo = resolveContainingRoom(item, items);
    const ch = roomInfo
      ? getRoomCeilingHeightFt(roomInfo.room, defaultWallHeight)
      : clamp(Number(defaultWallHeight) || DEFAULT_CEILING_HEIGHT_FT, 4, 40);
    const drop = Math.min(2.5, Math.max(0.2, Number(item?.heightFt) || def.heightFt || 0.35));
    return clamp(round2(ch - drop), 1, 40);
  }
  return round2(def.elevationFt);
}

/* ---------- Knowledge Graph Entity Matching & BIM Seed Builder ---------- */

export function matchKgNodeForItem(item, kgNodes = [], containingRoom = null) {
  if (!item || !Array.isArray(kgNodes) || !kgNodes.length) return null;
  const kind = String(item.kind || '').toLowerCase();

  if (item.kgNodeId) {
    const exact = kgNodes.find(n => n && n.id === item.kgNodeId);
    if (exact) return { node: exact, confidence: 1, reason: 'Explicit KG link' };
  }

  if (kind === 'room') {
    const roomNodes = kgNodes.filter(n => n && n.type === 'room');
    const lblSlug = slugifyId(item.label || '');
    const roomSlug = slugifyId(item.roomId || '');
    for (const r of roomNodes) {
      const rIdSlug = slugifyId(r.attrs?.roomId || r.id.replace(/^room:/, ''));
      const aliases = [r.label, r.attrs?.roomId, ...(r.aliases || [])].filter(Boolean).map(slugifyId);
      if ((lblSlug && aliases.includes(lblSlug)) || (roomSlug && (rIdSlug === roomSlug || aliases.includes(roomSlug)))) {
        return { node: r, confidence: 0.96, reason: `Matched room '${r.label}'` };
      }
    }
    return null;
  }

  // Non-room assets match device, host, media_target, device_group
  const candidateTypes = new Set(['device', 'host', 'media_target', 'device_group', 'bim_asset']);
  const candidates = kgNodes.filter(n => n && candidateTypes.has(n.type));

  if (item.deviceRef && item.deviceRef.id) {
    const refSlug = slugifyId(item.deviceRef.id);
    const hit = candidates.find(n => slugifyId(n.label) === refSlug || slugifyId(n.id.split(':').slice(1).join(':')) === refSlug);
    if (hit) return { node: hit, confidence: 0.98, reason: `deviceRef '${item.deviceRef.id}'` };
  }

  const labelRaw = String(item.label || '').trim();
  const labelSlug = slugifyId(labelRaw);
  if (!labelSlug || /^(door|window|wall|room|fixture|item|outlet|switch|lamp)$/i.test(labelRaw)) {
    return null;
  }

  // Exact name / alias / suffix match
  for (const n of candidates) {
    const idTail = slugifyId(n.id.split(':').slice(1).join(':'));
    const names = [n.label, ...(n.aliases || [])].filter(Boolean).map(slugifyId);
    if (idTail === labelSlug || names.includes(labelSlug)) {
      return { node: n, confidence: 0.94, reason: `Exact name match '${n.label}'` };
    }
  }

  // Token overlap + same-room affinity bonus
  const tokens = labelSlug.split('_').filter(t => t.length >= 3);
  if (!tokens.length) return null;
  const targetRoomId = containingRoom?.roomId || slugifyId(item.roomId || '');
  let best = null;
  let bestScore = 0;
  for (const n of candidates) {
    const hay = slugifyId([n.id, n.label, ...(n.aliases || [])].filter(Boolean).join(' '));
    const hits = tokens.filter(t => hay.includes(t)).length;
    if (!hits) continue;
    let score = hits / Math.max(tokens.length, 2);
    if (targetRoomId && slugifyId(n.attrs?.roomId || '') === targetRoomId) score += 0.25;
    if (score > bestScore && score >= 0.7) {
      bestScore = score;
      best = n;
    }
  }
  return best ? { node: best, confidence: round2(Math.min(0.9, bestScore)), reason: `Token match (${best.label})` } : null;
}

export function buildBimSeedGraph(state, { sheetId = '', sheetTitle = '', kgNodes = [] } = {}) {
  const items = Array.isArray(state?.items) ? state.items : [];
  const northAngle = normalizeNorthAngle(state?.northAngle || 0);
  const defaultWallHeightFt = clamp(Number(state?.defaultWallHeight) || DEFAULT_CEILING_HEIGHT_FT, 1, 40);
  const floorElevations = state?.floorElevations || { 1: 0 };

  const floorsSet = new Set([1]);
  items.forEach(it => floorsSet.add(Math.max(1, Number(it.floor) || 1)));
  const floors = [...floorsSet].sort((a, b) => a - b).map(fl => ({
    floor: fl,
    elevationFt: Number.isFinite(Number(floorElevations[fl])) ? Number(floorElevations[fl]) : (fl - 1) * 10,
    defaultCeilingHeightFt: defaultWallHeightFt,
  }));

  const rooms = [];
  const walls = [];
  const openings = [];
  const assets = [];
  const links = [];

  const roomsByFloor = new Map();
  items.forEach((it) => {
    if ((it.kind || '').toLowerCase() !== 'room') return;
    const fl = Math.max(1, Number(it.floor) || 1);
    if (!roomsByFloor.has(fl)) roomsByFloor.set(fl, []);
    roomsByFloor.get(fl).push(it);
  });

  for (const it of items) {
    if (!it) continue;
    const fl = Math.max(1, Number(it.floor) || 1);
    const floorRooms = roomsByFloor.get(fl) || [];
    const kind = String(it.kind || '').toLowerCase();
    const text = `${it.type || ''} ${it.label || ''}`.toLowerCase();

    if (kind === 'room') {
      const wFt = round2(Math.max(60, Number(it.width) || 120) / UNITS_PER_FOOT);
      const hFt = round2(Math.max(40, Number(it.height) || 80) / UNITS_PER_FOOT);
      const facings = roomCardinalFacings(it, floorRooms, northAngle);
      const kgMatch = matchKgNodeForItem(it, kgNodes);
      const ceilingHeightFt = getRoomCeilingHeightFt(it, defaultWallHeightFt);
      const ceilingStyle = getRoomCeilingStyle(it);
      const roomSlug = it.kgNodeId
        ? String(it.kgNodeId).replace(/^room:/, '')
        : (kgMatch?.node?.attrs?.roomId || slugifyId(it.label || it.id));
      rooms.push({
        id: String(it.id),
        floor: fl,
        label: String(it.label || '').trim() || 'Room',
        roomId: roomSlug,
        kgNodeId: it.kgNodeId || kgMatch?.node?.id || (roomSlug ? `room:${roomSlug}` : null),
        xFt: round2((Number(it.x) || 0) / UNITS_PER_FOOT),
        yFt: round2((Number(it.y) || 0) / UNITS_PER_FOOT),
        widthFt: wFt,
        heightFt: hFt,
        areaSqFt: Math.round(wFt * hFt),
        ceilingHeightFt,
        ceilingStyle,
        ceilingMaterial: it.ceilingMaterial || 'drywall',
        exteriorFacings: facings,
      });
      if (it.kgNodeId || kgMatch?.node?.id) {
        links.push({
          fromItemId: String(it.id),
          toKgNodeId: it.kgNodeId || kgMatch.node.id,
          relation: 'MAPS_TO_ROOM',
          confidence: it.kgNodeId ? 1 : kgMatch.confidence,
        });
      }
    } else if (kind === 'wall') {
      const facing = wallFacingDirection(it, floorRooms, northAngle);
      walls.push({
        id: String(it.id),
        floor: fl,
        x1Ft: round2((Number(it.x) || 0) / UNITS_PER_FOOT),
        y1Ft: round2((Number(it.y) || 0) / UNITS_PER_FOOT),
        x2Ft: round2(((typeof it.x2 === 'number' ? it.x2 : (Number(it.x) || 0) + (Number(it.width) || 120))) / UNITS_PER_FOOT),
        y2Ft: round2(((typeof it.y2 === 'number' ? it.y2 : (Number(it.y) || 0) + (Number(it.height) || 0))) / UNITS_PER_FOOT),
        heightFt: clamp(Number(it.wallHeight) || defaultWallHeightFt, 1, 40),
        facing: facing.label,
        bearingDeg: facing.bearingDeg,
      });
    } else if (text.includes('door') || text.includes('window')) {
      const facing = openingFacingDirection(it, floorRooms, northAngle);
      openings.push({
        id: String(it.id),
        floor: fl,
        subtype: text.includes('door') ? 'door' : 'window',
        widthFt: round2(Math.max(10, Number(it.width) || 24) / UNITS_PER_FOOT),
        lengthFt: round2(Number(it.openingLength) || 0.5),
        heightFt: round2(Number(it.openingHeight) || (text.includes('door') ? 7 : 4)),
        sillFt: round2(Number.isFinite(Number(it.sillHeight)) ? Number(it.sillHeight) : (text.includes('door') ? 0 : 3)),
        facing: facing.label,
        bearingDeg: facing.bearingDeg,
      });
    } else if (kind === 'fixture' || kind === 'electrical' || kind === 'plumbing') {
      const def = defaultMountForSymbol(it.symbolKey, kind, `${it.label || ''} ${it.type || ''}`);
      const roomInfo = resolveContainingRoom(it, items);
      const mountSurface = MOUNT_SURFACES.includes(String(it.mountSurface || '').toLowerCase())
        ? String(it.mountSurface).toLowerCase()
        : def.mountSurface;
      const elevationFt = getItemElevationFt(it, items, defaultWallHeightFt);
      const heightFt = Number.isFinite(Number(it.heightFt)) && Number(it.heightFt) > 0 ? round2(it.heightFt) : def.heightFt;
      const kgMatch = matchKgNodeForItem(it, kgNodes, roomInfo);
      const targetKgId = it.kgNodeId || kgMatch?.node?.id || null;
      assets.push({
        id: String(it.id),
        floor: fl,
        kind,
        type: String(it.type || it.symbolKey || kind),
        symbolKey: it.symbolKey || null,
        label: String(it.label || it.type || kind),
        bimCategory: it.bimCategory || def.bimCategory,
        mountSurface,
        elevationFt,
        heightFt,
        xFt: round2((Number(it.x) || 0) / UNITS_PER_FOOT),
        yFt: round2((Number(it.y) || 0) / UNITS_PER_FOOT),
        roomItemId: roomInfo?.roomItemId || null,
        roomId: it.roomId || roomInfo?.roomId || null,
        roomLabel: roomInfo?.roomLabel || null,
        kgNodeId: targetKgId,
        deviceRef: it.deviceRef || null,
      });
      if (targetKgId) {
        links.push({
          fromItemId: String(it.id),
          toKgNodeId: targetKgId,
          relation: 'REPRESENTS_ENTITY',
          roomId: it.roomId || roomInfo?.roomId || null,
          mountSurface,
          confidence: it.kgNodeId ? 1 : kgMatch.confidence,
        });
      }
    }
  }

  return {
    schema: 'waymark.bim-seed',
    version: 1,
    exportedAt: new Date().toISOString(),
    spreadsheetId: sheetId || null,
    sheetTitle: sheetTitle || null,
    orientation: {
      northAngle,
      edges: canvasEdgeCardinals(northAngle),
    },
    floors,
    rooms,
    walls,
    openings,
    assets,
    links,
    diagnostics: {
      roomCount: rooms.length,
      labeledRoomCount: rooms.filter(r => r.label && !/^room$/i.test(r.label)).length,
      ceilingFixtureCount: assets.filter(a => a.mountSurface === 'ceiling').length,
      wallMountedCount: assets.filter(a => a.mountSurface === 'wall').length,
      linkedKgCount: links.length,
    },
  };
}

/* ---------- Cluster API Integration (Same-Origin When Hosted) ---------- */

export async function fetchClusterBimContext({ timeoutMs = 2500 } = {}) {
  try {
    if (typeof fetch !== 'function' || typeof window === 'undefined') {
      return { connected: false, nodes: [], rooms: [], bim: null };
    }
    const kgRes = await fetch('/knowledge-graph/api/graph', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!kgRes.ok) return { connected: false, nodes: [], rooms: [], bim: null };
    const kgData = await kgRes.json();
    const nodes = Array.isArray(kgData?.nodes) ? kgData.nodes : [];
    const rooms = nodes.filter(n => n && n.type === 'room');
    let bim = null;
    try {
      const bimRes = await fetch('/home-hub/api/bim', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
      });
      if (bimRes.ok) {
        const bimJson = await bimRes.json();
        bim = bimJson?.bim || null;
      }
    } catch {}
    return {
      connected: true,
      nodes,
      rooms,
      bim,
      summary: kgData?.summary || null,
    };
  } catch {
    return { connected: false, nodes: [], rooms: [], bim: null };
  }
}

export async function syncFloorplanToCluster({ payload, sheetId = '', sheetTitle = '', timeoutMs = 6000 } = {}) {
  const signal = AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined;
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const fpBody = {
    ...(payload || {}),
    spreadsheetId: sheetId || payload?.spreadsheetId || undefined,
    sheetTitle: sheetTitle || payload?.sheetTitle || undefined,
  };

  const fpRes = await fetch('/home-hub/api/floorplan', {
    method: 'POST',
    headers,
    body: JSON.stringify(fpBody),
    signal,
  });
  if (!fpRes.ok) throw new Error(`Home Hub floorplan save failed (${fpRes.status})`);
  const fpJson = await fpRes.json();

  const bimRes = await fetch('/home-hub/api/bim/import-waymark', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      spreadsheetId: sheetId || 'waymark-floorplan',
      sheetTitle: sheetTitle || 'Waymark Floor Plan',
      floorplan: fpBody,
      mergeMode: 'merge',
    }),
    signal,
  });
  if (!bimRes.ok) throw new Error(`Home Hub BIM import failed (${bimRes.status})`);
  const bimJson = await bimRes.json();

  let kgSyncJson = null;
  try {
    const kgRes = await fetch('/knowledge-graph/api/sync', {
      method: 'POST',
      headers,
      body: JSON.stringify({ live: true }),
      signal,
    });
    if (kgRes.ok) kgSyncJson = await kgRes.json();
  } catch {}

  return {
    ok: true,
    floorplan: fpJson?.floorplan || null,
    bim: bimJson?.bim || null,
    knowledgeGraph: kgSyncJson || null,
  };
}
