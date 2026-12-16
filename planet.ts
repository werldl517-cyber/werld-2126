import * as THREE from 'three';

export interface PlanetController {
  night(value: boolean): void;
  reset(): void;
  spin(value: boolean): void;
}

type ColorInput = THREE.ColorRepresentation;
type FaceColorFn = (face: number, centroid: THREE.Vector3, out: THREE.Color) => void;
type PartColor = ColorInput | FaceColorFn;

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const R = 5;
const LAND_EPS = 0.015;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const FACE_HINT = new THREE.Vector3(0.1, -0.86, 0.5);

/* -------------------------------------------------------------------------- */
/*  Deterministic random + noise                                               */
/* -------------------------------------------------------------------------- */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gRand = mulberry32(0x51f15e);
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (a: number, b: number, lambda: number, dt: number): number =>
  a + (b - a) * (1 - Math.exp(-lambda * dt));
const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash3(ix: number, iy: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);
  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;
  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;
  return nxy0 + (nxy1 - nxy0) * uz;
}

function fbm(x: number, y: number, z: number, oct = 3): number {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise3(x * freq + i * 7.13, y * freq - i * 3.7, z * freq + i * 1.9);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

function fbmPoint(p: THREE.Vector3, freq: number, ox: number, oy: number, oz: number, oct = 3): number {
  return fbm(p.x * freq + ox, p.y * freq + oy, p.z * freq + oz, oct);
}

/* -------------------------------------------------------------------------- */
/*  Land layout                                                               */
/* -------------------------------------------------------------------------- */

function frontDir(x: number, y: number): THREE.Vector3 {
  const rr = x * x + y * y;
  const z = Math.sqrt(Math.max(0.0025, 1 - rr));
  return new THREE.Vector3(x, y, z).normalize();
}

function sphereDir(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z).normalize();
}

interface Blob {
  c: THREE.Vector3;
  r: number;
}

interface Peak {
  c: THREE.Vector3;
  rad: number;
  amp: number;
  pow: number;
}

const LAND_BLOBS: Blob[] = [];
const addBlob = (x: number, y: number, deg: number, z?: number): void => {
  LAND_BLOBS.push({ c: z === undefined ? frontDir(x, y) : sphereDir(x, y, z), r: deg * DEG });
};

// The large western continent — snow range, forests, village peninsula and the Elder Tree cape.
addBlob(-0.52, 0.23, 27);
addBlob(-0.31, 0.43, 18);
addBlob(-0.63, -0.12, 19);
addBlob(-0.24, 0.035, 14.5);
addBlob(-0.48, -0.41, 16);
addBlob(-0.71, 0.37, 11);
addBlob(-0.36, -0.2, 12);
addBlob(-0.12, 0.27, 9);
// Lighthouse island (front right).
addBlob(0.5, -0.19, 12.5);
addBlob(0.61, -0.05, 7.5);
addBlob(0.58, -0.33, 7);
addBlob(0.4, -0.3, 6);
// Observatory island (upper right).
addBlob(0.27, 0.49, 12);
addBlob(0.42, 0.38, 8.5);
addBlob(0.16, 0.56, 6.5);
// Archipelago islets.
addBlob(-0.25, 0.66, 6.5);
addBlob(0.08, 0.69, 5.2);
addBlob(0.08, -0.68, 8);
addBlob(-0.1, -0.78, 4.2);
addBlob(0.36, -0.65, 5);
addBlob(-0.78, -0.08, 5.2);
addBlob(-0.09, -0.53, 3.3);
addBlob(0.78, 0.2, 4.5);
// Back side of the little world so it stays rich when dragged around.
for (const [x, y, z, deg] of [
  [-0.55, 0.05, -0.83, 28],
  [0.45, 0.25, -0.85, 26],
  [0.25, -0.55, -0.8, 18],
  [0.7, 0.2, -0.68, 14],
  [-0.2, 0.65, -0.73, 16],
  [-0.5, -0.55, -0.67, 15],
  [0.0, -0.25, -0.97, 22],
]) {
  addBlob(x, y, deg, z);
}

const PEAKS: Peak[] = [];
const addPeak = (x: number, y: number, deg: number, amp: number, pow = 1.55, z?: number): void => {
  PEAKS.push({ c: z === undefined ? frontDir(x, y) : sphereDir(x, y, z), rad: deg * DEG, amp, pow });
};
// Snow mountains on the main continent.
addPeak(-0.31, 0.44, 17, 0.62, 1.6);
addPeak(-0.5, 0.31, 14, 0.46, 1.55);
addPeak(-0.19, 0.5, 12.5, 0.4, 1.6);
addPeak(-0.59, 0.1, 13, 0.26, 1.5);
addPeak(-0.42, 0.2, 10, 0.15, 1.4);
// Gentle knolls under the landmarks.
addPeak(-0.48, -0.41, 9, 0.11, 2.0);
addPeak(-0.24, 0.02, 9, 0.045, 2.0);
addPeak(0.27, 0.49, 12, 0.12, 2.2);
addPeak(0.4, 0.43, 8, 0.08, 1.8);
addPeak(0.5, -0.19, 9, 0.075, 2.0);
addPeak(0.08, -0.68, 7.5, 0.15, 1.7);
addPeak(-0.25, 0.66, 6, 0.09, 1.8);
addPeak(0.36, -0.65, 4.5, 0.09, 1.7);
// Back-side highlands.
addPeak(-0.55, 0.05, 15, 0.45, 1.6, -0.83);
addPeak(0.45, 0.25, 14, 0.5, 1.6, -0.85);
addPeak(0.25, -0.55, 10, 0.3, 1.6, -0.8);

function landField(p: THREE.Vector3): number {
  let best = -9;
  for (const b of LAND_BLOBS) {
    const dot = clamp(p.x * b.c.x + p.y * b.c.y + p.z * b.c.z, -1, 1);
    const s = 1 - Math.acos(dot) / b.r;
    if (s > best) best = s;
  }
  const n1 = fbm(p.x * 2.9 + 7.3, p.y * 2.9 - 2.1, p.z * 2.9 + 1.7, 3);
  const n2 = fbm(p.x * 7.5 - 3.2, p.y * 7.5 + 5.1, p.z * 7.5 - 1.4, 2);
  return best + 0.135 * n1 + 0.045 * n2;
}

function landHeight(p: THREE.Vector3, field?: number): number {
  const v = field ?? landField(p);
  const interior = smoothstep(0, 0.22, v);
  const mask = 0.18 + 0.82 * interior;
  let h = 0.135 + 0.14 * smoothstep(0, 0.26, v);
  h += (0.06 * fbm(p.x * 5.2 - 1.3, p.y * 5.2 + 2.7, p.z * 5.2 + 4.2, 3) + 0.03) * smoothstep(0.03, 0.25, v);
  for (const pk of PEAKS) {
    const dot = clamp(p.x * pk.c.x + p.y * pk.c.y + p.z * pk.c.z, -1, 1);
    const t = clamp(1 - Math.acos(dot) / pk.rad, 0, 1);
    if (t > 0) h += pk.amp * Math.pow(t, pk.pow) * mask;
  }
  return Math.max(h, 0.125);
}

/* -------------------------------------------------------------------------- */
/*  Small geometry + colour helpers                                           */
/* -------------------------------------------------------------------------- */

const C = (hex: ColorInput): THREE.Color => new THREE.Color(hex);
const palette = (list: string[]): THREE.Color[] => list.map((hex) => new THREE.Color(hex));
const pickPalette = (pal: THREE.Color[], r: number): THREE.Color =>
  pal[Math.min(pal.length - 1, Math.max(0, Math.floor(r * pal.length)))];

const GRASS_PALETTE = palette([
  '#4b983d', '#56a540', '#60ad43', '#6bb846', '#77c24a', '#83cc4f', '#8fd355', '#9edb5c', '#b1e166',
]);
const TERRAIN_ROCK_PALETTE = palette(['#b49c81', '#9f8973', '#c2a988', '#8c7b6c', '#ad9884', '#cbb391']);
const SNOW_PALETTE = palette(['#fffdf4', '#eff7f4', '#fbf4e3', '#e1eef1', '#ffffff']);
const SAND_PALETTE = palette(['#efd998', '#e5cc84', '#f3e2ad']);
const CLIFF_PALETTE = palette(['#7d5b48', '#a27757', '#c1996b']);

const OCEAN_SHALLOW_A = palette(['#86f3e1', '#72efdc', '#95f6e5', '#63ead9']);
const OCEAN_SHALLOW_B = palette(['#4ce3d8', '#3fded5', '#59e7db', '#33d5d1']);
const OCEAN_MID = palette(['#1fcad1', '#17bfca', '#28d0d4', '#11b3c2']);
const OCEAN_DEEP = palette(['#0c9fbc', '#0a92b3', '#0c88ad', '#0e7ca4', '#0f95b6']);
const OCEAN_CURRENT = palette(['#1db9c8', '#24c4cf', '#16aec3']);

function colorize(source: THREE.BufferGeometry, color: PartColor, variation = 0): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const count = pos.count;
  const arr = new Float32Array(count * 3);
  if (typeof color === 'function') {
    const cen = new THREE.Vector3();
    const tmp = new THREE.Color();
    for (let i = 0; i < count; i += 3) {
      cen.set(0, 0, 0);
      for (let k = 0; k < 3; k++) {
        cen.x += pos.getX(i + k);
        cen.y += pos.getY(i + k);
        cen.z += pos.getZ(i + k);
      }
      cen.multiplyScalar(1 / 3);
      color(i / 3, cen, tmp);
      for (let k = 0; k < 3; k++) {
        const j = (i + k) * 3;
        arr[j] = tmp.r;
        arr[j + 1] = tmp.g;
        arr[j + 2] = tmp.b;
      }
    }
  } else {
    const base = new THREE.Color(color);
    for (let i = 0; i < count; i += 3) {
      const k = variation ? 1 + (gRand() - 0.5) * variation : 1;
      const r = base.r * k;
      const gg = base.g * k;
      const b = base.b * k;
      for (let v = 0; v < 3; v++) {
        const j = (i + v) * 3;
        arr[j] = r;
        arr[j + 1] = gg;
        arr[j + 2] = b;
      }
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g.deleteAttribute('uv1');
  return g;
}

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += (p.getAttribute('position') as THREE.BufferAttribute).count;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let offset = 0;
  for (const p of parts) {
    const pa = p.getAttribute('position') as THREE.BufferAttribute;
    const ca = p.getAttribute('color') as THREE.BufferAttribute | undefined;
    pos.set(pa.array as Float32Array, offset * 3);
    if (ca) col.set(ca.array as Float32Array, offset * 3);
    else col.fill(1, offset * 3, (offset + pa.count) * 3);
    offset += pa.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function mergePositions(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let total = 0;
  for (const p of parts) total += (p.getAttribute('position') as THREE.BufferAttribute).count;
  const pos = new Float32Array(total * 3);
  let offset = 0;
  for (const p of parts) {
    const pa = p.getAttribute('position') as THREE.BufferAttribute;
    pos.set(pa.array as Float32Array, offset * 3);
    offset += pa.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return g;
}

function mat(
  px = 0,
  py = 0,
  pz = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy: number = sx,
  sz: number = sx,
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(px, py, pz),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ')),
    new THREE.Vector3(sx, sy, sz),
  );
}

function mulMat(a: THREE.Matrix4, b: THREE.Matrix4): THREE.Matrix4 {
  return new THREE.Matrix4().multiplyMatrices(a, b);
}

function put(
  parts: THREE.BufferGeometry[],
  base: THREE.Matrix4,
  source: THREE.BufferGeometry,
  color: PartColor,
  local: THREE.Matrix4,
  variation = 0,
): void {
  const g = colorize(source, color, variation);
  g.applyMatrix4(mulMat(base, local));
  parts.push(g);
}

function putBox(
  parts: THREE.BufferGeometry[],
  base: THREE.Matrix4,
  w: number,
  h: number,
  d: number,
  color: PartColor,
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  variation = 0,
): void {
  put(parts, base, new THREE.BoxGeometry(w, h, d), color, mat(px, py, pz, rx, ry, rz), variation);
}

function putCyl(
  parts: THREE.BufferGeometry[],
  base: THREE.Matrix4,
  rTop: number,
  rBot: number,
  h: number,
  segs: number,
  color: PartColor,
  px: number,
  py: number,
  pz: number,
  rx = 0,
  ry = 0,
  rz = 0,
  variation = 0,
): void {
  put(parts, base, new THREE.CylinderGeometry(rTop, rBot, h, segs, 1), color, mat(px, py, pz, rx, ry, rz), variation);
}

function putBetween(
  parts: THREE.BufferGeometry[],
  base: THREE.Matrix4,
  from: THREE.Vector3,
  to: THREE.Vector3,
  rBase: number,
  rTip: number,
  segs: number,
  color: PartColor,
  variation = 0.08,
): void {
  const dir = to.clone().sub(from);
  const len = dir.length();
  dir.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
  const mid = from.clone().add(to).multiplyScalar(0.5);
  const local = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  put(parts, base, new THREE.CylinderGeometry(rTip, rBase, len, segs, 1), color, local, variation);
}

/* -------------------------------------------------------------------------- */
/*  Icosphere + planet terrain                                                */
/* -------------------------------------------------------------------------- */

interface IcoData {
  verts: THREE.Vector3[];
  faces: [number, number, number][];
}

function buildIcosphere(detail: number): IcoData {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  const verts = raw.map((v) => new THREE.Vector3(v[0], v[1], v[2]).normalize());
  let faces: [number, number, number][] = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  // Guarantee outward (counter-clockwise) winding.
  for (const f of faces) {
    const a = verts[f[0]];
    const b = verts[f[1]];
    const c = verts[f[2]];
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.dot(a) < 0) {
      const tmp = f[1];
      f[1] = f[2];
      f[2] = tmp;
    }
  }
  for (let d = 0; d < detail; d++) {
    const cache = new Map<number, number>();
    const midpoint = (a: number, b: number): number => {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const key = lo * 1048576 + hi;
      const found = cache.get(key);
      if (found !== undefined) return found;
      const v = verts[a].clone().add(verts[b]).multiplyScalar(0.5).normalize();
      const idx = verts.length;
      verts.push(v);
      cache.set(key, idx);
      return idx;
    };
    const next: [number, number, number][] = [];
    for (const [a, b, c] of faces) {
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    faces = next;
  }
  return { verts, faces };
}

function faceCentroidDir(verts: THREE.Vector3[], a: number, b: number, c: number): THREE.Vector3 {
  return verts[a].clone().add(verts[b]).add(verts[c]).normalize();
}

function createTerrainGeometries(): { land: THREE.BufferGeometry; ocean: THREE.BufferGeometry } {
  const ico = buildIcosphere(5);
  const { verts, faces } = ico;
  const nVerts = verts.length;
  const nFaces = faces.length;
  const vField = new Float32Array(nVerts);
  const vH = new Float32Array(nVerts);
  for (let i = 0; i < nVerts; i++) {
    vField[i] = landField(verts[i]);
    vH[i] = landHeight(verts[i], vField[i]);
  }

  const fField = new Float32Array(nFaces);
  const isLand = new Uint8Array(nFaces);
  for (let f = 0; f < nFaces; f++) {
    const [a, b, c] = faces[f];
    const fc = faceCentroidDir(verts, a, b, c);
    const val = landField(fc);
    fField[f] = val;
    isLand[f] = val > LAND_EPS ? 1 : 0;
  }

  // Count undirected edges among land faces to locate coastline borders.
  const edgeCount = new Map<number, number>();
  const edgeKey = (a: number, b: number): number => Math.min(a, b) * 1048576 + Math.max(a, b);
  for (let f = 0; f < nFaces; f++) {
    if (!isLand[f]) continue;
    const [a, b, c] = faces[f];
    for (const [u, v] of [[a, b], [b, c], [c, a]] as [number, number][]) {
      const k = edgeKey(u, v);
      edgeCount.set(k, (edgeCount.get(k) ?? 0) + 1);
    }
  }

  const landPos: number[] = [];
  const landCol: number[] = [];
  const cliffPos: number[] = [];
  const cliffCol: number[] = [];
  const oceanPos: number[] = [];
  const oceanCol: number[] = [];

  const pA = new THREE.Vector3();
  const pB = new THREE.Vector3();
  const pC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const fc = new THREE.Vector3();
  const col = new THREE.Color();
  const lowA = new THREE.Vector3();
  const lowB = new THREE.Vector3();
  const midA = new THREE.Vector3();
  const midB = new THREE.Vector3();

  const oceanRadius = (p: THREE.Vector3): number =>
    R + 0.031 + 0.018 * fbmPoint(p, 5.2, 11.3, -2.4, 6.7, 3) + 0.008 * noise3(p.x * 11 + 2, p.y * 11 - 4, p.z * 11 + 1);

  // --- Land faces -----------------------------------------------------------
  for (let f = 0; f < nFaces; f++) {
    if (!isLand[f]) continue;
    const [a, b, c] = faces[f];
    pA.copy(verts[a]).multiplyScalar(R + vH[a]);
    pB.copy(verts[b]).multiplyScalar(R + vH[b]);
    pC.copy(verts[c]).multiplyScalar(R + vH[c]);
    fc.copy(verts[a]).add(verts[b]).add(verts[c]).normalize();
    e1.subVectors(pB, pA);
    e2.subVectors(pC, pA);
    nrm.crossVectors(e1, e2).normalize();
    if (nrm.dot(fc) < 0) nrm.negate();
    const slope = 1 - clamp(nrm.dot(fc), 0, 1);
    const hAvg = (vH[a] + vH[b] + vH[c]) / 3;
    const fv = fField[f];
    const r = gRand();

    const snowNoise = fbmPoint(fc, 5.8, 4.1, -2.3, 7.7, 2) * 0.055;
    const rockNoise = fbmPoint(fc, 4.7, -6.1, 3.4, 1.8, 2) * 0.045;
    const moisture = fbmPoint(fc, 2.4, 13.7, -4.2, 8.8, 2);

    if (hAvg > 0.635 + snowNoise) {
      col.copy(pickPalette(SNOW_PALETTE, gRand()));
    } else if (hAvg > 0.495 + rockNoise || slope > 0.205 + r * 0.055) {
      col.copy(pickPalette(TERRAIN_ROCK_PALETTE, gRand()));
    } else if (fv < 0.068 && gRand() > 0.3 + (fv / 0.068) * 0.45) {
      col.copy(pickPalette(SAND_PALETTE, gRand()));
    } else {
      const t =
        clamp((hAvg - 0.16) / 0.34, 0, 1) * 0.58 +
        clamp(moisture * 0.48 + 0.5, 0, 1) * 0.24 +
        (gRand() - 0.5) * 0.34;
      col.copy(pickPalette(GRASS_PALETTE, clamp(t, 0, 0.999)));
    }
    col.multiplyScalar(1 + (gRand() - 0.5) * 0.085);

    landPos.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z, pC.x, pC.y, pC.z);
    for (let i = 0; i < 3; i++) landCol.push(col.r, col.g, col.b);

    // --- Coastline cliff for every border edge ----------------------------
    const edges: [number, number][] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    for (const [u, v] of edges) {
      if ((edgeCount.get(edgeKey(u, v)) ?? 0) !== 1) continue;
      const hu = Math.max(vH[u], 0.13);
      const hv = Math.max(vH[v], 0.13);
      const bottom = -0.04;
      const cuts = [0, 0.34, 0.68, 1];
      const baseCols = CLIFF_PALETTE;
      for (let band = 0; band < 3; band++) {
        const t0 = cuts[band];
        const t1 = cuts[band + 1];
        lowA.copy(verts[u]).multiplyScalar(R + lerp(bottom, hu, t0));
        midA.copy(verts[u]).multiplyScalar(R + lerp(bottom, hu, t1));
        lowB.copy(verts[v]).multiplyScalar(R + lerp(bottom, hv, t0));
        midB.copy(verts[v]).multiplyScalar(R + lerp(bottom, hv, t1));
        col.copy(baseCols[band]).multiplyScalar(1 + (gRand() - 0.5) * 0.075);
        // Winding: interior is to the left of u -> v, so these face outward.
        const tris = [
          [midA, lowA, lowB],
          [midA, lowB, midB],
        ];
        for (const tri of tris) {
          for (const p of tri) cliffPos.push(p.x, p.y, p.z);
          for (let i = 0; i < 3; i++) cliffCol.push(col.r, col.g, col.b);
        }
      }
    }
  }

  // --- Ocean faces ----------------------------------------------------------
  const opA = new THREE.Vector3();
  const opB = new THREE.Vector3();
  const opC = new THREE.Vector3();
  for (let f = 0; f < nFaces; f++) {
    if (isLand[f]) continue;
    const [a, b, c] = faces[f];
    opA.copy(verts[a]).multiplyScalar(oceanRadius(verts[a]));
    opB.copy(verts[b]).multiplyScalar(oceanRadius(verts[b]));
    opC.copy(verts[c]).multiplyScalar(oceanRadius(verts[c]));
    fc.copy(verts[a]).add(verts[b]).add(verts[c]).normalize();
    const fv = fField[f];
    const ripple = fbmPoint(fc, 4.6, -3.3, 6.2, 9.1, 2);
    const depth = fv + ripple * 0.055;
    let c2: THREE.Color;
    if (depth > -0.085) c2 = pickPalette(OCEAN_SHALLOW_A, gRand());
    else if (depth > -0.18) c2 = pickPalette(OCEAN_SHALLOW_B, gRand());
    else if (depth > -0.34) c2 = pickPalette(OCEAN_MID, gRand());
    else if (ripple > 0.16) c2 = pickPalette(OCEAN_CURRENT, gRand());
    else c2 = pickPalette(OCEAN_DEEP, gRand());
    col.copy(c2).multiplyScalar(1 + (gRand() - 0.5) * 0.065);
    oceanPos.push(opA.x, opA.y, opA.z, opB.x, opB.y, opB.z, opC.x, opC.y, opC.z);
    for (let i = 0; i < 3; i++) oceanCol.push(col.r, col.g, col.b);
  }

  const landGeom = new THREE.BufferGeometry();
  landGeom.setAttribute('position', new THREE.Float32BufferAttribute(landPos.concat(cliffPos), 3));
  landGeom.setAttribute('color', new THREE.Float32BufferAttribute(landCol.concat(cliffCol), 3));
  landGeom.computeVertexNormals();
  landGeom.computeBoundingSphere();

  const oceanGeom = new THREE.BufferGeometry();
  oceanGeom.setAttribute('position', new THREE.Float32BufferAttribute(oceanPos, 3));
  oceanGeom.setAttribute('color', new THREE.Float32BufferAttribute(oceanCol, 3));
  oceanGeom.computeVertexNormals();
  oceanGeom.computeBoundingSphere();

  return { land: landGeom, ocean: oceanGeom };
}

/* -------------------------------------------------------------------------- */
/*  Surface anchoring                                                         */
/* -------------------------------------------------------------------------- */

interface SurfaceAnchor {
  dir: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  front: THREE.Vector3;
  quat: THREE.Quaternion;
  pos: THREE.Vector3;
  matrix: THREE.Matrix4;
}

function tangentFrame(upDir: THREE.Vector3, faceHint: THREE.Vector3): {
  quat: THREE.Quaternion;
  right: THREE.Vector3;
  front: THREE.Vector3;
} {
  const up = upDir.clone().normalize();
  let front = faceHint.clone().addScaledVector(up, -faceHint.dot(up));
  if (front.lengthSq() < 1e-6) front = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y);
  if (front.lengthSq() < 1e-6) front = new THREE.Vector3(1, 0, 0).addScaledVector(up, -up.x);
  front.normalize();
  const right = new THREE.Vector3().crossVectors(up, front).normalize();
  const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, front));
  return { quat, right, front };
}

function makeAnchor(dir: THREE.Vector3, extraUp = 0, frontHint = FACE_HINT, radial?: number): SurfaceAnchor {
  const up = dir.clone().normalize();
  const { quat, right, front } = tangentFrame(up, frontHint);
  const dist = (radial ?? R + landHeight(up)) + extraUp;
  const pos = up.clone().multiplyScalar(dist);
  const matrix = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  return { dir: up, right, up, front, quat, pos, matrix };
}

function coastAnchor(centerDir: THREE.Vector3, towardDir: THREE.Vector3, extraUp = 0): SurfaceAnchor {
  const center = centerDir.clone().normalize();
  const toward = towardDir.clone().normalize();
  const tangent = toward.clone().addScaledVector(center, -toward.dot(center));
  if (tangent.lengthSq() < 1e-6) tangent.set(0, -1, 0);
  tangent.normalize();
  let best = center.clone();
  for (let i = 1; i <= 72; i++) {
    const ang = (i / 72) * 0.62;
    const p = center.clone().multiplyScalar(Math.cos(ang)).addScaledVector(tangent, Math.sin(ang)).normalize();
    const f = landField(p);
    if (f > 0.025) best = p;
    else if (f < -0.05) break;
  }
  const outward = tangent.clone().addScaledVector(best, -tangent.dot(best));
  if (outward.lengthSq() < 1e-5) outward.copy(tangent);
  outward.normalize();
  const { quat, right, front } = tangentFrame(best, outward);
  const pos = best.clone().multiplyScalar(R + Math.max(0.17, landHeight(best)) + extraUp);
  const matrix = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  return { dir: best, right, up: best.clone(), front, quat, pos, matrix };
}

/* -------------------------------------------------------------------------- */
/*  Builder context                                                           */
/* -------------------------------------------------------------------------- */

interface GlowSpec {
  pos: THREE.Vector3;
  color: THREE.Color;
  size: number;
}

interface HitSpec {
  action: string;
  pos: THREE.Vector3;
  radius: number;
}

interface Builder {
  detail: THREE.BufferGeometry[];
  windows: THREE.BufferGeometry[];
  glows: GlowSpec[];
  hits: HitSpec[];
  anchor(dir: THREE.Vector3, extraUp?: number, frontHint?: THREE.Vector3, radial?: number): SurfaceAnchor;
  coast(center: THREE.Vector3, toward: THREE.Vector3, extraUp?: number): SurfaceAnchor;
  addGlow(base: THREE.Matrix4, x: number, y: number, z: number, color: ColorInput, size: number): void;
  addHitLocal(base: THREE.Matrix4, x: number, y: number, z: number, radius: number, action: string): void;
  addHitWorld(pos: THREE.Vector3, radius: number, action: string): void;
}

/* -------------------------------------------------------------------------- */
/*  Cottages                                                                  */
/* -------------------------------------------------------------------------- */

interface HouseOpts {
  w: number;
  d: number;
  wallH: number;
  roofH: number;
  wall: ColorInput;
  roof: ColorInput;
  yaw?: number;
  scale?: number;
  shutters?: ColorInput;
  twoStory?: boolean;
  chimney?: boolean;
  door?: ColorInput;
}

const WOOD_DARK = '#5b3b28';
const TRIM_FRAME = '#59402f';

function gableRoofSlopeGeometry(w: number, depth: number, roofH: number, overhangX = 0.05, overhangZ = 0.055): THREE.BufferGeometry {
  const ex = w / 2 + overhangX;
  const ez = depth / 2 + overhangZ;
  const verts = [
    ex, 0, -ez, 0, roofH, ez, ex, 0, ez,
    ex, 0, -ez, 0, roofH, -ez, 0, roofH, ez,
    -ex, 0, -ez, -ex, 0, ez, 0, roofH, ez,
    -ex, 0, -ez, 0, roofH, ez, 0, roofH, -ez,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return g;
}

function gableEndGeometry(w: number, depth: number, roofH: number): THREE.BufferGeometry {
  const hw = w / 2;
  const hd = depth / 2;
  const verts = [
    hw, 0, -hd, -hw, 0, -hd, 0, roofH, -hd,
    -hw, 0, hd, hw, 0, hd, 0, roofH, hd,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return g;
}

function addWindow(
  ctx: Builder,
  baseM: THREE.Matrix4,
  x: number,
  y: number,
  z: number,
  rotY: number,
  w: number,
  h: number,
  shutters?: ColorInput,
): void {
  const winM = mulMat(baseM, mat(x, y, z, 0, rotY, 0));
  // Emissive glass.
  put(ctx.windows, winM, new THREE.BoxGeometry(w, h, 0.016), '#ffd27a', mat(0, 0, 0.006));
  // Timber mullions, frame and sill.
  put(ctx.detail, winM, new THREE.BoxGeometry(0.013, h + 0.012, 0.024), TRIM_FRAME, mat(0, 0, 0.014), 0.04);
  put(ctx.detail, winM, new THREE.BoxGeometry(w + 0.012, 0.013, 0.024), TRIM_FRAME, mat(0, 0, 0.014), 0.04);
  put(ctx.detail, winM, new THREE.BoxGeometry(w + 0.036, 0.017, 0.042), '#ead9b9', mat(0, -h / 2 - 0.014, 0.014), 0.05);
  put(ctx.detail, winM, new THREE.BoxGeometry(w + 0.03, 0.018, 0.03), TRIM_FRAME, mat(0, h / 2 + 0.012, 0.008), 0.04);
  if (shutters !== undefined) {
    const sw = w * 0.36;
    put(ctx.detail, winM, new THREE.BoxGeometry(sw, h + 0.022, 0.02), shutters, mat(-(w / 2 + sw / 2 + 0.008), 0, 0.008), 0.09);
    put(ctx.detail, winM, new THREE.BoxGeometry(sw, h + 0.022, 0.02), shutters, mat(w / 2 + sw / 2 + 0.008, 0, 0.008), 0.09);
  }
}

function addHouse(ctx: Builder, baseM: THREE.Matrix4, opts: HouseOpts): THREE.Matrix4 {
  const scale = opts.scale ?? 1;
  const BM = mulMat(baseM, mat(0, 0, 0, 0, opts.yaw ?? 0, 0, scale));
  const W = opts.w;
  const D = opts.d;
  const wallTop = 0.05 + opts.wallH;
  const parts = ctx.detail;

  // Foundation, walls, gables.
  putBox(parts, BM, W + 0.07, 0.14, D + 0.07, '#b7a48c', 0, 0.015, 0, 0, 0, 0, 0.07);
  putBox(parts, BM, W, opts.wallH, D, opts.wall, 0, 0.05 + opts.wallH / 2, 0, 0, 0, 0, 0.045);
  // Corner timber posts.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      putBox(parts, BM, 0.024, opts.wallH, 0.024, '#8c6847', sx * (W / 2 - 0.004), 0.05 + opts.wallH / 2, sz * (D / 2 - 0.004), 0, 0, 0, 0.06);
    }
  }
  put(parts, BM, gableEndGeometry(W, D, opts.roofH), opts.wall, mat(0, wallTop, 0), 0.05);

  // Roof slopes with a slightly lighter sunlit side + pale ridge cap.
  const roofCol = new THREE.Color(opts.roof);
  const roofLight = roofCol.clone().multiplyScalar(1.12);
  put(
    parts,
    BM,
    gableRoofSlopeGeometry(W, D, opts.roofH),
    (_face, _c, out) => {
      out.copy(_face < 2 ? roofCol : roofLight).multiplyScalar(1 + (gRand() - 0.5) * 0.085);
    },
    mat(0, wallTop, 0),
  );
  putBox(parts, BM, 0.055, 0.034, D + 0.12, roofLight.clone().multiplyScalar(1.08), 0, wallTop + opts.roofH + 0.006, 0, 0, 0, 0, 0.05);

  if (opts.chimney !== false) {
    const cx = W * 0.26;
    const cz = -D * 0.16;
    const cy = wallTop + opts.roofH * 0.68;
    putBox(parts, BM, 0.07, 0.23, 0.07, '#b58368', cx, cy, cz, 0, 0, 0, 0.08);
    putBox(parts, BM, 0.092, 0.035, 0.092, '#8f6a56', cx, cy + 0.125, cz, 0, 0, 0, 0.06);
  }

  // Front door + step + tiny porch hood.
  const fz = D / 2 + 0.008;
  putBox(parts, BM, 0.078, 0.145, 0.026, opts.door ?? '#74462b', 0, 0.128, fz, 0, 0, 0, 0.07);
  putBox(parts, BM, 0.105, 0.022, 0.032, '#e7d4b3', 0, 0.205, fz + 0.012, 0, 0, 0, 0.04);
  putBox(parts, BM, 0.125, 0.026, 0.085, '#c5b39a', 0, 0.036, fz + 0.04, 0, 0, 0, 0.05);
  putCyl(parts, BM, 0.012, 0.012, 0.02, 6, '#e8b361', 0.026, 0.128, fz + 0.02, Math.PI / 2, 0, 0, 0.02);

  // Front windows (with timber frame + optional shutters).
  const frontY = 0.05 + opts.wallH * 0.62;
  const fwx = W * 0.28;
  addWindow(ctx, BM, -fwx, frontY, D / 2 + 0.004, 0, 0.058, 0.068, opts.shutters);
  addWindow(ctx, BM, fwx, frontY, D / 2 + 0.004, 0, 0.058, 0.068, opts.shutters);
  if (opts.twoStory) {
    addWindow(ctx, BM, -fwx, 0.05 + opts.wallH * 0.25, D / 2 + 0.004, 0, 0.054, 0.062, opts.shutters);
    addWindow(ctx, BM, fwx, 0.05 + opts.wallH * 0.25, D / 2 + 0.004, 0, 0.054, 0.062, opts.shutters);
  }
  // Attic window in the front gable.
  addWindow(ctx, BM, 0, wallTop + opts.roofH * 0.34, D / 2 + 0.004, 0, 0.044, 0.048, undefined);
  // Side windows (both sides so the village looks complete from any angle).
  addWindow(ctx, BM, W / 2 + 0.004, frontY, 0, Math.PI / 2, 0.056, 0.064, opts.shutters);
  addWindow(ctx, BM, -W / 2 - 0.004, frontY, 0, -Math.PI / 2, 0.056, 0.064, opts.shutters);
  // A back window for when the globe is spun around.
  addWindow(ctx, BM, 0, frontY, -D / 2 - 0.004, Math.PI, 0.052, 0.06, undefined);

  // Soft warm glow pooled around the building.
  const glowPos = new THREE.Vector3(0, 0.05 + opts.wallH * 0.6, D / 2 + 0.12).applyMatrix4(BM);
  ctx.glows.push({ pos: glowPos, color: C('#ffbd66'), size: 0.52 * scale });
  return BM;
}

/* -------------------------------------------------------------------------- */
/*  Pines, bushes, flowers, rocks                                             */
/* -------------------------------------------------------------------------- */

interface PinePalette {
  trunk: string;
  tiers: [string, string, string];
}

const PINE_PALETTES: PinePalette[] = [
  { trunk: '#6f4a33', tiers: ['#1e6b4a', '#287b51', '#39925c'] },
  { trunk: '#68452f', tiers: ['#225f45', '#2e784e', '#459a60'] },
  { trunk: '#745038', tiers: ['#2a744c', '#3a8c55', '#5aa863'] },
  { trunk: '#5d5248', tiers: ['#2a6f5a', '#4a8871', '#e7f2ed'] },
];

function makePineTemplate(p: PinePalette, snowy = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const I = new THREE.Matrix4();
  put(parts, I, new THREE.CylinderGeometry(0.024, 0.04, 0.15, 5, 1), p.trunk, mat(0, 0.07, 0), 0.12);
  const tiers = [
    { r: 0.108, h: 0.24, y: 0.2, c: p.tiers[0] },
    { r: 0.084, h: 0.21, y: 0.33, c: p.tiers[1] },
    { r: 0.06, h: 0.19, y: 0.45, c: p.tiers[2] },
  ];
  for (const t of tiers) {
    if (snowy && t === tiers[1]) {
      // Light dusting on the middle tier's upper part: color by face centroid height.
      const g = colorize(new THREE.ConeGeometry(t.r, t.h, 6, 1), (_f, cen, out) => {
        const topness = clamp((cen.y + 0.03) / t.h + 0.25, 0, 1);
        out.copy(new THREE.Color(p.tiers[1])).lerp(new THREE.Color('#dcebe4'), smoothstep(0.55, 0.9, topness));
      });
      g.applyMatrix4(mat(0, t.y, 0));
      parts.push(g);
    } else {
      put(parts, I, new THREE.ConeGeometry(t.r, t.h, 6, 1), t.c, mat(0, t.y, 0), 0.11);
    }
  }
  return mergeParts(parts);
}

let PINE_TEMPLATES: THREE.BufferGeometry[] | null = null;
function getPineTemplates(): THREE.BufferGeometry[] {
  if (!PINE_TEMPLATES) {
    PINE_TEMPLATES = PINE_PALETTES.map((p, i) => makePineTemplate(p, i === 3));
  }
  return PINE_TEMPLATES;
}

interface Exclusion {
  center: THREE.Vector3;
  radius: number;
}

function dirExclusion(x: number, y: number, angularRadius: number): Exclusion {
  return { center: frontDir(x, y), radius: angularRadius };
}

const FOREST_EXCLUSIONS: Exclusion[] = [
  dirExclusion(-0.245, 0.025, 0.145),
  dirExclusion(0.5, -0.18, 0.095),
  dirExclusion(0.27, 0.49, 0.105),
  dirExclusion(-0.48, -0.41, 0.075),
];

interface ForestSpec {
  center: THREE.Vector3;
  spread: number;
  count: number;
  minScale?: number;
  maxScale?: number;
}

function makeForestSpecs(): ForestSpec[] {
  const f = (x: number, y: number, spread: number, count: number, minScale = 0.78, maxScale = 1.12): ForestSpec => ({
    center: frontDir(x, y),
    spread,
    count,
    minScale,
    maxScale,
  });
  const b = (x: number, y: number, z: number, spread: number, count: number): ForestSpec => ({
    center: sphereDir(x, y, z),
    spread,
    count,
    minScale: 0.8,
    maxScale: 1.15,
  });
  return [
    // Main continent woods.
    f(-0.52, 0.1, 0.16, 22),
    f(-0.37, -0.25, 0.13, 16),
    f(-0.63, -0.05, 0.12, 12),
    f(-0.6, 0.22, 0.105, 11),
    f(-0.42, 0.28, 0.095, 10),
    f(-0.17, 0.24, 0.07, 6, 0.7, 0.95),
    // Observatory + lighthouse islands.
    f(0.43, 0.37, 0.05, 6, 0.62, 0.88),
    f(0.58, -0.08, 0.05, 5, 0.62, 0.9),
    // Archipelago tufts.
    f(0.08, -0.68, 0.06, 6, 0.66, 0.96),
    f(-0.25, 0.66, 0.035, 3, 0.62, 0.84),
    f(0.08, 0.69, 0.03, 2, 0.58, 0.78),
    f(0.36, -0.65, 0.035, 3, 0.62, 0.86),
    f(-0.78, -0.08, 0.032, 2, 0.6, 0.82),
    f(-0.09, -0.53, 0.022, 1, 0.56, 0.7),
    f(0.78, 0.2, 0.03, 2, 0.56, 0.76),
    // Back-side forests.
    b(-0.55, 0.05, -0.83, 0.16, 20),
    b(0.45, 0.25, -0.85, 0.15, 18),
    b(0.25, -0.55, -0.8, 0.1, 11),
    b(-0.2, 0.65, -0.73, 0.095, 8),
    b(0.7, 0.2, -0.68, 0.075, 5),
  ];
}

function scatterForests(ctx: Builder, rng: () => number): void {
  const templates = getPineTemplates();
  const specs = makeForestSpecs();
  for (const spec of specs) {
    const center = spec.center;
    const ref = Math.abs(center.y) < 0.9 ? Y_AXIS : X_AXIS;
    const t1 = new THREE.Vector3().crossVectors(center, ref).normalize();
    const t2 = new THREE.Vector3().crossVectors(center, t1).normalize();
    let placed = 0;
    const attempts = spec.count * 12;
    for (let i = 0; i < attempts && placed < spec.count; i++) {
      const a = rng() * TAU;
      const rr = spec.spread * Math.sqrt(rng());
      const p = center
        .clone()
        .addScaledVector(t1, Math.cos(a) * rr)
        .addScaledVector(t2, Math.sin(a) * rr)
        .normalize();
      const f = landField(p);
      if (f < 0.075) continue;
      const h = landHeight(p, f);
      if (h < 0.165 || h > 0.565) continue;
      if (FOREST_EXCLUSIONS.some((e) => p.angleTo(e.center) < e.radius)) continue;
      // Keep the sea-side of the lighthouse dock clear.
      if (p.angleTo(frontDir(0.31, -0.29)) < 0.05) continue;
      const snowy = h > 0.455 || (f < 0.45 && h > 0.34);
      let tplIndex = Math.floor(rng() * (templates.length - 1));
      if (snowy && rng() < 0.62) tplIndex = 3;
      const tpl = templates[tplIndex];
      const s = lerp(spec.minScale ?? 0.78, spec.maxScale ?? 1.12, rng());
      const qAlign = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, p);
      const qYaw = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU);
      const q = qAlign.multiply(qYaw);
      const pos = p.clone().multiplyScalar(R + h - 0.035);
      const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(s, s * (0.95 + rng() * 0.12), s));
      const g = tpl.clone();
      g.deleteAttribute('normal');
      g.applyMatrix4(m);
      ctx.detail.push(g);
      placed++;
    }
  }
}

const BUSH_PALETTE = palette(['#63b84b', '#7acb52', '#93d65d', '#57a947', '#a9dc65']);
const FLOWER_PALETTE = palette(['#ffe17a', '#ff8e7c', '#fff2e3', '#ffb55e', '#f7a9c4']);

function addBushAt(ctx: Builder, p: THREE.Vector3, rng: () => number, big = false): void {
  const f = landField(p);
  if (f < 0.07) return;
  const h = landHeight(p, f);
  if (h < 0.16 || h > 0.55) return;
  const base = p.clone().multiplyScalar(R + h - 0.003);
  const s = lerp(0.042, 0.082, rng()) * (big ? 1.25 : 1);
  const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, p).multiply(
    new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU),
  );
  const m = new THREE.Matrix4().compose(base, q, new THREE.Vector3(s * (1 + rng() * 0.4), s * 0.8, s * (1 + rng() * 0.3)));
  const g = colorize(new THREE.IcosahedronGeometry(1, 0), pickPalette(BUSH_PALETTE, rng()).getHex(), 0.12);
  g.applyMatrix4(m);
  ctx.detail.push(g);
  // A few tiny flowers next to some bushes.
  if (rng() < 0.5) {
    const n = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const off = new THREE.Vector3((rng() - 0.5) * 0.18, 0.02 + rng() * 0.04, (rng() - 0.5) * 0.18).applyMatrix4(m);
      const fs = 0.016 + rng() * 0.012;
      const fg = colorize(new THREE.IcosahedronGeometry(1, 0), pickPalette(FLOWER_PALETTE, rng()).getHex(), 0.05);
      fg.applyMatrix4(new THREE.Matrix4().compose(off, q, new THREE.Vector3(fs, fs, fs)));
      ctx.detail.push(fg);
    }
  }
}

function scatterBushes(ctx: Builder, rng: () => number): void {
  const clusters: Array<[number, number, number, number]> = [
    [-0.245, 0.025, 0.135, 26],
    [-0.48, -0.41, 0.085, 10],
    [0.5, -0.18, 0.08, 9],
    [0.27, 0.49, 0.085, 9],
    [-0.52, 0.1, 0.17, 16],
    [-0.37, -0.25, 0.14, 12],
    [0.08, -0.68, 0.075, 6],
    [-0.25, 0.66, 0.05, 4],
    [0.36, -0.65, 0.045, 3],
  ];
  for (const [cx, cy, spread, count] of clusters) {
    const c = frontDir(cx, cy);
    const ref = Math.abs(c.y) < 0.9 ? Y_AXIS : X_AXIS;
    const t1 = new THREE.Vector3().crossVectors(c, ref).normalize();
    const t2 = new THREE.Vector3().crossVectors(c, t1).normalize();
    let placed = 0;
    for (let i = 0; i < count * 8 && placed < count; i++) {
      const a = rng() * TAU;
      const rr = spread * Math.sqrt(rng());
      const p = c.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).normalize();
      if (landField(p) < 0.08) continue;
      if (FOREST_EXCLUSIONS.some((e) => p.angleTo(e.center) < e.radius * 0.45)) continue;
      addBushAt(ctx, p, rng);
      placed++;
    }
  }
}

const ROCK_PALETTE = palette(['#8c8278', '#9f9384', '#79716b', '#aea08e', '#6f6965']);

function addRock(
  ctx: Builder,
  dir: THREE.Vector3,
  size: number,
  radialOffset: number,
  rng: () => number,
  stretch = 1,
): void {
  const p = dir.clone().normalize();
  const pos = p.clone().multiplyScalar(R + radialOffset);
  const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, p).multiply(
    new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU),
  );
  const m = new THREE.Matrix4().compose(pos, q, new THREE.Vector3(size * (0.85 + rng() * 0.35), size * stretch, size * (0.8 + rng() * 0.35)));
  const geom = new THREE.DodecahedronGeometry(1, 0);
  put(ctx.detail, new THREE.Matrix4(), geom, (_f, cen, out) => {
    // Slightly lighter, warm rim on the top-facing facets.
    const top = smoothstep(-0.4, 0.7, cen.y);
    out.copy(pickPalette(ROCK_PALETTE, (gRand() + top) * 0.5)).multiplyScalar(0.88 + top * 0.24 + (gRand() - 0.5) * 0.06);
  }, m);
}

function scatterRocks(ctx: Builder, rng: () => number): void {
  const spots: Array<[number, number, number, number]> = [
    // x, y, size, lift
    [0.7, -0.23, 0.11, 0.01],
    [0.66, -0.38, 0.08, 0.0],
    [0.35, -0.41, 0.075, 0.0],
    [0.27, -0.37, 0.06, 0.0],
    [0.56, 0.16, 0.09, 0.0],
    [0.57, 0.26, 0.07, 0.0],
    [0.06, 0.51, 0.1, 0.0],
    [-0.04, 0.56, 0.075, 0.0],
    [-0.56, 0.56, 0.08, 0.0],
    [-0.66, 0.48, 0.11, 0.01],
    [-0.83, 0.03, 0.08, 0.0],
    [-0.74, 0.22, 0.06, 0.0],
    [-0.07, -0.62, 0.07, 0.0],
    [-0.16, -0.67, 0.055, 0.0],
    [0.21, -0.62, 0.065, 0.0],
    [0.43, -0.56, 0.055, 0.0],
    [-0.62, -0.53, 0.07, 0.0],
    [-0.18, -0.36, 0.05, 0.0],
    [0.21, -0.24, 0.04, 0.0],
    [0.3, -0.45, 0.05, 0.0],
  ];
  for (const [x, y, size, lift] of spots) {
    const p = frontDir(x, y);
    const f = landField(p);
    if (f > 0.11) continue;
    addRock(ctx, p, size, 0.03 + size * 0.35 + lift, rng, 0.8 + rng() * 0.55);
  }
  // A handful on back-side shores.
  for (const [x, y, z, size] of [
    [-0.36, 0.3, -0.88, 0.11],
    [0.2, 0.08, -0.96, 0.09],
    [0.58, -0.18, -0.79, 0.12],
    [-0.12, -0.68, -0.7, 0.09],
    [-0.8, -0.18, -0.55, 0.1],
  ] as [number, number, number, number][]) {
    addRock(ctx, sphereDir(x, y, z), size, 0.03 + size * 0.3, rng, 0.9);
  }
}

/* -------------------------------------------------------------------------- */
/*  Village                                                                   */
/* -------------------------------------------------------------------------- */

function buildVillage(ctx: Builder, rng: () => number): void {
  interface HouseDef {
    x: number;
    y: number;
    opts: HouseOpts;
  }
  const defs: HouseDef[] = [
    {
      x: -0.247, y: 0.026,
      opts: { w: 0.27, d: 0.205, wallH: 0.225, roofH: 0.155, wall: '#f5e9cf', roof: '#e7563e', yaw: -0.12, scale: 1.1, twoStory: true, shutters: '#34675e' },
    },
    {
      x: -0.178, y: 0.075,
      opts: { w: 0.22, d: 0.18, wallH: 0.16, roofH: 0.14, wall: '#f9f0dd', roof: '#d94b36', yaw: 0.44, scale: 1.0, shutters: '#34675e' },
    },
    {
      x: -0.158, y: 0.008,
      opts: { w: 0.23, d: 0.18, wallH: 0.17, roofH: 0.14, wall: '#dde5c6', roof: '#eb5c41', yaw: -0.22, scale: 1.0 },
    },
    {
      x: -0.213, y: -0.06,
      opts: { w: 0.24, d: 0.19, wallH: 0.18, roofH: 0.145, wall: '#efd7ae', roof: '#cf4735', yaw: 0.16, scale: 1.02, shutters: '#8f5b39' },
    },
    {
      x: -0.297, y: -0.025,
      opts: { w: 0.215, d: 0.175, wallH: 0.16, roofH: 0.135, wall: '#f6ead2', roof: '#e6583f', yaw: -0.46, scale: 0.96 },
    },
    {
      x: -0.332, y: 0.058,
      opts: { w: 0.21, d: 0.17, wallH: 0.15, roofH: 0.13, wall: '#fbf2e2', roof: '#dc4d37', yaw: 0.32, scale: 0.93, shutters: '#39685d' },
    },
    {
      x: -0.282, y: 0.095,
      opts: { w: 0.2, d: 0.165, wallH: 0.15, roofH: 0.13, wall: '#f2e1c0', roof: '#ee6345', yaw: -0.2, scale: 0.9 },
    },
  ];
  for (const d of defs) {
    const a = ctx.anchor(frontDir(d.x, d.y), 0);
    addHouse(ctx, a.matrix, d.opts);
  }

  // A tiny village well / plaza at the heart of the cluster.
  const wellAnchor = ctx.anchor(frontDir(-0.243, -0.016), 0);
  const WB = wellAnchor.matrix;
  putCyl(ctx.detail, WB, 0.062, 0.074, 0.075, 8, '#b7a58e', 0, 0.035, 0, 0, 0, 0, 0.07);
  putCyl(ctx.detail, WB, 0.046, 0.046, 0.012, 8, '#1d7f95', 0, 0.074, 0, 0, 0, 0, 0.02);
  putBox(ctx.detail, WB, 0.018, 0.22, 0.018, WOOD_DARK, -0.075, 0.16, 0, 0, 0, 0, 0.08);
  putBox(ctx.detail, WB, 0.018, 0.22, 0.018, WOOD_DARK, 0.075, 0.16, 0, 0, 0, 0, 0.08);
  putBox(ctx.detail, WB, 0.21, 0.024, 0.16, '#e7563e', 0, 0.29, 0.0, 0, 0, 0.42, 0.07);
  putBox(ctx.detail, WB, 0.21, 0.024, 0.16, '#d94b36', 0, 0.29, 0.0, 0, 0, -0.42, 0.07);
  putCyl(ctx.detail, WB, 0.012, 0.012, 0.17, 5, '#7b5438', 0, 0.165, 0, 0, 0, Math.PI / 2, 0.06);

  // Warm lantern posts along the village lanes.
  const lampDirs: [number, number][] = [
    [-0.2, -0.032],
    [-0.333, 0.012],
  ];
  for (const [x, y] of lampDirs) {
    const a = ctx.anchor(frontDir(x, y), 0);
    const M = a.matrix;
    putCyl(ctx.detail, M, 0.014, 0.02, 0.34, 5, '#4e3a2d', 0, 0.17, 0, 0, 0, 0, 0.08);
    putBox(ctx.detail, M, 0.07, 0.026, 0.07, '#3e3129', 0, 0.345, 0, 0, 0, 0, 0.05);
    put(ctx.windows, M, new THREE.BoxGeometry(0.052, 0.07, 0.052), '#ffd27a', mat(0, 0.39, 0), 0.0);
    putBox(ctx.detail, M, 0.085, 0.024, 0.085, '#df4f3b', 0, 0.435, 0, 0, 0, 0, 0.06);
    ctx.addGlow(M, 0, 0.39, 0.035, '#ffc266', 0.5);
  }

  // Stepping-stone trail from the village down to the Elder Tree.
  const start = frontDir(-0.268, -0.05);
  const end = frontDir(-0.48, -0.41);
  for (let i = 0; i < 13; i++) {
    const t = 0.06 + (i / 12) * 0.82;
    const p = start.clone().lerp(end, t).normalize();
    const jitterA = (rng() - 0.5) * 0.035;
    const jitterB = (rng() - 0.5) * 0.03;
    const tangent = new THREE.Vector3().crossVectors(Y_AXIS, p).normalize();
    const tangent2 = new THREE.Vector3().crossVectors(p, tangent).normalize();
    p.addScaledVector(tangent, jitterA).addScaledVector(tangent2, jitterB).normalize();
    const f = landField(p);
    if (f < 0.07) continue;
    const h = landHeight(p, f);
    const { quat } = tangentFrame(p, FACE_HINT);
    const m = new THREE.Matrix4().compose(
      p.clone().multiplyScalar(R + h + 0.008),
      quat.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rng() * TAU)),
      new THREE.Vector3(1, 1, 1),
    );
    put(ctx.detail, new THREE.Matrix4(), new THREE.CylinderGeometry(0.062, 0.075, 0.026, 7), '#ead7ad', m, 0.1);
  }
}

/* -------------------------------------------------------------------------- */
/*  The Elder Tree (life)                                                     */
/* -------------------------------------------------------------------------- */

const TREE_CROWN_DARK = palette(['#2c9b72', '#3caa77', '#2e9a86', '#3b9d62']);
const TREE_CROWN_MID = palette(['#55bf62', '#67c95a', '#4cbb79', '#62c36a']);
const TREE_CROWN_LIGHT = palette(['#96d950', '#addf55', '#c5e45a', '#84d359', '#e2de5f']);

interface TreeInfo {
  anchor: SurfaceAnchor;
  canopyCenter: THREE.Vector3;
}

function buildSpecialTree(ctx: Builder, rng: () => number): TreeInfo {
  const a = ctx.anchor(frontDir(-0.48, -0.41), 0);
  const M = a.matrix;
  const parts = ctx.detail;

  // Root flares gripping the knoll.
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * TAU + 0.25;
    const dx = Math.cos(ang) * 0.24;
    const dz = Math.sin(ang) * 0.24;
    putBetween(parts, M, new THREE.Vector3(0, 0.11, 0), new THREE.Vector3(dx, 0.015, dz), 0.062, 0.02, 5, '#6f482e', 0.12);
  }
  // Twisting trunk.
  putCyl(parts, M, 0.082, 0.135, 0.28, 7, '#7a5136', 0.0, 0.13, 0, 0.03, 0, 0.05, 0.1);
  putCyl(parts, M, 0.065, 0.086, 0.26, 7, '#85593b', 0.035, 0.36, 0.0, 0.02, 0, -0.2, 0.1);
  putCyl(parts, M, 0.042, 0.067, 0.24, 6, '#8d6040', 0.005, 0.56, 0.01, -0.04, 0, 0.12, 0.1);
  // Heavy boughs.
  putBetween(parts, M, new THREE.Vector3(0.01, 0.44, 0), new THREE.Vector3(-0.27, 0.68, 0.05), 0.052, 0.024, 6, '#7a5136', 0.1);
  putBetween(parts, M, new THREE.Vector3(0.01, 0.48, 0), new THREE.Vector3(0.27, 0.74, 0.02), 0.05, 0.022, 6, '#7a5136', 0.1);
  putBetween(parts, M, new THREE.Vector3(0.02, 0.55, 0), new THREE.Vector3(0.02, 0.93, 0.02), 0.048, 0.022, 6, '#85593b', 0.1);
  putBetween(parts, M, new THREE.Vector3(0.0, 0.46, 0.0), new THREE.Vector3(-0.02, 0.64, 0.25), 0.036, 0.018, 5, '#7a5136', 0.1);
  putBetween(parts, M, new THREE.Vector3(0.01, 0.5, 0.0), new THREE.Vector3(0.16, 0.7, -0.18), 0.036, 0.018, 5, '#7a5136', 0.1);

  // Luminous, layered crown.
  const blobs: Array<{ x: number; y: number; z: number; r: number; sy?: number }> = [
    { x: 0.0, y: 0.88, z: 0.0, r: 0.3, sy: 0.86 },
    { x: -0.25, y: 0.77, z: 0.06, r: 0.215, sy: 0.9 },
    { x: 0.25, y: 0.8, z: 0.03, r: 0.22, sy: 0.9 },
    { x: 0.02, y: 1.06, z: 0.01, r: 0.22, sy: 0.9 },
    { x: -0.13, y: 0.69, z: 0.21, r: 0.165, sy: 0.9 },
    { x: 0.15, y: 0.7, z: 0.2, r: 0.17, sy: 0.9 },
    { x: 0.0, y: 0.79, z: -0.2, r: 0.205, sy: 0.9 },
    { x: -0.16, y: 0.97, z: -0.06, r: 0.175, sy: 0.9 },
    { x: 0.18, y: 1.0, z: 0.08, r: 0.155, sy: 0.9 },
    { x: -0.36, y: 0.68, z: -0.02, r: 0.13, sy: 0.92 },
  ];
  for (const b of blobs) {
    const g = colorize(new THREE.IcosahedronGeometry(1, 1), (_f, cen, out) => {
      const v = cen.clone().normalize();
      const lum = clamp(0.5 + v.y * 0.34 + v.z * 0.24 - v.x * 0.12 + (gRand() - 0.5) * 0.36, 0, 0.999);
      if (lum < 0.3) out.copy(pickPalette(TREE_CROWN_DARK, gRand()));
      else if (lum < 0.62) out.copy(pickPalette(TREE_CROWN_MID, gRand()));
      else out.copy(pickPalette(TREE_CROWN_LIGHT, gRand()));
      out.multiplyScalar(1 + (gRand() - 0.5) * 0.09);
    });
    g.applyMatrix4(mulMat(M, mat(b.x, b.y, b.z, gRand() * 0.6, gRand() * TAU, gRand() * 0.5, b.r * 1.06, b.r * (b.sy ?? 0.9), b.r)));
    parts.push(g);
  }

  // Hanging golden fruit / lanterns.
  const fruits: Array<[number, number, number, number]> = [
    [-0.26, 0.64, 0.21, 0.032], [0.03, 0.72, 0.33, 0.028], [0.27, 0.68, 0.17, 0.03],
    [-0.05, 0.99, 0.2, 0.028], [0.2, 0.92, 0.19, 0.026], [-0.31, 0.8, 0.16, 0.027],
    [0.34, 0.82, 0.1, 0.024], [0.05, 1.22, 0.02, 0.03], [-0.17, 1.06, 0.11, 0.024],
    [-0.1, 0.56, 0.28, 0.026], [0.21, 0.6, 0.27, 0.025],
  ];
  for (const [x, y, z, r] of fruits) {
    put(parts, M, new THREE.IcosahedronGeometry(r, 0), '#ffd86b', mat(x, y, z), 0.06);
    ctx.addGlow(M, x, y, z + 0.055, r > 0.028 ? '#ffe48a' : '#ffd06a', 0.28);
  }

  // Tiny mushrooms at the roots.
  for (let i = 0; i < 7; i++) {
    const ang = rng() * TAU;
    const rad = 0.2 + rng() * 0.14;
    const mx = Math.cos(ang) * rad;
    const mz = Math.sin(ang) * rad;
    const mh = 0.03 + rng() * 0.035;
    putCyl(parts, M, 0.013, 0.017, mh, 5, '#f3e7ce', mx, mh / 2, mz, 0, 0, 0, 0.04);
    put(parts, M, new THREE.ConeGeometry(0.043 + rng() * 0.018, 0.045, 6), i % 3 === 0 ? '#ffb85a' : '#e9503e', mat(mx, mh + 0.018, mz, 0, rng() * TAU, 0), 0.08);
  }

  // Big warm-lime halo (kept subtle by day, clear at night).
  ctx.addGlow(M, 0, 0.86, 0.36, '#d8ff86', 1.55);
  ctx.addGlow(M, -0.23, 0.82, 0.3, '#ffe07a', 0.7);
  ctx.addGlow(M, 0.2, 1.08, 0.26, '#b6fff0', 0.65);

  ctx.addHitLocal(M, 0, 0.86, 0.02, 0.58, 'life');
  // A grove hit volume so the surrounding forest also counts as "life".
  const grove = ctx.anchor(frontDir(-0.5, 0.08), 0);
  ctx.addHitWorld(grove.pos.clone().multiplyScalar(0.98), 0.46, 'life');

  return { anchor: a, canopyCenter: new THREE.Vector3(0, 0.86, 0.05).applyMatrix4(M) };
}

/* -------------------------------------------------------------------------- */
/*  Lighthouse (time)                                                         */
/* -------------------------------------------------------------------------- */

interface LighthouseInfo {
  anchor: SurfaceAnchor;
  lanternPos: THREE.Vector3;
  quat: THREE.Quaternion;
}

function buildLighthouse(ctx: Builder, rng: () => number): LighthouseInfo {
  const anchor = ctx.anchor(frontDir(0.5, -0.18), 0);
  const baseM = mulMat(anchor.matrix, mat(0, -0.045, 0, 0, 0, 0));
  const parts = ctx.detail;

  // Stone plinth + cream step.
  putCyl(parts, baseM, 0.33, 0.37, 0.16, 8, '#b6a288', 0, 0.02, 0, 0, 0.2, 0, 0.07);
  putCyl(parts, baseM, 0.33, 0.34, 0.035, 8, '#cbb79b', 0, 0.105, 0, 0, 0.2, 0, 0.04);
  putCyl(parts, baseM, 0.255, 0.28, 0.085, 10, '#efe2c8', 0, 0.135, 0, 0, 0, 0, 0.05);

  // Alternating red / cream tapering bands.
  let y = 0.16;
  const bands: Array<{ rt: number; rb: number; h: number; c: string }> = [
    { rt: 0.236, rb: 0.255, h: 0.16, c: '#d94b39' },
    { rt: 0.214, rb: 0.236, h: 0.25, c: '#f8eed8' },
    { rt: 0.195, rb: 0.214, h: 0.16, c: '#dc4f3b' },
    { rt: 0.174, rb: 0.195, h: 0.25, c: '#f8eed8' },
  ];
  const bandMids: number[] = [];
  const bandRadii: number[] = [];
  for (const b of bands) {
    putCyl(parts, baseM, b.rt, b.rb, b.h, 10, b.c, 0, y + b.h / 2, 0, 0, 0, 0, 0.055);
    bandMids.push(y + b.h / 2);
    bandRadii.push((b.rt + b.rb) / 2);
    y += b.h;
  }
  const corniceY = y + 0.022;
  putCyl(parts, baseM, 0.195, 0.195, 0.05, 12, '#f1e1c5', 0, corniceY, 0, 0, 0, 0, 0.045);
  putCyl(parts, baseM, 0.178, 0.19, 0.04, 12, '#35505a', 0, y + 0.066, 0, 0, 0, 0, 0.05);

  // Tower windows on the visible cream bands.
  const radialWindow = (angle: number, wy: number, r: number, ww = 0.054, wh = 0.074): void => {
    const x = Math.sin(angle) * r;
    const z = Math.cos(angle) * r;
    const WM = mulMat(baseM, mat(x, wy, z, 0, angle, 0));
    put(ctx.windows, WM, new THREE.BoxGeometry(ww, wh, 0.02), '#ffd27a', mat(0, 0, 0.008));
    put(ctx.detail, WM, new THREE.BoxGeometry(0.012, wh + 0.012, 0.028), '#56463a', mat(0, 0, 0.016), 0.03);
    put(ctx.detail, WM, new THREE.BoxGeometry(ww + 0.012, 0.012, 0.028), '#56463a', mat(0, 0, 0.016), 0.03);
    put(ctx.detail, WM, new THREE.BoxGeometry(ww + 0.032, 0.018, 0.042), '#efe0c4', mat(0, -wh / 2 - 0.012, 0.014), 0.04);
    put(ctx.detail, WM, new THREE.BoxGeometry(ww + 0.03, 0.02, 0.036), '#b7a38a', mat(0, wh / 2 + 0.014, 0.01), 0.04);
    ctx.addGlow(WM, 0, 0, 0.07, '#ffbd63', 0.42);
  };
  radialWindow(0, bandMids[1], bandRadii[1] * 0.985);
  radialWindow(-0.86, bandMids[1], bandRadii[1] * 0.985, 0.05, 0.07);
  radialWindow(0.9, bandMids[3] - 0.015, bandRadii[3] * 0.985, 0.05, 0.07);
  radialWindow(0, bandMids[3], bandRadii[3] * 0.985);
  radialWindow(Math.PI, bandMids[1], bandRadii[1] * 0.985);

  // Red band portholes.
  for (const ang of [-0.5, 0.6]) {
    const r = (bandRadii[2] + 0.004);
    const px = Math.sin(ang) * r;
    const pz = Math.cos(ang) * r;
    const PM = mulMat(baseM, mat(px, bandMids[2], pz, 0, ang, 0));
    put(ctx.windows, PM, new THREE.CylinderGeometry(0.028, 0.028, 0.018, 8), '#ffd27a', mat(0, 0, 0.008, Math.PI / 2, 0, 0));
    put(ctx.detail, PM, new THREE.TorusGeometry(0.031, 0.009, 4, 8), '#f4e2c4', mat(0, 0, 0.016), 0.03);
  }

  // Arched door + stone step.
  const doorY = 0.255;
  put(ctx.windows, baseM, new THREE.BoxGeometry(0.098, 0.145, 0.024), '#ffcf7c', mat(0, doorY - 0.01, 0.246));
  putBox(parts, baseM, 0.118, 0.165, 0.032, '#5a3927', 0, doorY - 0.01, 0.253, 0, 0, 0, 0.06);
  put(ctx.windows, baseM, new THREE.BoxGeometry(0.07, 0.11, 0.032), '#ffd27a', mat(0, doorY - 0.015, 0.262));
  putCyl(parts, baseM, 0.055, 0.055, 0.036, 8, '#5a3927', 0, doorY + 0.073, 0.253, Math.PI / 2, 0, 0, 0.06);
  putBox(parts, baseM, 0.08, 0.05, 0.04, '#8b5f3f', 0, doorY + 0.055, 0.262, 0, 0, 0, 0.07);
  putBox(parts, baseM, 0.17, 0.05, 0.1, '#c5b197', 0, 0.165, 0.31, 0, 0, 0, 0.06);
  ctx.addGlow(baseM, 0, doorY + 0.02, 0.34, '#ffbf66', 0.55);

  // Gallery deck + corbel + low-poly railing.
  const galleryY = corniceY + 0.075;
  putCyl(parts, baseM, 0.2, 0.17, 0.075, 10, '#e8d7ba', 0, galleryY - 0.035, 0, 0, 0, 0, 0.05);
  putCyl(parts, baseM, 0.25, 0.25, 0.038, 12, '#344853', 0, galleryY + 0.018, 0, 0, 0, 0, 0.05);
  const deckY = galleryY + 0.038;
  const railR = 0.23;
  const postCount = 10;
  for (let i = 0; i < postCount; i++) {
    const ang = (i / postCount) * TAU;
    putBox(parts, baseM, 0.017, 0.088, 0.017, '#2c3e49', Math.sin(ang) * railR, deckY + 0.048, Math.cos(ang) * railR, 0, ang, 0, 0.04);
  }
  put(parts, baseM, new THREE.TorusGeometry(railR, 0.0125, 4, 16), '#2c3e49', mat(0, deckY + 0.093, 0, Math.PI / 2, 0, 0), 0.05);
  put(parts, baseM, new THREE.TorusGeometry(railR, 0.008, 4, 16), '#2c3e49', mat(0, deckY + 0.048, 0, Math.PI / 2, 0, 0), 0.04);

  // Lantern room: glowing glass + dark cage bars + sill.
  const lampBase = deckY + 0.01;
  putCyl(parts, baseM, 0.155, 0.17, 0.05, 10, '#e9d8bb', 0, lampBase + 0.018, 0, 0, 0, 0, 0.05);
  const glassY = lampBase + 0.135;
  const glassH = 0.185;
  put(ctx.windows, baseM, new THREE.CylinderGeometry(0.122, 0.132, glassH, 10, 1), '#ffd88a', mat(0, glassY, 0));
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * TAU;
    putBox(parts, baseM, 0.018, glassH + 0.02, 0.018, '#2f434e', Math.sin(ang) * 0.134, glassY, Math.cos(ang) * 0.134, 0, ang, 0, 0.04);
  }
  put(parts, baseM, new THREE.CylinderGeometry(0.143, 0.143, 0.038, 12), '#2f434e', mat(0, glassY + glassH / 2 + 0.01, 0));
  putCyl(parts, baseM, 0.205, 0.205, 0.03, 10, '#c44232', 0, glassY + glassH / 2 + 0.045, 0, 0, 0, 0, 0.05);
  putCyl(parts, baseM, 0.0, 0.2, 0.2, 10, '#d94a37', 0, glassY + glassH / 2 + 0.16, 0, 0, 0, 0, 0.07);
  putCyl(parts, baseM, 0.012, 0.016, 0.12, 5, '#d2a35a', 0, glassY + glassH / 2 + 0.318, 0, 0, 0, 0, 0.05);
  put(parts, baseM, new THREE.IcosahedronGeometry(0.034, 0), '#e7b85e', mat(0, glassY + glassH / 2 + 0.385, 0), 0.06);
  // A small directional arrow on the finial rod.
  putBox(parts, baseM, 0.12, 0.018, 0.018, '#d2a35a', 0, glassY + glassH / 2 + 0.3, 0, 0, 0.5, 0, 0.04);
  put(parts, baseM, new THREE.ConeGeometry(0.036, 0.075, 4), '#e7b85e', mat(0.076, glassY + glassH / 2 + 0.3, 0, 0, 0, -Math.PI / 2));

  // Keeper's cottage tucked beside the tower.
  const houseM = mulMat(anchor.matrix, mat(0.445, -0.02, 0.065, 0, -0.32, 0, 1.0));
  addHouse(ctx, houseM, {
    w: 0.255, d: 0.19, wallH: 0.17, roofH: 0.145, wall: '#f6ebd5', roof: '#df523d',
    shutters: '#3a6a5e', yaw: 0, scale: 1.0, chimney: true,
  });

  // A couple of boulders and fence posts on the lighthouse islet.
  for (const [x, z, s] of [[-0.36, -0.2, 0.09], [0.15, 0.38, 0.075], [-0.1, -0.42, 0.07]] as [number, number, number][]) {
    put(ctx.detail, baseM, new THREE.DodecahedronGeometry(1, 0), (_f, cen, out) => {
      const top = smoothstep(-0.4, 0.7, cen.y);
      out.copy(pickPalette(ROCK_PALETTE, gRand())).multiplyScalar(0.85 + top * 0.25);
    }, mat(x, 0.02, z, rng() * 0.4, rng() * TAU, 0, s, s * 0.7, s));
  }

  // --- Wooden pier reaching into the bay ---------------------------------
  const dock = ctx.coast(frontDir(0.5, -0.18), frontDir(0.23, -0.36), 0);
  const DM = mulMat(dock.matrix, mat(0, 0.015, 0, 0, 0, 0));
  const plankN = 8;
  for (let i = 0; i < plankN; i++) {
    const z = -0.16 + i * 0.095;
    putBox(ctx.detail, DM, 0.17, 0.03, 0.078, i % 2 === 0 ? '#bb8c5c' : '#ad7f52', 0, 0.015, z, 0, 0.02 * (rng() - 0.5), 0, 0.09);
  }
  for (const sx of [-1, 1]) {
    putBox(ctx.detail, DM, 0.024, 0.05, 0.82, '#6e4a30', sx * 0.068, -0.018, 0.15, 0, 0, 0, 0.08);
    for (const z of [0.02, 0.27, 0.54]) {
      putCyl(ctx.detail, DM, 0.024, 0.03, 0.46, 5, '#684730', sx * 0.086, -0.17, z, 0, 0, 0, 0.09);
      putCyl(ctx.detail, DM, 0.027, 0.027, 0.03, 5, '#835b3c', sx * 0.086, 0.07, z, 0, 0, 0, 0.08);
    }
  }
  // Crate + mooring post + lamp at the end of the pier.
  putBox(ctx.detail, DM, 0.085, 0.075, 0.085, '#9a7149', -0.035, 0.07, 0.16, 0, 0.35, 0, 0.08);
  putCyl(ctx.detail, DM, 0.015, 0.022, 0.56, 5, '#543a2b', 0.086, 0.29, 0.56, 0, 0, 0, 0.08);
  putBox(ctx.detail, DM, 0.07, 0.028, 0.07, '#3e3129', 0, 0.575, 0.56, 0, 0, 0, 0.05);
  put(ctx.windows, DM, new THREE.BoxGeometry(0.052, 0.068, 0.052), '#ffd27a', mat(0, 0.618, 0.56));
  putBox(ctx.detail, DM, 0.085, 0.025, 0.085, '#df4f3b', 0, 0.664, 0.56, 0, 0, 0, 0.05);
  ctx.addGlow(DM, 0, 0.618, 0.63, '#ffc266', 0.55);

  // --- Info & hit volumes -------------------------------------------------
  const lanternPos = new THREE.Vector3(0, glassY, 0).applyMatrix4(baseM);
  const hitCenter = new THREE.Vector3(0, 0.74, 0).applyMatrix4(baseM);
  ctx.hits.push({ action: 'time', pos: hitCenter, radius: 0.7 });
  ctx.addGlow(baseM, 0, glassY, 0.145, '#ffd27c', 1.25);
  ctx.addGlow(baseM, 0, glassY, 0.15, '#fff1c2', 0.65);

  return { anchor, lanternPos, quat: anchor.quat.clone() };
}

/* -------------------------------------------------------------------------- */
/*  Observatory (gravity)                                                     */
/* -------------------------------------------------------------------------- */

interface ObservatoryInfo {
  anchor: SurfaceAnchor;
  domeCenter: THREE.Vector3;
}

function buildObservatory(ctx: Builder): ObservatoryInfo {
  const anchor = ctx.anchor(frontDir(0.27, 0.49), 0);
  const baseM = mulMat(anchor.matrix, mat(0, -0.06, 0, 0, 0, 0));
  const parts = ctx.detail;

  // Stone terrace + steps.
  putCyl(parts, baseM, 0.41, 0.46, 0.18, 8, '#b5a189', 0, 0.035, 0, 0, 0.12, 0, 0.07);
  putCyl(parts, baseM, 0.39, 0.41, 0.045, 8, '#cdb99e', 0, 0.14, 0, 0, 0.12, 0, 0.05);
  const terraceTop = 0.162;
  for (let i = 0; i < 3; i++) {
    putBox(parts, baseM, 0.26 - i * 0.02, 0.12, 0.11, i === 0 ? '#c7b397' : '#bda98f', 0, 0.085 - i * 0.035, 0.49 + i * 0.095, 0, 0, 0, 0.06);
  }

  // Drum.
  putCyl(parts, baseM, 0.285, 0.3, 0.055, 12, '#b5a188', 0, terraceTop + 0.027, 0, 0, 0, 0, 0.05);
  putCyl(parts, baseM, 0.252, 0.278, 0.265, 12, '#f0e6d0', 0, terraceTop + 0.05 + 0.1325, 0, 0, 0, 0, 0.04);
  putCyl(parts, baseM, 0.274, 0.274, 0.045, 12, '#f8efdb', 0, terraceTop + 0.05 + 0.265 + 0.02, 0, 0, 0, 0, 0.04);
  // Dark base band + pilasters give the drum scale.
  putCyl(parts, baseM, 0.283, 0.288, 0.04, 12, '#2d5965', 0, terraceTop + 0.07, 0, 0, 0, 0, 0.045);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * TAU + Math.PI / 6;
    const px = Math.sin(ang) * 0.266;
    const pz = Math.cos(ang) * 0.266;
    putBox(parts, baseM, 0.036, 0.235, 0.028, '#faf1dd', px, terraceTop + 0.185, pz, 0, ang, 0, 0.04);
  }

  const domeBaseY = terraceTop + 0.05 + 0.265 + 0.045; // top of cornice
  const domeR = 0.272;
  const domeY = domeBaseY + 0.006;
  // Silver-blue faceted dome with lighter top facets.
  const dome = colorize(new THREE.SphereGeometry(domeR, 11, 5, 0, TAU, 0, Math.PI / 2), (_f, cen, out) => {
    const v = cen.clone().normalize();
    const topness = smoothstep(-0.15, 0.8, v.y);
    out.copy(new THREE.Color('#8fafc2')).lerp(new THREE.Color('#e7f0f2'), topness * 0.92);
    out.multiplyScalar(1 + (gRand() - 0.5) * 0.08);
  });
  dome.applyMatrix4(mulMat(baseM, mat(0, domeY, 0)));
  parts.push(dome);
  // Brass collar at the dome base.
  put(parts, baseM, new THREE.TorusGeometry(domeR + 0.008, 0.018, 4, 18), '#cf9f50', mat(0, domeY + 0.006, 0, Math.PI / 2, 0, 0), 0.05);
  putCyl(parts, baseM, 0.292, 0.292, 0.028, 12, '#cf9f50', 0, domeY, 0, 0, 0, 0, 0.05);

  // Observation slit running over the dome toward +Z.
  const slitHalfW = 0.04;
  const slitPos: number[] = [];
  const th0 = 0.08;
  const th1 = 1.28;
  const slitSegs = 5;
  const sr = domeR + 0.007;
  for (let i = 0; i < slitSegs; i++) {
    const a0 = lerp(th0, th1, i / slitSegs);
    const a1 = lerp(th0, th1, (i + 1) / slitSegs);
    const p = (th: number, sign: number): [number, number, number] => [sign * slitHalfW, Math.cos(th) * sr, Math.sin(th) * sr];
    const aL = p(a0, -1);
    const aR = p(a0, 1);
    const bL = p(a1, -1);
    const bR = p(a1, 1);
    // Outward-facing triangles.
    for (const q of [aL, bR, aR, aL, bL, bR]) slitPos.push(q[0], q[1], q[2]);
  }
  const slitGeom = new THREE.BufferGeometry();
  slitGeom.setAttribute('position', new THREE.Float32BufferAttribute(slitPos, 3));
  put(parts, baseM, slitGeom, (_f, _c, out) => out.set('#1c3249').multiplyScalar(1 + (gRand() - 0.5) * 0.08), mat(0, domeY, 0));

  // Brass telescope poking out of the slit.
  const domeCenterLocal = new THREE.Vector3(0, domeY, 0);
  const teleDir = new THREE.Vector3(0, 0.54, 0.84).normalize();
  const teleQ = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, teleDir);
  const teleMid = domeCenterLocal.clone().addScaledVector(teleDir, 0.36);
  put(parts, baseM, new THREE.CylinderGeometry(0.047, 0.06, 0.48, 8, 1), '#cf9d4c', new THREE.Matrix4().compose(teleMid, teleQ, new THREE.Vector3(1, 1, 1)), 0.06);
  const frontPos = domeCenterLocal.clone().addScaledVector(teleDir, 0.36 + 0.22);
  put(parts, baseM, new THREE.CylinderGeometry(0.062, 0.062, 0.04, 8, 1), '#a77c37', new THREE.Matrix4().compose(frontPos, teleQ, new THREE.Vector3(1, 1, 1)), 0.05);
  put(parts, baseM, new THREE.CylinderGeometry(0.05, 0.05, 0.018, 8, 1), '#184a5e', new THREE.Matrix4().compose(frontPos.clone().addScaledVector(teleDir, 0.024), teleQ, new THREE.Vector3(1, 1, 1)), 0.02);
  // Little finder scope mounted above the main tube.
  const finderBase = domeCenterLocal.clone().addScaledVector(teleDir, 0.3).add(new THREE.Vector3(0.075, 0.075, 0));
  const finderMid = finderBase.clone().addScaledVector(teleDir, 0.03);
  put(parts, baseM, new THREE.CylinderGeometry(0.02, 0.026, 0.24, 6, 1), '#d9ae63', new THREE.Matrix4().compose(finderMid, teleQ, new THREE.Vector3(1, 1, 1)), 0.05);
  putBetween(parts, baseM, finderBase, new THREE.Vector3(0, 0.1, 0.03).add(domeCenterLocal), 0.012, 0.012, 5, '#8a6a35', 0.04);

  // Rounded wooden door on the front of the drum.
  const drumFront = 0.275;
  put(ctx.windows, baseM, new THREE.BoxGeometry(0.088, 0.15, 0.024), '#ffd27a', mat(0, terraceTop + 0.165, drumFront - 0.012));
  putBox(parts, baseM, 0.115, 0.165, 0.036, '#5a3927', 0, terraceTop + 0.16, drumFront, 0, 0, 0, 0.06);
  put(ctx.windows, baseM, new THREE.BoxGeometry(0.068, 0.128, 0.034), '#ffd27a', mat(0, terraceTop + 0.155, drumFront + 0.012));
  putCyl(parts, baseM, 0.057, 0.057, 0.045, 8, '#275366', 0, terraceTop + 0.243, drumFront, Math.PI / 2, 0, 0, 0.05);
  putBox(parts, baseM, 0.02, 0.17, 0.045, '#cf9f50', -0.058, terraceTop + 0.165, drumFront + 0.004, 0, 0, 0, 0.04);
  putBox(parts, baseM, 0.02, 0.17, 0.045, '#cf9f50', 0.058, terraceTop + 0.165, drumFront + 0.004, 0, 0, 0, 0.04);
  putCyl(parts, baseM, 0.012, 0.012, 0.02, 6, '#e8b361', 0, terraceTop + 0.16, drumFront + 0.05, Math.PI / 2, 0, 0, 0.02);
  putBox(parts, baseM, 0.19, 0.04, 0.12, '#c6b398', 0, terraceTop + 0.02, drumFront + 0.055, 0, 0, 0, 0.05);
  ctx.addGlow(baseM, 0, terraceTop + 0.19, drumFront + 0.12, '#ffbf66', 0.65);

  // Drum windows (warm) on either side.
  for (const ang of [-1.05, 1.05]) {
    const r = 0.267;
    const WM = mulMat(baseM, mat(Math.sin(ang) * r, terraceTop + 0.24, Math.cos(ang) * r, 0, ang, 0));
    put(ctx.windows, WM, new THREE.BoxGeometry(0.055, 0.078, 0.02), '#ffd27a', mat(0, 0, 0.008));
    put(ctx.detail, WM, new THREE.BoxGeometry(0.012, 0.09, 0.028), '#56463a', mat(0, 0, 0.016), 0.03);
    put(ctx.detail, WM, new THREE.BoxGeometry(0.068, 0.012, 0.028), '#56463a', mat(0, 0, 0.016), 0.03);
    put(ctx.detail, WM, new THREE.BoxGeometry(0.087, 0.018, 0.04), '#f4e9d3', mat(0, -0.051, 0.014), 0.04);
    ctx.addGlow(WM, 0, 0, 0.08, '#ffbe65', 0.44);
  }

  // Telescope lens glint (cool, subtle).
  const lensPlanet = new THREE.Vector3(0.05, 0.54, 0.84).normalize().multiplyScalar(0.36 + 0.24).add(domeCenterLocal).applyMatrix4(baseM);
  ctx.glows.push({ pos: lensPlanet, color: C('#bfe9ff'), size: 0.62 });

  // Brass weather vane on the terrace edge.
  const vaneX = -0.37;
  const vaneZ = 0.12;
  putCyl(parts, baseM, 0.011, 0.016, 0.55, 5, '#8b7045', vaneX, 0.42, vaneZ, 0, 0, 0, 0.05);
  putBox(parts, baseM, 0.16, 0.016, 0.016, '#d2a45a', vaneX, 0.66, vaneZ, 0, 0, 0.25, 0.04);
  put(parts, baseM, new THREE.ConeGeometry(0.03, 0.08, 4), '#e2b664', mat(vaneX + 0.075, 0.676, vaneZ, 0, 0, -Math.PI / 2 + 0.25), 0.03);
  putBox(parts, baseM, 0.085, 0.05, 0.012, '#d2a45a', vaneX - 0.055, 0.648, vaneZ, 0, 0, 0.25, 0.03);

  // Little red-roofed annex on the right side of the terrace.
  const annexAnchor = ctx.anchor(frontDir(0.405, 0.445), -0.01);
  addHouse(ctx, annexAnchor.matrix, {
    w: 0.2, d: 0.17, wallH: 0.155, roofH: 0.125, wall: '#f4e8d0', roof: '#dd503b',
    yaw: 0.2, scale: 0.92, shutters: '#2d5965', chimney: true,
  });

  // Hit volume wraps the dome and telescope.
  const hitCenter = new THREE.Vector3(0, domeY + 0.08, 0.08).applyMatrix4(baseM);
  ctx.hits.push({ action: 'gravity', pos: hitCenter, radius: 0.64 });
  ctx.addHitLocal(baseM, 0, 0, 0, 0.01, 'gravity');

  const domeCenter = new THREE.Vector3(0, domeY, 0).applyMatrix4(baseM);
  return { anchor, domeCenter };
}

/* -------------------------------------------------------------------------- */
/*  Cloud, light beam, boat and celestial geometry                            */
/* -------------------------------------------------------------------------- */

const CLOUD_TOP = palette(['#fffaf0', '#fff5e6', '#fdf8ee', '#fff2dd']);
const CLOUD_MID = palette(['#e9f1f0', '#deeaed', '#f1f4ef', '#d7e5eb']);
const CLOUD_LOW = palette(['#b6ccdc', '#a9c3d4', '#c3d4df', '#9db9cc']);

function buildCloudGeometry(seed: number, scale = 1): THREE.BufferGeometry {
  const rng = mulberry32(seed * 9973 + 17);
  const specs = [
    { x: 0, y: 0.03, z: 0, sx: 0.43, sy: 0.31, sz: 0.36 },
    { x: -0.28, y: 0, z: 0.04, sx: 0.28, sy: 0.24, sz: 0.25 },
    { x: 0.29, y: -0.01, z: -0.02, sx: 0.3, sy: 0.23, sz: 0.25 },
    { x: 0.05, y: 0.14, z: -0.04, sx: 0.24, sy: 0.2, sz: 0.22 },
    { x: -0.14, y: 0.12, z: 0.06, sx: 0.21, sy: 0.18, sz: 0.19 },
    { x: 0.43, y: 0.03, z: 0.05, sx: 0.19, sy: 0.16, sz: 0.17 },
    { x: -0.43, y: 0.03, z: -0.05, sx: 0.2, sy: 0.17, sz: 0.18 },
    { x: -0.02, y: -0.05, z: 0.12, sx: 0.22, sy: 0.17, sz: 0.2 },
  ];
  const parts: THREE.BufferGeometry[] = [];
  const count = 5 + Math.floor(rng() * 3);
  for (let i = 0; i < count; i++) {
    const b = specs[i];
    const g = colorize(new THREE.IcosahedronGeometry(1, 1), (_f, cen, out) => {
      const yy = cen.y + (rng() - 0.5) * 0.2;
      let pal = yy > 0.28 ? CLOUD_TOP : yy > -0.18 ? CLOUD_MID : CLOUD_LOW;
      if (yy > -0.04 && rng() < 0.2) pal = CLOUD_TOP;
      out.copy(pickPalette(pal, rng())).multiplyScalar(1 + (rng() - 0.5) * 0.06);
    });
    const jx = (rng() - 0.5) * 0.05;
    const jy = (rng() - 0.5) * 0.04;
    const jz = (rng() - 0.5) * 0.06;
    g.applyMatrix4(
      mat(b.x + jx, b.y + jy, b.z + jz, (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.7, (rng() - 0.5) * 0.4, b.sx * scale, b.sy * scale, b.sz * scale),
    );
    parts.push(g);
  }
  return mergeParts(parts);
}

function buildBeamGeometry(length = 4.7, maxRadius = 0.82, segments = 16): THREE.BufferGeometry {
  const rings = [
    { s: 0.035, r: 0.035, c: new THREE.Color('#fff2c9') },
    { s: 0.34, r: 0.29, c: new THREE.Color('#e5b066') },
    { s: 1.0, r: maxRadius, c: new THREE.Color('#000000') },
  ];
  const ringPts: Array<Array<{ p: [number, number, number]; c: THREE.Color }>> = rings.map((rg) => {
    const arr: Array<{ p: [number, number, number]; c: THREE.Color }> = [];
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * TAU;
      arr.push({ p: [Math.cos(a) * rg.r, Math.sin(a) * rg.r, rg.s * length], c: rg.c });
    }
    return arr;
  });
  const pos: number[] = [];
  const col: number[] = [];
  const pushV = (v: { p: [number, number, number]; c: THREE.Color }): void => {
    pos.push(v.p[0], v.p[1], v.p[2]);
    col.push(v.c.r, v.c.g, v.c.b);
  };
  for (let i = 0; i < ringPts.length - 1; i++) {
    for (let j = 0; j < segments; j++) {
      const j2 = (j + 1) % segments;
      const a = ringPts[i][j];
      const b = ringPts[i][j2];
      const c = ringPts[i + 1][j];
      const d = ringPts[i + 1][j2];
      pushV(a); pushV(c); pushV(b);
      pushV(b); pushV(c); pushV(d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function quadPart(parts: THREE.BufferGeometry[], p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, color: ColorInput, variation = 0.05): void {
  const arr = [
    p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z,
    p0.x, p0.y, p0.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  parts.push(colorize(g, color, variation));
}

function triPart(parts: THREE.BufferGeometry[], p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, color: ColorInput, variation = 0.04): void {
  const arr = [p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  parts.push(colorize(g, color, variation));
}

function sailTri(parts: THREE.BufferGeometry[], p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, color: ColorInput, zOff = 0.01): void {
  const f0 = new THREE.Vector3(p0.x, p0.y, zOff);
  const f1 = new THREE.Vector3(p1.x, p1.y, zOff);
  const f2 = new THREE.Vector3(p2.x, p2.y, zOff);
  const b0 = new THREE.Vector3(p0.x, p0.y, -zOff);
  const b1 = new THREE.Vector3(p1.x, p1.y, -zOff);
  const b2 = new THREE.Vector3(p2.x, p2.y, -zOff);
  triPart(parts, f0, f1, f2, color, 0.035);
  triPart(parts, b0, b2, b1, color, 0.035);
}

function sailQuad(parts: THREE.BufferGeometry[], p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, color: ColorInput, zOff = 0.013): void {
  const f = [p0, p1, p2, p3].map((p) => new THREE.Vector3(p.x, p.y, zOff));
  quadPart(parts, f[0], f[1], f[2], f[3], color, 0.035);
  const b = [p0, p1, p2, p3].map((p) => new THREE.Vector3(p.x, p.y, -zOff));
  quadPart(parts, b[0], b[3], b[2], b[1], color, 0.035);
}

function buildBoatGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const I = new THREE.Matrix4();
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  interface Sec { x: number; wt: number; wb: number; yt: number; yb: number; yd: number }
  const secs: Sec[] = [
    { x: -0.33, wt: 0.078, wb: 0.03, yt: 0.06, yb: -0.035, yd: 0.07 },
    { x: -0.17, wt: 0.112, wb: 0.045, yt: 0.072, yb: -0.058, yd: 0.08 },
    { x: 0.08, wt: 0.1, wb: 0.04, yt: 0.078, yb: -0.05, yd: 0.086 },
    { x: 0.26, wt: 0.062, wb: 0.022, yt: 0.09, yb: -0.012, yd: 0.094 },
    { x: 0.39, wt: 0.008, wb: 0.003, yt: 0.108, yb: 0.035, yd: 0.104 },
  ];
  const hullCol = '#cb4a38';
  const hullDark = '#93372d';
  const deckCol = '#f0dcb6';
  for (let i = 0; i < secs.length - 1; i++) {
    const s = secs[i];
    const t = secs[i + 1];
    // +Z hull side.
    quadPart(parts, v(s.x, s.yt, s.wt), v(s.x, s.yb, s.wb), v(t.x, t.yb, t.wb), v(t.x, t.yt, t.wt), hullCol, 0.07);
    // -Z hull side.
    quadPart(parts, v(s.x, s.yt, -s.wt), v(t.x, t.yt, -t.wt), v(t.x, t.yb, -t.wb), v(s.x, s.yb, -s.wb), hullCol, 0.07);
    // Bottom.
    quadPart(parts, v(s.x, s.yb, s.wb), v(t.x, t.yb, -t.wb), v(t.x, t.yb, t.wb), v(s.x, s.yb, -s.wb), hullDark, 0.07);
    // Deck.
    quadPart(parts, v(s.x, s.yd, -s.wt), v(t.x, t.yd, t.wt), v(t.x, t.yd, -t.wt), v(s.x, s.yd, s.wt), deckCol, 0.05);
    // Cream gunwale trim along both sides.
    quadPart(parts, v(s.x, s.yd - 0.004, s.wt + 0.004), v(t.x, t.yd - 0.004, t.wt + 0.004), v(t.x, t.yt - 0.018, t.wt + 0.004), v(s.x, s.yt - 0.018, s.wt + 0.004), '#f7e7c7', 0.03);
    quadPart(parts, v(s.x, s.yd - 0.004, -s.wt - 0.004), v(s.x, s.yt - 0.018, -s.wt - 0.004), v(t.x, t.yt - 0.018, -t.wt - 0.004), v(t.x, t.yd - 0.004, -t.wt - 0.004), '#f7e7c7', 0.03);
  }
  // Transom.
  const st = secs[0];
  quadPart(parts, v(st.x, st.yd, -st.wt), v(st.x, st.yd, st.wt), v(st.x, st.yb, st.wb), v(st.x, st.yb, -st.wb), '#b33f31', 0.07);
  // Little stern cabin.
  putBox(parts, I, 0.125, 0.086, 0.115, '#f3e4c6', -0.2, 0.125, 0, 0, 0, 0, 0.04);
  putBox(parts, I, 0.15, 0.028, 0.138, '#db4f3b', -0.2, 0.181, 0, 0, 0, 0, 0.05);
  putBox(parts, I, 0.04, 0.036, 0.014, '#ffd27a', -0.2, 0.138, 0.062, 0, 0, 0, 0.0);
  putBox(parts, I, 0.038, 0.034, 0.016, '#5a3927', -0.2, 0.138, 0.066, 0, 0, 0, 0.0);
  // Mast, boom, bowsprit.
  putBetween(parts, I, v(0.06, 0.075, 0), v(0.06, 0.76, 0), 0.019, 0.012, 6, '#6e4b31', 0.08);
  putBetween(parts, I, v(0.06, 0.175, 0), v(-0.43, 0.205, 0), 0.015, 0.011, 5, '#6e4b31', 0.08);
  putBetween(parts, I, v(0.38, 0.1, 0), v(0.52, 0.135, 0), 0.014, 0.008, 5, '#6e4b31', 0.08);
  // Sails: a full cream mainsail with a coral stripe, a jib, and a little pennant.
  const T = v(0.06, 0.75, 0);
  const M = v(0.06, 0.165, 0);
  const Cl = v(-0.43, 0.205, 0);
  sailTri(parts, T, Cl, M, '#fff6e2', 0.01);
  sailQuad(parts, v(-0.286, 0.355, 0), v(0.06, 0.355, 0), v(0.06, 0.275, 0), v(-0.342, 0.275, 0), '#e6553e', 0.013);
  sailTri(parts, v(0.06, 0.685, 0), v(0.47, 0.12, 0), v(0.075, 0.175, 0), '#fbeed6', 0.008);
  sailTri(parts, v(0.06, 0.76, 0), v(0.22, 0.725, 0), v(0.06, 0.68, 0), '#e5543d', 0.007);
  // Tiny rowboat / dinghy tied behind.
  return mergeParts(parts);
}

function buildBoatWakeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const y = -0.042;
  const v = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  for (const side of [-1, 1]) {
    const a = [v(-0.33, 0.025 * side), v(-0.58, 0.075 * side), v(-0.86, 0.15 * side), v(-1.15, 0.25 * side)];
    const b = [v(-0.33, 0.045 * side), v(-0.58, 0.115 * side), v(-0.86, 0.21 * side), v(-1.15, 0.35 * side)];
    for (let i = 0; i < a.length - 1; i++) {
      quadPart(parts, a[i], a[i + 1], b[i + 1], b[i], '#e1fff9', 0.0);
    }
  }
  // Small bright curve under the bow.
  quadPart(parts, v(0.42, -0.03), v(0.5, 0.01), v(0.5, -0.01), v(0.42, 0.03), '#e9fffb', 0.0);
  return mergeParts(parts);
}

function makeCrescentGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, 0.3, 85.1 * DEG, 316.9 * DEG, false);
  shape.absarc(0.13, 0.05, 0.27, -70.7 * DEG, 110.4 * DEG, true);
  return new THREE.ShapeGeometry(shape, 10);
}

function makeGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.24)');
  g.addColorStop(0.78, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* -------------------------------------------------------------------------- */
/*  Public factory                                                            */
/* -------------------------------------------------------------------------- */

export function createPlanet(canvas: HTMLCanvasElement, open: (id: string) => void): PlanetController {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.style.cursor = 'grab';
  canvas.style.outline = 'none';

  const scene = new THREE.Scene();
  const FOV = 31;
  const TARGET_FRACTION = 0.74;
  const CAM_ELEV = 6.2 * DEG;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 150);

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = -0.105;
  scene.add(tiltGroup);
  const spinGroup = new THREE.Group();
  tiltGroup.add(spinGroup);

  /* ------------------------------ Terrain ------------------------------- */

  const { land, ocean } = createTerrainGeometries();

  const oceanMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.35,
    metalness: 0.03,
    emissive: new THREE.Color('#0b7d95'),
    emissiveIntensity: 0.25,
  });
  const oceanMesh = new THREE.Mesh(ocean, oceanMat);
  oceanMesh.receiveShadow = true;
  spinGroup.add(oceanMesh);

  const landMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.87,
    metalness: 0.0,
  });
  const landMesh = new THREE.Mesh(land, landMat);
  landMesh.castShadow = true;
  landMesh.receiveShadow = true;
  spinGroup.add(landMesh);

  /* ----------------------------- Structures ----------------------------- */

  const ctx: Builder = {
    detail: [],
    windows: [],
    glows: [],
    hits: [],
    anchor: (dir, extraUp = 0, frontHint = FACE_HINT, radial?) => makeAnchor(dir, extraUp, frontHint, radial),
    coast: (center, toward, extraUp = 0) => coastAnchor(center, toward, extraUp),
    addGlow: (base, x, y, z, color, size) => {
      ctx.glows.push({ pos: new THREE.Vector3(x, y, z).applyMatrix4(base), color: new THREE.Color(color), size });
    },
    addHitLocal: (base, x, y, z, radius, action) => {
      ctx.hits.push({ action, pos: new THREE.Vector3(x, y, z).applyMatrix4(base), radius });
    },
    addHitWorld: (pos, radius, action) => {
      ctx.hits.push({ action, pos: pos.clone(), radius });
    },
  };

  const treeInfo = buildSpecialTree(ctx, mulberry32(0x7ee1));
  const lighthouseInfo = buildLighthouse(ctx, mulberry32(0x11a9));
  buildObservatory(ctx);
  buildVillage(ctx, mulberry32(0x114a));
  scatterForests(ctx, mulberry32(0xf0e5));
  scatterBushes(ctx, mulberry32(0xb055));
  scatterRocks(ctx, mulberry32(0x0c5e));

  const detailMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.82,
    metalness: 0.02,
  });
  const detailMesh = new THREE.Mesh(mergeParts(ctx.detail), detailMat);
  detailMesh.castShadow = true;
  detailMesh.receiveShadow = true;
  spinGroup.add(detailMesh);

  const windowMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.4,
    metalness: 0.0,
    emissive: new THREE.Color('#ff9f40'),
    emissiveIntensity: 1.35,
  });
  const windowMesh = new THREE.Mesh(mergeParts(ctx.windows), windowMat);
  spinGroup.add(windowMesh);

  /* ------------------------------- Hits --------------------------------- */

  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitTargets: THREE.Mesh[] = [];
  const hitsByAction = new Map<string, HitSpec[]>();
  for (const h of ctx.hits) {
    const arr = hitsByAction.get(h.action) ?? [];
    arr.push(h);
    hitsByAction.set(h.action, arr);
  }
  for (const [action, list] of hitsByAction) {
    const geoms = list.map((h) =>
      new THREE.SphereGeometry(h.radius, 12, 8).toNonIndexed().translate(h.pos.x, h.pos.y, h.pos.z),
    );
    const hm = new THREE.Mesh(mergePositions(geoms), hitMat);
    hm.userData.action = action;
    hm.frustumCulled = false;
    spinGroup.add(hm);
    hitTargets.push(hm);
  }

  /* ------------------------------ Glow points ---------------------------- */

  const glowGeom = new THREE.BufferGeometry();
  {
    const n = ctx.glows.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    ctx.glows.forEach((g, i) => {
      pos[i * 3] = g.pos.x;
      pos[i * 3 + 1] = g.pos.y;
      pos[i * 3 + 2] = g.pos.z;
      col[i * 3] = g.color.r;
      col[i * 3 + 1] = g.color.g;
      col[i * 3 + 2] = g.color.b;
      size[i] = g.size;
    });
    glowGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    glowGeom.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    glowGeom.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  }
  const glowMat = new THREE.ShaderMaterial({
    uniforms: {
      uScale: { value: 1 },
      uOpacity: { value: 0.24 },
    },
    vertexShader: `
      attribute float aSize;
      attribute vec3 aColor;
      uniform float uScale;
      varying vec3 vColor;
      void main() {
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 2.2);
        gl_FragColor = vec4(vColor, a * uOpacity);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const glowPoints = new THREE.Points(glowGeom, glowMat);
  glowPoints.frustumCulled = false;
  glowPoints.renderOrder = 4;
  spinGroup.add(glowPoints);

  /* ------------------------------- Halo --------------------------------- */

  const haloMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#66e9ff') },
      uOpacity: { value: 0.5 },
    },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(clamp(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.7);
        gl_FragColor = vec4(uColor, f * uOpacity);
        #include <colorspace_fragment>
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const haloMesh = new THREE.Mesh(new THREE.SphereGeometry(R * 1.115, 40, 28), haloMat);
  haloMesh.renderOrder = 1;
  spinGroup.add(haloMesh);

  /* ----------------------------- Lighthouse beam ------------------------- */

  const beamMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.04,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const beamHalf = buildBeamGeometry();
  const beamGeom = mergeParts([beamHalf, beamHalf.clone().rotateY(Math.PI)]);
  const beamAnchor = new THREE.Group();
  beamAnchor.position.copy(lighthouseInfo.lanternPos);
  beamAnchor.quaternion.copy(lighthouseInfo.quat);
  spinGroup.add(beamAnchor);
  const beamSpin = new THREE.Group();
  beamSpin.rotation.y = 0.6;
  beamAnchor.add(beamSpin);
  const beamMesh = new THREE.Mesh(beamGeom, beamMat);
  beamMesh.frustumCulled = false;
  beamMesh.renderOrder = 2;
  beamSpin.add(beamMesh);

  /* ------------------------------- Clouds -------------------------------- */

  const cloudMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
    metalness: 0.0,
    emissive: new THREE.Color('#fff4e4'),
    emissiveIntensity: 0.04,
  });
  const cloudOrbitDefs = [
    {
      r: 5.7, rx: -0.32, rz: 0.09, speed: 0.034,
      clusters: [{ a: 0.52, s: 1.0, seed: 11 }, { a: 2.45, s: 0.78, seed: 12 }, { a: 3.92, s: 0.9, seed: 13 }, { a: 5.55, s: 0.86, seed: 14 }],
    },
    {
      r: 5.95, rx: 0.26, rz: -0.15, speed: -0.028,
      clusters: [{ a: 0.42, s: 1.02, seed: 21 }, { a: 2.35, s: 0.8, seed: 22 }, { a: 4.65, s: 0.9, seed: 23 }],
    },
    {
      r: 6.15, rx: -0.14, rz: 0.42, speed: 0.024,
      clusters: [{ a: 0.14, s: 0.86, seed: 31 }, { a: 2.86, s: 0.82, seed: 32 }, { a: 4.8, s: 0.9, seed: 33 }],
    },
  ];
  const cloudOrbits: Array<{ group: THREE.Group; speed: number }> = [];
  const cloudMeshes: THREE.Mesh[] = [];
  for (const def of cloudOrbitDefs) {
    const orbitGroup = new THREE.Group();
    orbitGroup.rotation.order = 'YXZ';
    orbitGroup.rotation.x = def.rx;
    orbitGroup.rotation.z = def.rz;
    spinGroup.add(orbitGroup);
    const parts: THREE.BufferGeometry[] = [];
    for (const c of def.clusters) {
      const cg = buildCloudGeometry(c.seed, c.s);
      cg.applyMatrix4(mat(def.r * Math.cos(c.a), 0, def.r * Math.sin(c.a), 0, (c.seed * 0.61) % TAU, 0));
      parts.push(cg);
    }
    const mesh = new THREE.Mesh(mergeParts(parts), cloudMat);
    mesh.castShadow = true;
    orbitGroup.add(mesh);
    cloudMeshes.push(mesh);
    cloudOrbits.push({ group: orbitGroup, speed: def.speed });
  }

  /* ------------------------------ Sea ripples ---------------------------- */

  const foamParts: THREE.BufferGeometry[] = [];
  const addWavelet = (p: THREE.Vector3, size: number): void => {
    if (landField(p) > -0.12) return;
    const a = makeAnchor(p, 0, FACE_HINT, R + 0.088);
    const local = (lx: number, lz: number): THREE.Vector3 => new THREE.Vector3(lx * size, 0, lz * size).applyMatrix4(a.matrix);
    quadPart(foamParts, local(-1.0, 0.12), local(-0.88, 0.3), local(0, -0.16), local(0, -0.4), '#ddfffa', 0);
    quadPart(foamParts, local(1.0, 0.12), local(0, -0.4), local(0, -0.16), local(0.88, 0.3), '#ddfffa', 0);
  };
  for (const [x, y, s] of [
    [0.02, -0.34, 0.1], [0.2, -0.51, 0.09], [0.3, -0.46, 0.075], [0.02, -0.14, 0.075],
    [0.25, -0.11, 0.065], [0.34, -0.55, 0.08], [0.2, -0.27, 0.06], [0.64, -0.44, 0.085],
    [0.11, 0.34, 0.075], [0.4, 0.22, 0.06], [-0.02, -0.12, 0.055], [-0.08, -0.62, 0.075],
    [0.45, -0.19, 0.06], [-0.03, 0.45, 0.06], [0.57, -0.44, 0.07],
  ] as [number, number, number][]) {
    addWavelet(frontDir(x, y), s);
  }
  for (const [x, y, z, s] of [
    [-0.35, 0.42, -0.84, 0.1], [0.15, 0.05, -0.97, 0.09], [0.5, -0.25, -0.83, 0.09],
    [-0.15, -0.6, -0.78, 0.09], [0.05, 0.55, -0.82, 0.08],
  ] as [number, number, number, number][]) {
    addWavelet(sphereDir(x, y, z), s);
  }
  const foamMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const foamMesh = new THREE.Mesh(mergeParts(foamParts), foamMat);
  foamMesh.renderOrder = 1;
  spinGroup.add(foamMesh);

  /* -------------------------------- Boat --------------------------------- */

  const glowTexture = makeGlowTexture();
  const boatPivot = new THREE.Group();
  spinGroup.add(boatPivot);
  const boatMesh = new THREE.Mesh(buildBoatGeometry(), detailMat);
  boatMesh.castShadow = true;
  boatPivot.add(boatMesh);
  const wakeMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const wakeMesh = new THREE.Mesh(buildBoatWakeGeometry(), wakeMat);
  wakeMesh.renderOrder = 1;
  boatPivot.add(wakeMesh);
  const boatLampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe29a'), toneMapped: false });
  const boatLamp = new THREE.Mesh(new THREE.IcosahedronGeometry(0.026, 0), boatLampMat);
  boatLamp.position.set(-0.2, 0.216, 0.072);
  boatPivot.add(boatLamp);
  const boatSpriteMat = new THREE.SpriteMaterial({
    map: glowTexture,
    color: new THREE.Color('#ffc66e'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.26,
    toneMapped: false,
  });
  const boatSprite = new THREE.Sprite(boatSpriteMat);
  boatSprite.position.set(-0.2, 0.225, 0.1);
  boatSprite.scale.set(0.46, 0.46, 1);
  boatPivot.add(boatSprite);

  const boatBaseDir = frontDir(0.085, -0.42);
  const boatHeading = new THREE.Vector3(1, 0, 0).addScaledVector(boatBaseDir, -boatBaseDir.x).normalize();
  const boatSide = new THREE.Vector3().crossVectors(boatHeading, boatBaseDir).normalize();
  const boatBaseQuat = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(boatHeading, boatBaseDir, boatSide),
  );

  /* ----------------------------- Fireflies ------------------------------- */

  const flyRng = mulberry32(0xf1ef);
  const flyGeom = new THREE.BufferGeometry();
  {
    const n = 24;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const phase = new Float32Array(n);
    const flyPalette = palette(['#eaff9c', '#c8ffd8', '#ffe98a', '#b8ffe8']);
    const ta = treeInfo.anchor;
    for (let i = 0; i < n; i++) {
      const lx = (flyRng() * 2 - 1) * 0.62;
      const ly = 0.36 + flyRng() * 1.06;
      const lz = 0.16 + flyRng() * 0.48;
      const p = ta.pos.clone().addScaledVector(ta.right, lx).addScaledVector(ta.up, ly).addScaledVector(ta.front, lz);
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      const c = pickPalette(flyPalette, flyRng());
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      size[i] = 0.04 + flyRng() * 0.05;
      phase[i] = flyRng() * TAU;
    }
    flyGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    flyGeom.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    flyGeom.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    flyGeom.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  }
  const fireflyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScale: { value: 1 },
      uOpacity: { value: 0.16 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uScale;
      varying vec3 vColor;
      varying float vTw;
      void main() {
        vColor = aColor;
        vec3 p = position;
        p.x += sin(uTime * 0.55 + aPhase) * 0.075;
        p.y += sin(uTime * 0.82 + aPhase * 2.1) * 0.07;
        p.z += cos(uTime * 0.47 + aPhase * 1.4) * 0.07;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vTw = 0.62 + 0.38 * sin(uTime * 1.7 + aPhase * 9.0);
        gl_PointSize = aSize * uScale * (0.8 + 0.25 * vTw) / max(1.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vTw;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 2.0);
        gl_FragColor = vec4(vColor, a * uOpacity * vTw);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const fireflyPoints = new THREE.Points(flyGeom, fireflyMat);
  fireflyPoints.frustumCulled = false;
  fireflyPoints.renderOrder = 5;
  spinGroup.add(fireflyPoints);

  /* ----------------------------- Star dust ------------------------------- */

  const starRng = mulberry32(0x57a25);
  const starGeom = new THREE.BufferGeometry();
  {
    const n = 96;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const phase = new Float32Array(n);
    const starPal = palette(['#ffffff', '#d7edff', '#fff0d4', '#a9e8ff', '#e1e2ff', '#ffe2a8']);
    for (let i = 0; i < n; i++) {
      const ang = starRng() * TAU;
      const z = -10 + starRng() * 11.4;
      const rad = 5.55 + Math.max(0, -z) * 0.21 + Math.pow(starRng(), 0.75) * 3.2;
      pos[i * 3] = Math.cos(ang) * rad;
      pos[i * 3 + 1] = Math.sin(ang) * rad;
      pos[i * 3 + 2] = z;
      const c = pickPalette(starPal, starRng());
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      size[i] = 1.1 + Math.pow(starRng(), 2.0) * 2.2;
      phase[i] = starRng() * 10;
    }
    starGeom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeom.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    starGeom.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    starGeom.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  }
  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uOpacity: { value: 0.28 },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aPhase;
      attribute vec3 aColor;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTw;
      void main() {
        vColor = aColor;
        float tw = 0.62 + 0.38 * sin(uTime * (0.7 + fract(aPhase) * 1.2) + aPhase * 17.0);
        vTw = tw;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (0.78 + 0.22 * tw);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vTw;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
        float a = pow(max(0.0, 1.0 - d), 2.0);
        gl_FragColor = vec4(vColor, a * uOpacity * vTw);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const starPoints = new THREE.Points(starGeom, starMat);
  starPoints.frustumCulled = false;
  starPoints.renderOrder = 3;
  scene.add(starPoints);

  /* ----------------------------- Sun & Moon ------------------------------ */

  const celestial = new THREE.Group();
  celestial.position.set(4.08, 4.0, -0.7);
  scene.add(celestial);

  const sunPal = palette(['#ffb24b', '#ffc45e', '#ffd77e', '#ffe7a3', '#ffa03f', '#ffe08e']);
  const sunGeom = colorize(new THREE.IcosahedronGeometry(0.31, 1), (_f, cen, out) => {
    const v = cen.clone().normalize();
    const lum = clamp(0.5 + v.y * 0.32 + v.z * 0.3 + v.x * 0.12 + (gRand() - 0.5) * 0.36, 0, 0.999);
    out.copy(pickPalette(sunPal, lum));
  });
  const sunMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, toneMapped: false });
  const sunMesh = new THREE.Mesh(sunGeom, sunMat);
  const sunGroup = new THREE.Group();
  sunGroup.add(sunMesh);
  const sunSpriteMat = new THREE.SpriteMaterial({
    map: glowTexture,
    color: new THREE.Color('#ffc86f'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.78,
    toneMapped: false,
  });
  const sunSprite = new THREE.Sprite(sunSpriteMat);
  sunSprite.scale.set(2.5, 2.5, 1);
  sunSprite.position.set(0, 0, -0.08);
  sunGroup.add(sunSprite);
  celestial.add(sunGroup);

  const moonGroup = new THREE.Group();
  moonGroup.visible = false;
  const moonMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#eef2ff'),
    transparent: true,
    opacity: 0,
    toneMapped: false,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const moonMesh = new THREE.Mesh(makeCrescentGeometry(), moonMat);
  moonMesh.rotation.z = 0.24;
  moonMesh.scale.setScalar(1.1);
  moonGroup.add(moonMesh);
  const moonSpriteMat = new THREE.SpriteMaterial({
    map: glowTexture,
    color: new THREE.Color('#bad2ff'),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0,
    toneMapped: false,
  });
  const moonSprite = new THREE.Sprite(moonSpriteMat);
  moonSprite.scale.set(1.9, 1.9, 1);
  moonSprite.position.set(0, 0, -0.08);
  moonGroup.add(moonSprite);
  celestial.add(moonGroup);

  /* ------------------------------- Lights -------------------------------- */

  const hemiLight = new THREE.HemisphereLight(0xe1f5ff, 0x7c8d62, 1.0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff0d2, 3.05);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -7.8;
  keyLight.shadow.camera.right = 7.8;
  keyLight.shadow.camera.top = 7.8;
  keyLight.shadow.camera.bottom = -7.8;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 60;
  keyLight.shadow.camera.updateProjectionMatrix();
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.035;
  keyLight.shadow.radius = 2.4;
  keyLight.target.position.set(0, 0, 0);
  scene.add(keyLight);
  scene.add(keyLight.target);

  const fillLight = new THREE.DirectionalLight(0xbfe7ff, 0.55);
  scene.add(fillLight);

  const lighthouseLight = new THREE.PointLight(0xffb45c, 0, 4.8, 2);
  lighthouseLight.position.copy(lighthouseInfo.lanternPos);
  spinGroup.add(lighthouseLight);
  const villageLightPos = makeAnchor(frontDir(-0.245, 0.02), 0.42).pos;
  const villageLight = new THREE.PointLight(0xffa55e, 0, 3.8, 2);
  villageLight.position.copy(villageLightPos);
  spinGroup.add(villageLight);
  const treeLight = new THREE.PointLight(0xd9ff8e, 0, 3.4, 2);
  treeLight.position
    .copy(treeInfo.anchor.pos)
    .addScaledVector(treeInfo.anchor.up, 0.95)
    .addScaledVector(treeInfo.anchor.front, 0.5);
  spinGroup.add(treeLight);

  const dayKeyPos = new THREE.Vector3(-0.45, 0.72, 0.85).normalize().multiplyScalar(26);
  const nightKeyPos = new THREE.Vector3(0.42, 0.7, 0.78).normalize().multiplyScalar(26);
  const dayFillPos = new THREE.Vector3(0.85, 0.25, 0.5).normalize().multiplyScalar(20);
  const nightFillPos = new THREE.Vector3(-0.7, 0.3, 0.55).normalize().multiplyScalar(20);
  const dayKeyColor = C('#fff0d2');
  const nightKeyColor = C('#a2c0ff');
  const dayFillColor = C('#bfe7ff');
  const nightFillColor = C('#5777e0');
  const dayHemiSky = C('#e1f5ff');
  const dayHemiGround = C('#7c8d62');
  const nightHemiSky = C('#4f6cb8');
  const nightHemiGround = C('#18264c');
  const dayOceanEmissive = C('#0b7d95');
  const nightOceanEmissive = C('#0c4a78');
  const dayCloudEmissive = C('#fff4e4');
  const nightCloudEmissive = C('#3c5299');
  const dayHalo = C('#66e9ff');
  const nightHalo = C('#6a8dff');

  let elapsed = 0;
  let nightMix = 0;
  let nightTarget = 0;

  const applyLighting = (n: number): void => {
    keyLight.position.copy(dayKeyPos).lerp(nightKeyPos, n).normalize().multiplyScalar(26);
    keyLight.color.copy(dayKeyColor).lerp(nightKeyColor, n);
    keyLight.intensity = lerp(3.05, 1.58, n);
    fillLight.position.copy(dayFillPos).lerp(nightFillPos, n);
    fillLight.color.copy(dayFillColor).lerp(nightFillColor, n);
    fillLight.intensity = lerp(0.55, 0.38, n);
    hemiLight.color.copy(dayHemiSky).lerp(nightHemiSky, n);
    hemiLight.groundColor.copy(dayHemiGround).lerp(nightHemiGround, n);
    hemiLight.intensity = lerp(1.0, 0.74, n);

    windowMat.emissiveIntensity = lerp(1.35, 4.7, n);
    glowMat.uniforms.uOpacity.value = lerp(0.24, 1.0, n) * (0.96 + 0.04 * Math.sin(elapsed * 2.1));
    beamMat.opacity = lerp(0.035, 0.88, n);
    oceanMat.emissive.copy(dayOceanEmissive).lerp(nightOceanEmissive, n);
    oceanMat.emissiveIntensity = lerp(0.25, 0.19, n);
    cloudMat.emissive.copy(dayCloudEmissive).lerp(nightCloudEmissive, n);
    cloudMat.emissiveIntensity = lerp(0.04, 0.2, n);
    haloMat.uniforms.uColor.value.copy(dayHalo).lerp(nightHalo, n);
    haloMat.uniforms.uOpacity.value = lerp(0.5, 0.44, n);
    starMat.uniforms.uOpacity.value = lerp(0.28, 0.9, n);
    fireflyMat.uniforms.uOpacity.value = lerp(0.16, 0.95, n);

    lighthouseLight.intensity = n * 3.2;
    villageLight.intensity = n * 1.9;
    treeLight.intensity = n * 1.6;

    boatSpriteMat.opacity = lerp(0.26, 0.95, n);
    sunMat.opacity = 1 - n;
    sunSpriteMat.opacity = (1 - n) * 0.78;
    moonMat.opacity = n;
    moonSpriteMat.opacity = n * 0.42;
    sunGroup.visible = n < 0.995;
    moonGroup.visible = n > 0.005;
    renderer.toneMappingExposure = lerp(1.06, 1.0, n);
  };

  /* ------------------------------ Resize --------------------------------- */

  let dpr = 1;

  const resize = (): void => {
    const parent = canvas.parentElement;
    const rect = canvas.getBoundingClientRect();
    let w = rect.width;
    let h = rect.height;
    if (!(w > 0) || !(h > 0)) {
      w = parent?.clientWidth || 640;
      h = parent?.clientHeight || 640;
    }
    w = Math.max(1, w);
    h = Math.max(1, h);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);

    camera.aspect = w / h;
    const halfFov = (FOV * DEG) / 2;
    const fitTan = Math.min(Math.tan(halfFov), Math.tan(halfFov) * camera.aspect);
    const dist = R / Math.sin(Math.atan(TARGET_FRACTION * fitTan));
    camera.position.set(0, Math.sin(CAM_ELEV) * dist, Math.cos(CAM_ELEV) * dist);
    camera.near = 0.1;
    camera.far = 150;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const scale = (h * dpr * 0.5) / Math.tan(halfFov);
    glowMat.uniforms.uScale.value = scale;
    fireflyMat.uniforms.uScale.value = scale;
    starMat.uniforms.uPixelRatio.value = dpr;
  };

  resize();
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => resize());
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    ro.observe(canvas);
  }
  window.addEventListener('resize', resize);

  /* --------------------------- Picking + input ---------------------------- */

  const pickObjects: THREE.Object3D[] = [
    ...hitTargets,
    oceanMesh,
    landMesh,
    detailMesh,
    windowMesh,
    boatMesh,
    ...cloudMeshes,
  ];
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();

  const pickAction = (clientX: number, clientY: number): string | null => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    camera.updateMatrixWorld();
    spinGroup.updateMatrixWorld(true);
    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObjects(pickObjects, false);
    if (hits.length === 0) return null;
    const obj = hits[0].object;
    const action = obj.userData?.action;
    return typeof action === 'string' ? action : null;
  };

  let autoSpin = true;
  let userPaused = false;
  let isDown = false;
  let dragging = false;
  let pointerId: number | null = null;
  let moved = false;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let downAt = 0;
  let lastMoveAt = 0;
  let hoverAction: string | null = null;
  const MIN_PITCH = -0.72;
  const MAX_PITCH = 0.8;
  const SPIN_SPEED = 0.036;

  let yaw = 0;
  let pitch = 0;
  let velYaw = 0;
  let velPitch = 0;

  const onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isDown) return;
    isDown = true;
    dragging = true;
    pointerId = e.pointerId;
    moved = false;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    downAt = performance.now();
    lastMoveAt = downAt;
    velYaw = 0;
    velPitch = 0;
    userPaused = true;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    canvas.style.cursor = 'grabbing';
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (isDown && e.pointerId === pointerId) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!moved && Math.hypot(e.clientX - downX, e.clientY - downY) > 5) moved = true;
      if (moved) {
        const now = performance.now();
        const dtm = Math.max(0.008, (now - lastMoveAt) / 1000);
        lastMoveAt = now;
        const yawDelta = dx * 0.006;
        const pitchDelta = dy * 0.005;
        yaw += yawDelta;
        pitch = clamp(pitch + pitchDelta, MIN_PITCH, MAX_PITCH);
        const vy = yawDelta / dtm;
        const vp = pitchDelta / dtm;
        velYaw = clamp(lerp(velYaw, vy, 0.6), -2.8, 2.8);
        velPitch = clamp(lerp(velPitch, vp, 0.6), -1.4, 1.4);
      }
      e.preventDefault();
      return;
    }
    if (!isDown) {
      const act = pickAction(e.clientX, e.clientY);
      if (act !== hoverAction) {
        hoverAction = act;
        canvas.style.cursor = act ? 'pointer' : 'grab';
      }
    }
  };

  const endPointer = (e: PointerEvent): void => {
    if (!isDown || e.pointerId !== pointerId) return;
    const wasClick = !moved && performance.now() - downAt < 650;
    isDown = false;
    dragging = false;
    pointerId = null;
    try {
      canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (wasClick) {
      const act = pickAction(e.clientX, e.clientY);
      hoverAction = act;
      canvas.style.cursor = act ? 'pointer' : 'grab';
      velYaw = 0;
      velPitch = 0;
      if (act && typeof open === 'function') open(act);
    } else {
      const idle = performance.now() - lastMoveAt;
      const kf = clamp(1 - idle / 150, 0, 1);
      velYaw *= kf;
      velPitch *= kf;
      canvas.style.cursor = 'grab';
    }
  };

  const cancelPointer = (e?: PointerEvent): void => {
    if (!isDown) return;
    if (e && pointerId !== null && e.pointerId !== pointerId) return;
    isDown = false;
    dragging = false;
    pointerId = null;
    velYaw = 0;
    velPitch = 0;
    canvas.style.cursor = 'grab';
  };

  const onPointerLeave = (): void => {
    if (!isDown) {
      hoverAction = null;
      canvas.style.cursor = 'grab';
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  canvas.addEventListener('pointerup', endPointer, { passive: false });
  canvas.addEventListener('pointercancel', cancelPointer);
  canvas.addEventListener('lostpointercapture', cancelPointer);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', () => cancelPointer());

  /* ------------------------------ Animation ------------------------------- */

  const tmpQy = new THREE.Quaternion();
  const tmpQr = new THREE.Quaternion();
  const tmpAxisX = new THREE.Vector3(1, 0, 0);
  let lastTime = performance.now();

  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.0001, (now - lastTime) / 1000));
    lastTime = now;
    elapsed += dt;

    nightMix = damp(nightMix, nightTarget, 3.8, dt);
    if (Math.abs(nightMix - nightTarget) < 0.0005) nightMix = nightTarget;
    applyLighting(nightMix);

    if (!dragging) {
      if (Math.abs(velYaw) > 0.001 || Math.abs(velPitch) > 0.001) {
        yaw += velYaw * dt;
        pitch = clamp(pitch + velPitch * dt, MIN_PITCH, MAX_PITCH);
        const k = Math.exp(-3.8 * dt);
        velYaw *= k;
        velPitch *= k;
        if (Math.abs(velYaw) < 0.001) velYaw = 0;
        if (Math.abs(velPitch) < 0.001) velPitch = 0;
      }
      if (autoSpin && !userPaused) yaw += SPIN_SPEED * dt;
    }
    spinGroup.rotation.set(pitch, yaw, 0);

    for (const o of cloudOrbits) o.group.rotation.y += o.speed * dt;
    beamSpin.rotation.y += dt * 0.52;

    boatPivot.position
      .copy(boatBaseDir)
      .multiplyScalar(R + 0.056 + Math.sin(elapsed * 1.35) * 0.018 + Math.sin(elapsed * 0.65 + 1.2) * 0.008);
    tmpQy.setFromAxisAngle(Y_AXIS, Math.sin(elapsed * 0.42) * 0.1 + 0.06);
    tmpQr.setFromAxisAngle(tmpAxisX, Math.sin(elapsed * 1.15) * 0.045);
    boatPivot.quaternion.copy(boatBaseQuat).multiply(tmpQy).multiply(tmpQr);

    fireflyMat.uniforms.uTime.value = elapsed;
    starMat.uniforms.uTime.value = elapsed;

    celestial.position.y = 4.0 + Math.sin(elapsed * 0.5) * 0.08;
    celestial.rotation.z = Math.sin(elapsed * 0.32) * 0.035;
    sunMesh.rotation.y = elapsed * 0.08;
    sunMesh.rotation.z = elapsed * 0.045;
    moonMesh.rotation.z = 0.24 + Math.sin(elapsed * 0.35) * 0.04;

    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  };

  /* ----------------------------- Controller ------------------------------- */

  applyLighting(0);
  requestAnimationFrame(frame);

  return {
    night(value: boolean): void {
      nightTarget = value ? 1 : 0;
    },
    reset(): void {
      yaw = 0;
      pitch = 0;
      velYaw = 0;
      velPitch = 0;
      userPaused = false;
      hoverAction = null;
      if (!isDown) canvas.style.cursor = 'grab';
    },
    spin(value: boolean): void {
      autoSpin = Boolean(value);
      if (autoSpin) userPaused = false;
    },
  };
}
