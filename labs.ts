import "./labs.css";

type Cleanup = () => void;

interface DateParts {
  y: number;
  m: number;
  d: number;
}

interface Vec2 {
  x: number;
  y: number;
}

interface ProbeState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface TrailPoint {
  x: number;
  y: number;
}

interface Aim {
  wx: number;
  wy: number;
  vx: number;
  vy: number;
  screenMag: number;
  speedKm: number;
}

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
  speed: number;
  warm: boolean;
}

type IconName = "pause" | "play" | "reset" | "lock" | "calendar" | "target" | "arrow" | "orbit";

const ICON_PATHS: Record<IconName, string> = {
  pause:
    '<rect x="7" y="5" width="3.5" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="3.5" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  play: '<path d="M8 5.4v13.2a.8.8 0 0 0 1.2.7l11-6.6a.8.8 0 0 0 0-1.4l-11-6.6a.8.8 0 0 0-1.2.7Z" fill="currentColor" stroke="none"/>',
  reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4 5v4h4"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v2.2"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3.5v3M16 3.5v3"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.2h.01M12 17.2h.01"/>',
  target:
    '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  arrow: '<path d="M5 19 19 5"/><path d="M9.5 5H19v9.5"/>',
  orbit:
    '<circle cx="12" cy="12" r="2.8" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="9.2" ry="4.6" transform="rotate(-28 12 12)"/><circle cx="19.2" cy="7.8" r="1.5" fill="currentColor" stroke="none"/>',
};

const DAY_MS = 86_400_000;
const TWO_PI = Math.PI * 2;
const CANVAS_FONT = 'system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

/* Fixed instants in UTC+8 (no DST): 2026-12-16 00:00 and 2126-12-16 00:00. */
const CENTURY_START_MS = Date.UTC(2026, 11, 15, 16, 0, 0, 0);
const CENTURY_TARGET_MS = Date.UTC(2126, 11, 15, 16, 0, 0, 0);
const CENTURY_SPAN_MS = CENTURY_TARGET_MS - CENTURY_START_MS;
const CENTURY_SPAN_DAYS = Math.round(CENTURY_SPAN_MS / DAY_MS);

const ORBIT_RINGS: Array<{ au: number; dash: number[]; style: string }> = [
  { au: 0.5, dash: [2, 7], style: "rgba(244, 241, 228, 0.055)" },
  { au: 1, dash: [3, 6], style: "rgba(134, 239, 205, 0.14)" },
  { au: 1.5, dash: [2, 8], style: "rgba(244, 241, 228, 0.05)" },
];

let mountSeq = 0;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function clearNode(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function icon(name: IconName, className = "lab-icon"): HTMLSpanElement {
  const span = h("span", className);
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false">${ICON_PATHS[name]}</svg>`;
  return span;
}

function strong(text: string): HTMLElement {
  return h("strong", undefined, text);
}

function trimZeros(text: string): string {
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function parseIsoDate(raw: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return { y, m, d };
}

function dayNumber(parts: DateParts): number {
  return Math.floor(Date.UTC(parts.y, parts.m - 1, parts.d) / DAY_MS);
}

function partsFromDayNumber(value: number): DateParts {
  const dt = new Date(value * DAY_MS);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function isoDate(parts: DateParts): string {
  return `${String(parts.y).padStart(4, "0")}-${pad2(parts.m)}-${pad2(parts.d)}`;
}

function todayParts(): DateParts {
  const now = new Date();
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}

function formatLifeDate(parts: DateParts, en: boolean): string {
  if (!en) return `${parts.y}年${parts.m}月${parts.d}日`;
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(parts.y, parts.m - 1, parts.d))
  );
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/* -------------------------------------------------------------------------- */
/* Gravity                                                                    */
/* -------------------------------------------------------------------------- */

function mountGravity(root: HTMLElement, en: boolean): Cleanup {
  const ac = new AbortController();
  const t = (zh: string, enText: string): string => (en ? enText : zh);
  const uid = `lab-gravity-${++mountSeq}`;
  const section = h("div", "lab lab-gravity");
  section.lang = en ? "en" : "zh-CN";

  const head = h("div", "lab-head");
  const headText = h("div", "lab-head-text");
  headText.append(
    h("p", "lab-eyebrow", t("牛顿引力 · 实时模拟", "NEWTONIAN ORBITS")),
    h(
      "p",
      "lab-lead",
      t(
        "按住探测器拖动瞄准，松手发射——之后只受太阳引力支配。",
        "Grab the probe, drag to aim, release to launch — then only the Sun’s gravity acts."
      )
    )
  );

  const actions = h("div", "lab-actions");
  const pauseBtn = h("button", "lab-btn lab-btn--primary");
  pauseBtn.type = "button";
  const resetBtn = h("button", "lab-btn lab-btn--ghost");
  resetBtn.type = "button";
  resetBtn.append(icon("reset"), h("span", undefined, t("重置", "Reset")));
  actions.append(pauseBtn, resetBtn);
  head.append(headText, actions);

  const stepsId = `${uid}-steps`;
  const defaultStatus = t("探测器位于 1 AU 的近圆轨道。", "The probe starts in a circular orbit at 1 AU.");

  const stage = h("div", "lab-stage");
  const canvas = h("canvas", "lab-canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    t(
      "太阳引力轨道模拟器。按住探测器并拖动来设定发射速度和方向，松开即可发射。",
      "Solar gravity orbit simulator. Press and drag to set launch speed and direction, then release to launch."
    )
  );
  canvas.setAttribute("aria-describedby", stepsId);
  canvas.textContent = t("此浏览器无法显示交互画布。", "This browser cannot display the interactive canvas.");

  const hud = h("div", "lab-hud");
  const statusPill = h("div", "lab-pill");
  statusPill.dataset.state = "live";
  const pillLabel = h("span", undefined, t("实时", "Live"));
  statusPill.append(h("span", "lab-pill-dot"), pillLabel);
  const hudSide = h("div", "lab-hud-side");
  const speedReadout = h("span", "lab-readout");
  const speedValue = h("b", undefined, "29.8");
  speedReadout.append(
    h("span", "lab-readout-label", t("速度", "Speed")),
    speedValue,
    h("span", "lab-readout-unit", "km/s")
  );
  const distReadout = h("span", "lab-readout");
  const distValue = h("b", undefined, "1.00");
  distReadout.append(
    h("span", "lab-readout-label", t("日距", "Distance")),
    distValue,
    h("span", "lab-readout-unit", "AU")
  );
  hudSide.append(speedReadout, distReadout);
  hud.append(statusPill, hudSide);
  stage.append(canvas, hud);

  const steps = h("ol", "lab-steps");
  steps.id = stepsId;
  const stepDefs: Array<[IconName, string, string]> = [
    ["target", "按住探测器", "Grab the probe"],
    ["arrow", "拖出速度箭头", "Drag to aim"],
    ["orbit", "松手发射", "Release to launch"],
  ];
  for (const [ic, zhText, enText] of stepDefs) {
    const li = h("li", "lab-step");
    li.append(icon(ic, "lab-step-ic"), h("span", "lab-step-text", en ? enText : zhText));
    steps.append(li);
  }

  const tip = h("p", "lab-tip");
  tip.append(
    h("strong", undefined, t("箭头 = 发射速度", "The arrow is launch velocity")),
    document.createTextNode(
      t(
        "，拖得越长速度越快。从初始位置沿切线拖出约一个轨道半径，可得到近圆轨道。",
        " — drag farther for more speed. Pull about one orbit radius along the tangent from the initial position for a near-circular orbit."
      )
    )
  );

  const status = h("p", "lab-status", defaultStatus);
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  section.append(head, stage, steps, tip, status);
  root.append(section);

  let lastPauseRendered: boolean | null = null;
  function paintPauseButton(pausedState: boolean): void {
    if (lastPauseRendered === pausedState) return;
    lastPauseRendered = pausedState;
    pauseBtn.replaceChildren(
      icon(pausedState ? "play" : "pause"),
      h("span", undefined, pausedState ? t("继续", "Resume") : t("暂停", "Pause"))
    );
    pauseBtn.setAttribute(
      "aria-label",
      pausedState ? t("继续模拟", "Resume simulation") : t("暂停模拟", "Pause simulation")
    );
  }

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    ctx = null;
  }
  if (!ctx) {
    stage.classList.add("lab-stage--fallback");
    clearNode(stage);
    stage.append(h("p", "lab-fallback", t("此浏览器无法显示交互画布。", "This browser cannot display the interactive canvas.")));
    paintPauseButton(false);
    pauseBtn.disabled = true;
    resetBtn.disabled = true;
    return () => ac.abort();
  }
  const c = ctx;

  const AU_PX = 220;
  const DESIGN_W = 1040;
  const DESIGN_H = 620;
  const GM = 4 * Math.PI * Math.PI;
  const START_ANGLE = 18 * (Math.PI / 180);
  const DT = 0.0005;
  const TIME_SCALE = 0.06;
  const LAUNCH_GAIN = TWO_PI / AU_PX;
  const MAX_DRAG_WORLD = AU_PX * 3;
  const SUN_COLLISION_AU = 0.105;
  const ESCAPE_AU = 12;
  const KM_PER_AU_YR = 4.7404704635;
  const TRAIL_MAX = 420;
  const TRAIL_MIN_WORLD = 3;
  const PRED_DT = 0.004;
  const PRED_STEPS = 340;
  const MIN_DRAG_SCREEN = 6;

  const initial: ProbeState = {
    x: Math.cos(START_ANGLE),
    y: Math.sin(START_ANGLE),
    vx: -Math.sin(START_ANGLE) * Math.sqrt(GM),
    vy: Math.cos(START_ANGLE) * Math.sqrt(GM),
  };
  const probe: ProbeState = { ...initial };
  let trail: TrailPoint[] = [{ x: probe.x, y: probe.y }];
  let trailLastX = probe.x;
  let trailLastY = probe.y;

  let paused = false;
  let dragging = false;
  let wasPaused = false;
  let hasDragged = false;
  let suppressMouseUntil = 0;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragDx = 0;
  let dragDy = 0;
  let accumulator = 0;
  let lastFrame = 0;
  let lastHudAt = 0;
  let disposed = false;
  let statusTimer: number | null = null;
  let rafId = 0;
  let resizeObserver: ResizeObserver | null = null;
  let nearProbe = false;
  let size = { w: 0, h: 0, dpr: 1, scale: 1, cx: 0, cy: 0, ready: false };

  const rand = seededRandom(0x5eedc0de);
  const stars: Star[] = [];
  for (let i = 0; i < 150; i++) {
    stars.push({
      x: rand(),
      y: rand(),
      r: 0.35 + rand() * 1.0,
      alpha: 0.22 + rand() * 0.55,
      phase: rand() * TWO_PI,
      speed: 0.25 + rand() * 0.85,
      warm: rand() > 0.82,
    });
  }

  function accelAt(x: number, y: number): Vec2 {
    const r2 = x * x + y * y;
    const r = Math.sqrt(r2) || 1e-9;
    const k = -GM / (r2 * r);
    return { x: k * x, y: k * y };
  }

  function stepProbe(body: ProbeState, dt: number): void {
    const a0 = accelAt(body.x, body.y);
    body.x += body.vx * dt + 0.5 * a0.x * dt * dt;
    body.y += body.vy * dt + 0.5 * a0.y * dt * dt;
    const a1 = accelAt(body.x, body.y);
    body.vx += 0.5 * (a0.x + a1.x) * dt;
    body.vy += 0.5 * (a0.y + a1.y) * dt;
  }

  function toScreen(ax: number, ay: number): [number, number] {
    return [size.cx + ax * AU_PX * size.scale, size.cy - ay * AU_PX * size.scale];
  }

  function restoreOrbit(): void {
    probe.x = initial.x;
    probe.y = initial.y;
    probe.vx = initial.vx;
    probe.vy = initial.vy;
    trail = [{ x: probe.x, y: probe.y }];
    trailLastX = probe.x;
    trailLastY = probe.y;
    accumulator = 0;
  }

  function showStatus(message: string): void {
    if (statusTimer !== null) window.clearTimeout(statusTimer);
    status.textContent = message;
    status.classList.add("is-notice");
    statusTimer = window.setTimeout(() => {
      statusTimer = null;
      if (disposed) return;
      status.textContent = defaultStatus;
      status.classList.remove("is-notice");
    }, 4200);
  }

  function stepSimulation(dt: number): boolean {
    stepProbe(probe, dt);
    const r = Math.hypot(probe.x, probe.y);
    if (r < SUN_COLLISION_AU) {
      restoreOrbit();
      showStatus(t("太靠近太阳了——已恢复初始轨道。", "Too close to the Sun — restored to the starting orbit."));
      return true;
    }
    const energy = 0.5 * (probe.vx * probe.vx + probe.vy * probe.vy) - GM / r;
    if (r > ESCAPE_AU || (r > 3.2 && energy >= 0)) {
      restoreOrbit();
      showStatus(
        t("探测器正飞离太阳系——已恢复初始轨道。", "The probe is escaping the solar system — restored to the starting orbit.")
      );
      return true;
    }
    if (Math.hypot(probe.x - trailLastX, probe.y - trailLastY) * AU_PX >= TRAIL_MIN_WORLD) {
      trail.push({ x: probe.x, y: probe.y });
      trailLastX = probe.x;
      trailLastY = probe.y;
      if (trail.length > TRAIL_MAX) trail.shift();
    }
    return false;
  }

  function currentAim(): Aim {
    const scale = size.ready && size.scale > 0 ? size.scale : 1;
    let wx = dragDx / scale;
    let wy = -dragDy / scale;
    const wm = Math.hypot(wx, wy);
    if (wm > MAX_DRAG_WORLD) {
      wx *= MAX_DRAG_WORLD / wm;
      wy *= MAX_DRAG_WORLD / wm;
    }
    const vx = wx * LAUNCH_GAIN;
    const vy = wy * LAUNCH_GAIN;
    return {
      wx,
      wy,
      vx,
      vy,
      screenMag: Math.hypot(dragDx, dragDy),
      speedKm: Math.hypot(vx, vy) * KM_PER_AU_YR,
    };
  }

  function predictPath(vx: number, vy: number): TrailPoint[] {
    const pts: TrailPoint[] = [{ x: probe.x, y: probe.y }];
    const sim: ProbeState = { x: probe.x, y: probe.y, vx, vy };
    for (let i = 0; i < PRED_STEPS; i++) {
      stepProbe(sim, PRED_DT);
      const r = Math.hypot(sim.x, sim.y);
      if (!Number.isFinite(r) || r < SUN_COLLISION_AU * 0.8 || r > 7) break;
      if (i % 2 === 0) pts.push({ x: sim.x, y: sim.y });
    }
    return pts;
  }

  function resize(): void {
    if (disposed) return;
    const rect = stage.getBoundingClientRect();
    const w = Math.max(stage.clientWidth, rect.width);
    const h = Math.max(stage.clientHeight, rect.height);
    if (w < 2 || h < 2) {
      size.ready = false;
      return;
    }
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    const scale = Math.min(w / DESIGN_W, h / DESIGN_H);
    size = { w, h, dpr, scale, cx: w / 2, cy: h / 2, ready: true };
  }

  function isNearProbe(clientX: number, clientY: number, pointerType: string): boolean {
    if (!size.ready) return false;
    const rect = canvas.getBoundingClientRect();
    const sx = rect.left + size.cx + probe.x * AU_PX * size.scale;
    const sy = rect.top + size.cy - probe.y * AU_PX * size.scale;
    return Math.hypot(clientX - sx, clientY - sy) <= (pointerType === "touch" ? 44 : 30);
  }

  function updateHud(force: boolean): void {
    const now = performance.now();
    if (!force && now - lastHudAt < 90) return;
    lastHudAt = now;
    let speedAuYr = Math.hypot(probe.vx, probe.vy);
    if (dragging) {
      const aim = currentAim();
      if (aim.screenMag >= MIN_DRAG_SCREEN) speedAuYr = Math.hypot(aim.vx, aim.vy);
    }
    const speedText = (speedAuYr * KM_PER_AU_YR).toFixed(1);
    const distText = Math.hypot(probe.x, probe.y).toFixed(2);
    if (speedValue.textContent !== speedText) speedValue.textContent = speedText;
    if (distValue.textContent !== distText) distValue.textContent = distText;
  }

  function updateUi(): void {
    paintPauseButton(paused);
    const mode: "live" | "paused" | "aiming" = dragging ? "aiming" : paused ? "paused" : "live";
    if (statusPill.dataset.state !== mode) {
      statusPill.dataset.state = mode;
      pillLabel.textContent =
        mode === "aiming" ? t("瞄准中", "Aiming") : mode === "paused" ? t("已暂停", "Paused") : t("实时", "Live");
    }
    updateHud(true);
  }

  function beginDrag(clientX: number, clientY: number): void {
    if (dragging) return;
    dragging = true;
    wasPaused = paused;
    dragStartX = clientX;
    dragStartY = clientY;
    dragDx = 0;
    dragDy = 0;
    accumulator = 0;
    canvas.classList.add("is-dragging");
    updateUi();
  }

  function moveDrag(clientX: number, clientY: number): void {
    if (!dragging) return;
    dragDx = clientX - dragStartX;
    dragDy = clientY - dragStartY;
  }

  function finishDrag(clientX: number, clientY: number, cancelled: boolean): void {
    if (!dragging) return;
    if (!cancelled) {
      dragDx = clientX - dragStartX;
      dragDy = clientY - dragStartY;
    }
    dragging = false;
    canvas.classList.remove("is-dragging");
    const aim = currentAim();
    if (cancelled || aim.screenMag < MIN_DRAG_SCREEN) {
      paused = wasPaused;
      updateUi();
      return;
    }
    probe.vx = aim.vx;
    probe.vy = aim.vy;
    hasDragged = true;
    paused = false;
    accumulator = 0;
    updateUi();
    showStatus(t(`已发射 · 初速度 ${aim.speedKm.toFixed(1)} km/s`, `Launched at ${aim.speedKm.toFixed(1)} km/s`));
  }

  function togglePause(): void {
    if (dragging) return;
    paused = !paused;
    accumulator = 0;
    lastFrame = performance.now();
    updateUi();
  }

  function resetSimulation(): void {
    dragging = false;
    paused = false;
    wasPaused = false;
    hasDragged = false;
    dragDx = 0;
    dragDy = 0;
    canvas.classList.remove("is-dragging");
    restoreOrbit();
    lastFrame = performance.now();
    updateUi();
    showStatus(t("已重置为 1 AU 近圆轨道。", "Reset to the circular 1 AU orbit."));
  }

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    suppressMouseUntil = Date.now() + 500;
    event.preventDefault();
    beginDrag(event.clientX, event.clientY);
  }

  function onMouseDown(event: MouseEvent): void {
    if (event.button !== 0) return;
    if (Date.now() < suppressMouseUntil) return;
    event.preventDefault();
    beginDrag(event.clientX, event.clientY);
  }

  function onPointerMove(event: PointerEvent): void {
    if (dragging) {
      moveDrag(event.clientX, event.clientY);
      return;
    }
    const near = isNearProbe(event.clientX, event.clientY, event.pointerType || "mouse");
    if (near !== nearProbe) {
      nearProbe = near;
      canvas.classList.toggle("is-near", near);
    }
  }

  function onMouseMove(event: MouseEvent): void {
    if (dragging) moveDrag(event.clientX, event.clientY);
  }

  function onPointerUp(event: PointerEvent): void {
    finishDrag(event.clientX, event.clientY, false);
  }

  function onMouseUp(event: MouseEvent): void {
    finishDrag(event.clientX, event.clientY, false);
  }

  function onPointerCancel(event: PointerEvent): void {
    finishDrag(event.clientX, event.clientY, true);
  }

  function onWindowBlur(): void {
    finishDrag(0, 0, true);
  }

  function draw(nowMs: number): void {
    if (!size.ready) return;
    const { w, h, dpr, scale, cx, cy } = size;
    const timeSec = nowMs / 1000;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    c.save();

    /* Stars */
    for (let i = 0; i < stars.length; i++) {
      const star = stars[i];
      const twinkle = 0.72 + 0.28 * Math.sin(timeSec * star.speed + star.phase);
      c.globalAlpha = star.alpha * twinkle;
      c.fillStyle = star.warm ? "#ffd9b0" : "#d9e8f2";
      c.beginPath();
      c.arc(star.x * w, star.y * h, star.r, 0, TWO_PI);
      c.fill();
    }
    c.globalAlpha = 1;

    /* Orbit guides */
    c.lineWidth = 1;
    for (const ring of ORBIT_RINGS) {
      c.beginPath();
      c.arc(cx, cy, ring.au * AU_PX * scale, 0, TWO_PI);
      c.setLineDash(ring.dash);
      c.strokeStyle = ring.style;
      c.stroke();
    }
    c.setLineDash([]);

    /* Sun */
    const sunRadius = 22 * scale;
    const glowRadius = sunRadius * 6.4;
    const sunPulse = 0.5 + 0.5 * Math.sin(timeSec * 1.4);
    const glow = c.createRadialGradient(cx, cy, sunRadius * 0.2, cx, cy, glowRadius);
    glow.addColorStop(0, `rgba(255, 190, 118, ${(0.42 + sunPulse * 0.06).toFixed(3)})`);
    glow.addColorStop(0.32, "rgba(255, 156, 92, 0.17)");
    glow.addColorStop(0.66, "rgba(255, 140, 80, 0.05)");
    glow.addColorStop(1, "rgba(255, 140, 80, 0)");
    c.fillStyle = glow;
    c.beginPath();
    c.arc(cx, cy, glowRadius, 0, TWO_PI);
    c.fill();

    c.save();
    c.shadowColor = "rgba(255, 164, 92, 0.72)";
    c.shadowBlur = 20 * dpr;
    const sunGradient = c.createRadialGradient(
      cx - sunRadius * 0.32,
      cy - sunRadius * 0.35,
      sunRadius * 0.08,
      cx,
      cy,
      sunRadius * 1.12
    );
    sunGradient.addColorStop(0, "#fff9e6");
    sunGradient.addColorStop(0.38, "#ffd795");
    sunGradient.addColorStop(0.78, "#ffae68");
    sunGradient.addColorStop(1, "#f08746");
    c.fillStyle = sunGradient;
    c.beginPath();
    c.arc(cx, cy, sunRadius, 0, TWO_PI);
    c.fill();
    c.restore();

    c.beginPath();
    c.arc(cx, cy, sunRadius * 1.55 + sunPulse * 1.4 * scale, 0, TWO_PI);
    c.strokeStyle = "rgba(255, 190, 130, 0.2)";
    c.lineWidth = 1;
    c.stroke();

    c.save();
    c.font = `600 10px ${CANVAS_FONT}`;
    c.fillStyle = "rgba(255, 220, 184, 0.64)";
    c.textAlign = "center";
    c.textBaseline = "top";
    c.fillText(t("太阳", "SUN"), cx, cy + sunRadius + 9);
    c.restore();

    /* Trail */
    if (trail.length > 1) {
      c.save();
      c.lineCap = "round";
      c.lineJoin = "round";
      const count = trail.length;
      for (let i = 1; i < count; i++) {
        const from = toScreen(trail[i - 1].x, trail[i - 1].y);
        const to = toScreen(trail[i].x, trail[i].y);
        const alpha = Math.pow(i / (count - 1), 1.7) * 0.62 + 0.02;
        c.strokeStyle = `rgba(134, 239, 205, ${alpha.toFixed(3)})`;
        c.lineWidth = i > count - 26 ? 1.9 : 1.4;
        c.beginPath();
        c.moveTo(from[0], from[1]);
        c.lineTo(to[0], to[1]);
        c.stroke();
      }
      c.restore();
    }

    const aim = dragging ? currentAim() : null;
    const aiming = aim !== null && aim.screenMag >= MIN_DRAG_SCREEN;

    /* Predicted path while aiming */
    if (aiming && aim) {
      const preview = predictPath(aim.vx, aim.vy);
      if (preview.length > 1) {
        c.save();
        c.setLineDash([3, 6]);
        c.strokeStyle = "rgba(255, 174, 104, 0.78)";
        c.lineWidth = 1.6;
        c.lineJoin = "round";
        c.lineCap = "round";
        c.beginPath();
        for (let i = 0; i < preview.length; i++) {
          const point = toScreen(preview[i].x, preview[i].y);
          if (i === 0) c.moveTo(point[0], point[1]);
          else c.lineTo(point[0], point[1]);
        }
        c.stroke();
        c.restore();
      }
    }

    const probePoint = toScreen(probe.x, probe.y);
    const px = probePoint[0];
    const py = probePoint[1];

    /* First-run pulse ring */
    if (!hasDragged && !dragging) {
      const pulse = (timeSec % 2.2) / 2.2;
      c.save();
      c.beginPath();
      c.arc(px, py, 11 + pulse * 13, 0, TWO_PI);
      c.strokeStyle = `rgba(134, 239, 205, ${(0.46 * (1 - pulse)).toFixed(3)})`;
      c.lineWidth = 1.2;
      c.stroke();
      c.setLineDash([2, 4]);
      c.lineDashOffset = -timeSec * 9;
      c.beginPath();
      c.arc(px, py, 14, 0, TWO_PI);
      c.strokeStyle = "rgba(134, 239, 205, 0.55)";
      c.lineWidth = 1.2;
      c.stroke();
      c.restore();
    }

    /* Probe halo */
    const halo = c.createRadialGradient(px, py, 1, px, py, 24);
    halo.addColorStop(0, aiming ? "rgba(255, 174, 104, 0.34)" : "rgba(134, 239, 205, 0.3)");
    halo.addColorStop(1, aiming ? "rgba(255, 174, 104, 0)" : "rgba(134, 239, 205, 0)");
    c.fillStyle = halo;
    c.beginPath();
    c.arc(px, py, 24, 0, TWO_PI);
    c.fill();

    /* Probe */
    c.save();
    if (aiming) {
      c.shadowColor = "rgba(255, 174, 104, 0.7)";
      c.shadowBlur = 12 * dpr;
    }
    c.beginPath();
    c.arc(px, py, 7.2, 0, TWO_PI);
    c.fillStyle = "#0d1b2e";
    c.fill();
    c.strokeStyle = aiming ? "#ffae68" : "#86efcd";
    c.lineWidth = 2;
    c.stroke();
    c.shadowBlur = 0;
    c.beginPath();
    c.arc(px, py, 2.8, 0, TWO_PI);
    c.fillStyle = aiming ? "#ffd0a6" : "#f4f1e4";
    c.fill();
    c.restore();

    /* Launch aim arrow + speed tag */
    if (aiming && aim) {
      const ex = px + aim.wx * scale;
      const ey = py - aim.wy * scale;
      const dx = ex - px;
      const dy = ey - py;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;

      if (len > 16) {
        c.save();
        c.strokeStyle = "#ffae68";
        c.fillStyle = "#ffae68";
        c.lineWidth = 2.6;
        c.lineCap = "round";
        c.shadowColor = "rgba(255, 174, 104, 0.55)";
        c.shadowBlur = 10 * dpr;
        c.beginPath();
        c.moveTo(px + ux * 12, py + uy * 12);
        c.lineTo(ex, ey);
        c.stroke();
        c.beginPath();
        c.moveTo(ex, ey);
        c.lineTo(ex - ux * 12 - uy * 6, ey - uy * 12 + ux * 6);
        c.lineTo(ex - ux * 12 + uy * 6, ey - uy * 12 - ux * 6);
        c.closePath();
        c.fill();
        c.restore();
      }

      c.save();
      c.beginPath();
      c.arc(ex, ey, 7, 0, TWO_PI);
      c.fillStyle = "rgba(255, 174, 104, 0.16)";
      c.fill();
      c.beginPath();
      c.arc(ex, ey, 3.2, 0, TWO_PI);
      c.fillStyle = "#ffae68";
      c.fill();
      c.restore();

      const tag = `${aim.speedKm.toFixed(1)} km/s`;
      c.save();
      c.font = `700 11px ${CANVAS_FONT}`;
      const tagWidth = c.measureText(tag).width;
      const boxW = tagWidth + 16;
      const boxH = 24;
      let boxX = ex + 12;
      let boxY = ey - boxH - 10;
      if (boxX + boxW > w - 8) boxX = ex - boxW - 12;
      if (boxY < 8) boxY = ey + 14;
      boxX = Math.max(8, Math.min(boxX, w - boxW - 8));
      boxY = Math.max(8, Math.min(boxY, h - boxH - 8));
      roundedRectPath(c, boxX, boxY, boxW, boxH, 8);
      c.fillStyle = "rgba(8, 20, 34, 0.88)";
      c.fill();
      c.strokeStyle = "rgba(255, 174, 104, 0.42)";
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = "#ffe1c2";
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText(tag, boxX + 8, boxY + boxH / 2 + 0.5);
      c.restore();
    }

    /* First-run hint pill */
    if (!hasDragged && !dragging) {
      const hint = t("拖动发射", "DRAG TO LAUNCH");
      c.save();
      c.font = `700 10px ${CANVAS_FONT}`;
      const textWidth = c.measureText(hint).width;
      const boxW = textWidth + 18;
      const boxH = 22;
      let boxX = px + 18;
      if (boxX + boxW > w - 8) boxX = px - 18 - boxW;
      boxX = Math.max(8, Math.min(boxX, w - boxW - 8));
      let boxY = py + 14;
      if (boxY + boxH > h - 8) boxY = py - 14 - boxH;
      boxY = Math.max(8, Math.min(boxY, h - boxH - 8));
      roundedRectPath(c, boxX, boxY, boxW, boxH, 11);
      c.fillStyle = "rgba(8, 20, 34, 0.84)";
      c.fill();
      c.strokeStyle = "rgba(134, 239, 205, 0.34)";
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = "#c3f8e7";
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillText(hint, boxX + 9, boxY + boxH / 2 + 0.5);
      c.restore();
    }

    c.restore();
  }

  function frame(now: number): void {
    if (disposed) return;
    if (!size.ready) resize();
    if (size.ready) {
      if (lastFrame === 0) lastFrame = now;
      const elapsed = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      if (!paused && !dragging) {
        accumulator += elapsed * TIME_SCALE;
        let guard = 0;
        while (accumulator >= DT && guard < 120) {
          accumulator -= DT;
          const restored = stepSimulation(DT);
          guard += 1;
          if (restored) {
            accumulator = 0;
            break;
          }
        }
        if (guard >= 120) accumulator = 0;
      }
      updateHud(false);
      draw(now);
    } else {
      lastFrame = now;
    }
    rafId = requestAnimationFrame(frame);
  }

  pauseBtn.addEventListener("click", togglePause, { signal: ac.signal });
  resetBtn.addEventListener("click", resetSimulation, { signal: ac.signal });
  canvas.addEventListener("pointerdown", onPointerDown, { signal: ac.signal, passive: false });
  canvas.addEventListener("mousedown", onMouseDown, { signal: ac.signal });
  window.addEventListener("pointermove", onPointerMove, { signal: ac.signal });
  window.addEventListener("pointerup", onPointerUp, { signal: ac.signal });
  window.addEventListener("pointercancel", onPointerCancel, { signal: ac.signal });
  window.addEventListener("mousemove", onMouseMove, { signal: ac.signal });
  window.addEventListener("mouseup", onMouseUp, { signal: ac.signal });
  window.addEventListener("blur", onWindowBlur, { signal: ac.signal });
  window.addEventListener("resize", resize, { signal: ac.signal });

  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => resize());
    resizeObserver.observe(stage);
  }

  paintPauseButton(false);
  resize();
  updateUi();
  rafId = requestAnimationFrame(frame);

  return () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    if (statusTimer !== null) {
      window.clearTimeout(statusTimer);
      statusTimer = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    ac.abort();
  };
}

/* -------------------------------------------------------------------------- */
/* Life in weeks                                                              */
/* -------------------------------------------------------------------------- */

function mountLife(root: HTMLElement, en: boolean): Cleanup {
  const ac = new AbortController();
  const t = (zh: string, enText: string): string => (en ? enText : zh);
  const nf = new Intl.NumberFormat(en ? "en-US" : "zh-CN");
  const fmt = (value: number): string => nf.format(Math.round(value));
  const uid = `lab-life-${++mountSeq}`;
  const MIN_YEARS = 20;
  const MAX_YEARS = 120;
  const DEFAULT_YEARS = 90;

  const section = h("div", "lab lab-life");
  section.lang = en ? "en" : "zh-CN";

  const head = h("div", "lab-head");
  const headText = h("div", "lab-head-text");
  headText.append(
    h("p", "lab-eyebrow", t("一格一周 · 仅在本机计算", "ONE SQUARE, ONE WEEK")),
    h(
      "p",
      "lab-lead",
      t(
        "每个方格是一周。选一个出生日期，看看已经走过多少，还有多少在前方。",
        "Every square is a week. Pick a birth date to see how many weeks you’ve lived — and how many are still ahead."
      )
    )
  );
  head.append(headText);

  const controls = h("div", "lab-panel lab-life-controls");

  const birthField = h("div", "lab-field");
  const birthLabel = h("label", "lab-label", t("出生日期", "Date of birth"));
  birthLabel.htmlFor = `${uid}-birth`;
  const birthInput = h("input", "lab-date");
  birthInput.type = "date";
  birthInput.id = `${uid}-birth`;
  birthInput.autocomplete = "off";
  birthInput.setAttribute("spellcheck", "false");
  birthInput.min = "1900-01-01";
  birthInput.max = isoDate(todayParts());
  birthInput.placeholder = "YYYY-MM-DD";
  birthInput.setAttribute("aria-describedby", `${uid}-error`);
  birthField.append(birthLabel, birthInput);

  const yearsField = h("div", "lab-field");
  const yearsHead = h("div", "lab-field-head");
  const yearsLabel = h("label", "lab-label", t("人生尺度", "Life horizon"));
  yearsLabel.htmlFor = `${uid}-years`;
  const yearsNote = h("span", "lab-field-note", t("20–120 年", "20–120 years"));
  yearsHead.append(yearsLabel, yearsNote);

  const yearsRow = h("div", "lab-years-row");
  const minusBtn = h("button", "lab-step-btn");
  minusBtn.type = "button";
  minusBtn.textContent = "−";
  minusBtn.setAttribute("aria-label", t("减少一年", "One year less"));
  const plusBtn = h("button", "lab-step-btn");
  plusBtn.type = "button";
  plusBtn.textContent = "+";
  plusBtn.setAttribute("aria-label", t("增加一年", "One year more"));

  const range = h("input", "lab-range");
  range.type = "range";
  range.min = String(MIN_YEARS);
  range.max = String(MAX_YEARS);
  range.step = "1";
  range.value = String(DEFAULT_YEARS);
  range.id = `${uid}-years`;
  range.setAttribute("aria-label", t("显示年数", "Years to show"));

  const yearsOut = h("output", "lab-years-val");
  yearsOut.setAttribute("for", `${uid}-years`);
  const yearsNum = h("span", "lab-years-num", String(DEFAULT_YEARS));
  const yearsUnit = h("span", "lab-years-unit", t("年", "yrs"));
  yearsOut.append(yearsNum, yearsUnit);
  yearsRow.append(minusBtn, range, plusBtn, yearsOut);
  yearsField.append(yearsHead, yearsRow);

  const errorBox = h("p", "lab-error");
  errorBox.id = `${uid}-error`;
  errorBox.setAttribute("role", "alert");
  errorBox.hidden = true;
  controls.append(birthField, yearsField, errorBox);

  const output = h("div", "lab-life-output");
  const privacy = h("p", "lab-privacy-note");
  privacy.append(
    icon("lock"),
    h(
      "span",
      undefined,
      t(
        "隐私优先：生日只在这个页面里计算，不会被上传、保存或写入浏览器存储。",
        "Private by design: your birth date is calculated only on this page — never uploaded, stored, or saved in browser storage."
      )
    )
  );

  section.append(head, controls, output, privacy);
  root.append(section);

  let years = DEFAULT_YEARS;
  let lastRenderKey: string | null = null;
  let hoverWeek = -1;
  let currentBirthDayNumber = 0;
  let hoverEls: { root: HTMLDivElement; main: HTMLSpanElement; date: HTMLSpanElement } | null = null;
  let disposed = false;

  function completedYears(birth: DateParts, today: DateParts): number {
    let value = today.y - birth.y;
    if (today.m < birth.m || (today.m === birth.m && today.d < birth.d)) value -= 1;
    return Math.max(0, value);
  }

  function clearError(): void {
    errorBox.hidden = true;
    errorBox.textContent = "";
    birthInput.removeAttribute("aria-invalid");
  }

  function showError(message: string): void {
    errorBox.textContent = message;
    errorBox.hidden = false;
    birthInput.setAttribute("aria-invalid", "true");
  }

  function resetHover(): void {
    hoverWeek = -1;
    if (hoverEls) {
      hoverEls.root.classList.remove("has-hover");
      hoverEls.main.textContent = t("指向方格查看详情", "Hover a square for details");
      hoverEls.date.textContent = "";
    }
  }

  function appendEmptyState(title: string, copy: string): void {
    resetHover();
    hoverEls = null;
    const wrap = h("div", "lab-panel lab-life-empty");
    const mini = h("div", "lab-mini");
    mini.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 108; i++) {
      const stateClass = i < 41 ? "is-past" : i === 41 ? "is-now" : "is-future";
      mini.append(h("i", stateClass));
    }
    wrap.append(mini, h("p", "lab-empty-title", title), h("p", "lab-empty-copy", copy));
    output.append(wrap);
  }

  function makeStat(label: string, value: string): HTMLDivElement {
    const box = h("div", "lab-stat");
    box.append(h("span", "lab-stat-label", label), h("strong", "lab-stat-value", value));
    return box;
  }

  function legendItem(kind: "past" | "now" | "future", label: string): HTMLSpanElement {
    const item = h("span", "lab-legend-item");
    item.append(h("i", `lab-legend-swatch is-${kind}`), document.createTextNode(label));
    return item;
  }

  function renderResult(birth: DateParts, daysLived: number, today: DateParts): void {
    const totalWeeks = years * 52;
    const fullWeeks = Math.floor(daysLived / 7);
    const currentWeek = fullWeeks;
    const inView = currentWeek < totalWeeks;
    const futureCells = inView ? totalWeeks - fullWeeks - 1 : 0;
    const horizonDays = totalWeeks * 7;
    const rawPct = horizonDays > 0 ? (daysLived / horizonDays) * 100 : 0;
    const pctWidth = Math.max(0, Math.min(100, rawPct));

    let pctText: string;
    if (daysLived <= 0) pctText = "0%";
    else if (rawPct >= 100) pctText = "100%";
    else if (rawPct < 0.01) pctText = "<0.01%";
    else if (rawPct < 1) pctText = `${rawPct.toFixed(2)}%`;
    else pctText = `${rawPct.toFixed(1)}%`;

    const age = completedYears(birth, today);
    currentBirthDayNumber = dayNumber(birth);
    resetHover();
    hoverEls = null;

    const panel = h("div", "lab-panel lab-life-results");
    const headline = h("div", "lab-life-headline");
    const who = h("div", "lab-life-who");
    const ageLine = h("div", "lab-age-line");
    const ageUnit = en ? (age === 1 ? "year old" : "years old") : "岁";
    ageLine.append(h("strong", "lab-age-num", fmt(age)), h("span", "lab-age-unit", ageUnit));
    const birthText = en
      ? `Born ${formatLifeDate(birth, en)} · ${fmt(daysLived)} ${daysLived === 1 ? "day" : "days"} lived`
      : `${formatLifeDate(birth, en)}出生 · 已走过 ${fmt(daysLived)} 天`;
    who.append(ageLine, h("p", "lab-life-birth", birthText));

    const pctWrap = h("div", "lab-life-pct");
    pctWrap.append(
      h("strong", "lab-pct-num", pctText),
      h("span", "lab-pct-label", t(`${years} 年视野已走过`, `of a ${years}-year view`))
    );
    headline.append(who, pctWrap);

    const meter = h("div", "lab-meter");
    meter.setAttribute("role", "progressbar");
    meter.setAttribute("aria-valuemin", "0");
    meter.setAttribute("aria-valuemax", "100");
    meter.setAttribute("aria-valuenow", pctWidth.toFixed(1));
    meter.setAttribute("aria-label", t("人生进度", "Life progress"));
    const meterFill = h("div", "lab-meter-fill");
    meterFill.style.width = `${pctWidth.toFixed(2)}%`;
    meter.append(meterFill);

    const stats = h("div", "lab-life-stats");
    stats.append(
      makeStat(t("已过周数", "Weeks lived"), fmt(fullWeeks)),
      makeStat(t("本周", "This week"), `#${fmt(currentWeek + 1)}`),
      makeStat(t("前方周数", "Weeks ahead"), fmt(futureCells))
    );
    panel.append(headline, meter, stats);

    if (!inView) {
      const banner = h("div", "lab-extend");
      const msg = h("p");
      if (years < MAX_YEARS) {
        msg.textContent = t(
          `已超出 ${years} 年视野——方格已全部点亮。`,
          `You’re past this ${years}-year horizon — every square is lit.`
        );
        const nextYears = Math.min(MAX_YEARS, Math.max(years + 10, age + 5));
        const btn = h("button", "lab-btn lab-btn--primary lab-btn--small");
        btn.type = "button";
        btn.dataset.action = "extend";
        btn.dataset.years = String(nextYears);
        btn.textContent = t(`扩展到 ${nextYears} 年`, `Extend to ${nextYears} years`);
        banner.append(msg, btn);
      } else {
        msg.textContent = t(
          `已到 ${MAX_YEARS} 年视野上限，方格已全部点亮。`,
          `At the ${MAX_YEARS}-year limit, every square is lit.`
        );
        banner.append(msg);
      }
      panel.append(banner);
    }
    output.append(panel);

    const gridCard = h("div", "lab-panel lab-grid-card");
    const gridHead = h("div", "lab-grid-head");
    const legend = h("div", "lab-legend");
    legend.append(
      legendItem("past", t("已走过", "Lived")),
      legendItem("now", t("本周", "This week")),
      legendItem("future", t("前方", "Ahead"))
    );
    const hover = h("div", "lab-hover");
    hover.setAttribute("aria-hidden", "true");
    const hoverMain = h("span", "lab-hover-main", t("指向方格查看详情", "Hover a square for details"));
    const hoverDate = h("span", "lab-hover-date");
    hover.append(hoverMain, hoverDate);
    gridHead.append(legend, hover);

    const grid = h("div", "lab-grid");
    grid.setAttribute("role", "img");
    grid.setAttribute(
      "aria-label",
      t(
        `人生周历：${years} 年共 ${fmt(totalWeeks)} 周，已过 ${fmt(Math.min(fullWeeks, totalWeeks))} 周，第 ${fmt(
          currentWeek + 1
        )} 周为本周。`,
        `Life calendar: ${years} years, ${fmt(totalWeeks)} weeks total. ${fmt(
          Math.min(fullWeeks, totalWeeks)
        )} weeks lived; week ${fmt(currentWeek + 1)} is the current week.`
      )
    );

    const currentRow = inView ? Math.floor(currentWeek / 52) : -1;
    const gridFrag = document.createDocumentFragment();
    for (let row = 0; row < years; row++) {
      const rowEl = h("div", "lab-grid-row");
      if (row > 0 && row % 10 === 0) rowEl.dataset.decade = "true";
      const ageLabel = h("span", "lab-age-label");
      if (row % 10 === 0 || row === currentRow) ageLabel.textContent = String(row);
      if (row === currentRow) ageLabel.classList.add("is-current");
      ageLabel.setAttribute("aria-hidden", "true");

      const cells = h("div", "lab-cells");
      cells.setAttribute("aria-hidden", "true");
      for (let col = 0; col < 52; col++) {
        const weekIdx = row * 52 + col;
        const cell = h("span", "lab-wk");
        if (weekIdx < fullWeeks) cell.classList.add("is-past");
        else if (weekIdx === fullWeeks && inView) cell.classList.add("is-now");
        else cell.classList.add("is-future");
        cell.dataset.week = String(weekIdx);
        cells.append(cell);
      }
      rowEl.append(ageLabel, cells);
      gridFrag.append(rowEl);
    }
    grid.append(gridFrag);
    gridCard.append(gridHead, grid);
    output.append(gridCard);
    hoverEls = { root: hover, main: hoverMain, date: hoverDate };
  }

  function render(): void {
    const raw = birthInput.value.trim();
    const todayNow = todayParts();
    const key = `${raw}|${years}|${isoDate(todayNow)}`;
    if (key === lastRenderKey) return;
    lastRenderKey = key;
    clearNode(output);
    hoverEls = null;
    hoverWeek = -1;
    birthInput.max = isoDate(todayNow);

    if (raw === "") {
      clearError();
      appendEmptyState(
        t("从哪一天开始？", "Where does your story start?"),
        t(
          "输入出生日期，生成属于你的周历。没有默认日期，也不会记住你的输入。",
          "Enter your birth date to map your weeks. There’s no default date, and your input is never saved."
        )
      );
      return;
    }

    const errorTitle = t("这个日期需要调整", "Let’s adjust that date");
    const errorCopy = t("请在上方修改出生日期，周历会立即重新计算。", "Fix your birth date above and the calendar will update right away.");

    const parsed = parseIsoDate(raw);
    if (!parsed) {
      showError(t("请输入有效的出生日期。", "Enter a valid birth date."));
      appendEmptyState(errorTitle, errorCopy);
      return;
    }
    if (parsed.y < 1900) {
      showError(t("请输入 1900 年至今的日期。", "Enter a date from 1900 up to today."));
      appendEmptyState(errorTitle, errorCopy);
      return;
    }
    const birthDay = dayNumber(parsed);
    const todayDay = dayNumber(todayNow);
    const diff = todayDay - birthDay;
    if (diff < 0) {
      showError(t("出生日期不能晚于今天。", "Birth date can’t be in the future."));
      appendEmptyState(errorTitle, errorCopy);
      return;
    }

    clearError();
    renderResult(parsed, diff, todayNow);
  }

  function updateYearsControls(): void {
    range.value = String(years);
    yearsNum.textContent = String(years);
    minusBtn.disabled = years <= MIN_YEARS;
    plusBtn.disabled = years >= MAX_YEARS;
  }

  function setYears(value: number): void {
    if (!Number.isFinite(value)) return;
    const next = Math.max(MIN_YEARS, Math.min(MAX_YEARS, Math.round(value)));
    if (next === years) return;
    years = next;
    updateYearsControls();
    render();
  }

  function onRangeInput(): void {
    setYears(Number(range.value));
  }

  function onOutputOver(event: Event): void {
    if (!hoverEls) return;
    const target = event.target;
    if (!(target instanceof Element)) {
      resetHover();
      return;
    }
    const cell = target.closest(".lab-wk");
    if (!cell || !output.contains(cell)) {
      resetHover();
      return;
    }
    const weekValue = cell.getAttribute("data-week");
    const week = weekValue === null ? NaN : Number(weekValue);
    if (!Number.isFinite(week) || week < 0) {
      resetHover();
      return;
    }
    if (week === hoverWeek) return;
    hoverWeek = week;
    const row = Math.floor(week / 52);
    const weekStart = partsFromDayNumber(currentBirthDayNumber + week * 7);
    hoverEls.main.textContent = t(`第 ${fmt(week + 1)} 周 · ${row} 岁`, `Week ${fmt(week + 1)} · age ${row}`);
    hoverEls.date.textContent = formatLifeDate(weekStart, en);
    hoverEls.root.classList.add("has-hover");
  }

  function onOutputClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest('[data-action="extend"]');
    if (!(btn instanceof HTMLElement)) return;
    const next = Number(btn.dataset.years);
    if (Number.isFinite(next)) setYears(next);
  }

  birthInput.addEventListener("input", render, { signal: ac.signal });
  birthInput.addEventListener("change", render, { signal: ac.signal });
  range.addEventListener("input", onRangeInput, { signal: ac.signal });
  minusBtn.addEventListener("click", () => setYears(years - 1), { signal: ac.signal });
  plusBtn.addEventListener("click", () => setYears(years + 1), { signal: ac.signal });
  output.addEventListener("pointerover", onOutputOver, { signal: ac.signal });
  output.addEventListener("pointerleave", resetHover, { signal: ac.signal });
  output.addEventListener("click", onOutputClick, { signal: ac.signal });

  updateYearsControls();
  render();

  return () => {
    if (disposed) return;
    disposed = true;
    ac.abort();
  };
}

/* -------------------------------------------------------------------------- */
/* Time                                                                       */
/* -------------------------------------------------------------------------- */

function mountTime(root: HTMLElement, en: boolean): Cleanup {
  const t = (zh: string, enText: string): string => (en ? enText : zh);
  const nf = new Intl.NumberFormat(en ? "en-US" : "zh-CN");
  const section = h("div", "lab lab-time");
  section.lang = en ? "en" : "zh-CN";

  const head = h("div", "lab-head");
  const headText = h("div", "lab-head-text");
  headText.append(
    h("p", "lab-eyebrow", "2026 → 2126 · UTC+8"),
    h(
      "p",
      "lab-lead",
      t(
        "从 2026-12-16 到 2126-12-16（UTC+8），整整一百年。看它一秒一秒靠近。",
        "Exactly one hundred years, from 16 Dec 2026 to 16 Dec 2126 (UTC+8). Watch it draw closer, second by second."
      )
    )
  );
  head.append(headText);

  const hero = h("div", "lab-time-hero");

  const route = h("div", "lab-route");
  function routePoint(kicker: string, date: string, modifier: string): HTMLDivElement {
    const point = h("div", `lab-route-point ${modifier}`);
    point.append(
      h("span", "lab-route-kicker", kicker),
      h("span", "lab-route-date", date),
      h("span", "lab-route-tz", "00:00 · UTC+8")
    );
    return point;
  }
  const startPoint = routePoint(t("起点", "START"), "2026.12.16", "lab-route-point--start");
  const routeLine = h("span", "lab-route-line");
  routeLine.setAttribute("aria-hidden", "true");
  const endPoint = routePoint(t("目标日", "TARGET DATE"), "2126.12.16", "lab-route-point--end");
  route.append(startPoint, routeLine, endPoint);

  const countdown = h("div", "lab-countdown");
  countdown.setAttribute("role", "timer");
  countdown.setAttribute("aria-live", "off");
  countdown.setAttribute(
    "aria-label",
    t("距离 2126-12-16 00:00（UTC+8）的倒计时", "Countdown to 16 December 2126, 00:00 UTC+8")
  );
  function countCell(unit: string, initial: string, label: string): { num: HTMLSpanElement } {
    const cell = h("div", "lab-count-cell");
    const num = h("span", "lab-count-num", initial);
    num.dataset.unit = unit;
    cell.append(num, h("span", "lab-count-unit", label));
    countdown.append(cell);
    return { num };
  }
  const daysNum = countCell("days", "--", t("天", "Days")).num;
  const hoursNum = countCell("hours", "00", t("时", "Hours")).num;
  const minutesNum = countCell("minutes", "00", t("分", "Minutes")).num;
  const secondsNum = countCell("seconds", "00", t("秒", "Seconds")).num;

  const progress = h("div", "lab-time-progress");
  const progressHead = h("div", "lab-progress-head");
  const pctEl = h("strong", "lab-pct", "0%");
  progressHead.append(h("span", "lab-progress-title", t("百年进度", "Century progress")), pctEl);

  const century = h("div", "lab-century");
  century.setAttribute("role", "img");
  century.setAttribute("aria-label", t("百年进度", "Century progress"));
  const ticks: HTMLSpanElement[] = [];
  for (let decade = 0; decade < 10; decade++) {
    const group = h("div", "lab-decade");
    group.setAttribute("aria-hidden", "true");
    for (let year = 0; year < 10; year++) {
      const tick = h("span", "lab-tick");
      tick.dataset.year = String(2026 + decade * 10 + year);
      group.append(tick);
      ticks.push(tick);
    }
    century.append(group);
  }

  const decadeLabels = h("div", "lab-decade-labels");
  decadeLabels.setAttribute("aria-hidden", "true");
  for (const label of ["2026", "2046", "2066", "2086", "2106", "2126"]) {
    decadeLabels.append(h("span", undefined, label));
  }

  const progressFoot = h("div", "lab-progress-foot");
  const stateEl = h("span", "lab-time-state");
  stateEl.dataset.state = "counting";
  const stateText = h("span", undefined, t("倒计时中", "Counting down"));
  stateEl.append(h("i", "lab-time-state-dot"), stateText);
  const spanEl = h(
    "span",
    "lab-time-span",
    t(`100 年 = ${nf.format(CENTURY_SPAN_DAYS)} 天`, `100 years = ${nf.format(CENTURY_SPAN_DAYS)} days`)
  );
  progressFoot.append(stateEl, spanEl);
  progress.append(progressHead, century, decadeLabels, progressFoot);

  hero.append(route, countdown, progress);

  const target = h("div", "lab-target");
  const targetIcon = icon("calendar", "lab-target-icon");
  const targetMain = h("div", "lab-target-main");
  const targetTitle = h("p", "lab-target-title");
  targetTitle.append(
    h("strong", "lab-domain", "werld.loc.cc"),
    h("span", "lab-target-kind", t("域名到期目标日", "domain expiry target")),
    h("span", "lab-warn-pill", t("不保证持续在线", "No uptime guarantee"))
  );
  const targetCopy = h("p", "lab-target-copy");
  if (en) {
    targetCopy.append(
      "The intended domain-expiry target for ",
      strong("werld.loc.cc"),
      " is ",
      strong("16 Dec 2126, 00:00 UTC+8 (2126-12-16)"),
      " — exactly 100 years after 16 Dec 2026 UTC+8. This is a countdown target only: it is not confirmation that the domain is registered or renewed until then, and it is not an uptime guarantee — the domain or this site may change or go offline sooner."
    );
  } else {
    targetCopy.append(
      "目标时间为 ",
      strong("2126-12-16 00:00（UTC+8）"),
      "，即从 2026-12-16 起算的第 100 年，也是 ",
      strong("werld.loc.cc"),
      " 的域名到期目标日。它只是倒计时目标，不代表域名已续费至该日，也不保证域名或本站持续在线，也不提供 uptime 保证；网站可能提前变更或停止访问。"
    );
  }
  targetMain.append(targetTitle, targetCopy);
  target.append(targetIcon, targetMain);

  section.append(head, hero, target);
  root.append(section);

  let disposed = false;
  let lastSecondKey = "";
  let lastPctText = "";
  let lastTickIndex = -2;
  let lastState = "";

  function setText(node: HTMLElement, text: string): void {
    if (node.textContent !== text) node.textContent = text;
  }

  function update(): void {
    if (disposed) return;
    const now = Date.now();
    const remaining = Math.max(0, CENTURY_TARGET_MS - now);
    const totalSec = Math.floor(remaining / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor(totalSec / 3600) % 24;
    const minutes = Math.floor(totalSec / 60) % 60;
    const seconds = totalSec % 60;

    const secondKey = `${days}|${hours}|${minutes}|${seconds}`;
    if (secondKey !== lastSecondKey) {
      lastSecondKey = secondKey;
      setText(daysNum, nf.format(days));
      setText(hoursNum, pad2(hours));
      setText(minutesNum, pad2(minutes));
      setText(secondsNum, pad2(seconds));
    }

    const progressValue = Math.max(0, Math.min(1, (now - CENTURY_START_MS) / CENTURY_SPAN_MS));
    const pctValue = progressValue * 100;
    let pctText: string;
    if (progressValue <= 0) pctText = "0%";
    else if (progressValue >= 1) pctText = "100%";
    else if (pctValue < 0.001) pctText = "<0.001%";
    else if (pctValue < 0.01) pctText = `${trimZeros(pctValue.toFixed(3))}%`;
    else if (pctValue < 1) pctText = `${pctValue.toFixed(2)}%`;
    else if (pctValue >= 99.995) pctText = "<100%";
    else if (pctValue > 99.9) pctText = `${pctValue.toFixed(2)}%`;
    else pctText = `${pctValue.toFixed(1)}%`;

    if (pctText !== lastPctText) {
      lastPctText = pctText;
      setText(pctEl, pctText);
      century.setAttribute(
        "aria-label",
        t(
          `百年进度：${pctText}，从 2026-12-16 到 2126-12-16（UTC+8）。`,
          `Century progress: ${pctText} elapsed from 16 Dec 2026 to 16 Dec 2126 (UTC+8).`
        )
      );
    }

    const tickIndex = progressValue >= 1 ? -1 : Math.min(99, Math.max(0, Math.floor(progressValue * 100)));
    if (tickIndex !== lastTickIndex) {
      lastTickIndex = tickIndex;
      for (let i = 0; i < ticks.length; i++) {
        ticks[i].classList.toggle("is-past", progressValue >= 1 || i < tickIndex);
        ticks[i].classList.toggle("is-now", progressValue < 1 && i === tickIndex);
      }
    }

    const stateKey = now < CENTURY_START_MS ? "before" : now >= CENTURY_TARGET_MS ? "done" : "counting";
    if (stateKey !== lastState) {
      lastState = stateKey;
      stateEl.dataset.state = stateKey;
      setText(
        stateText,
        stateKey === "before"
          ? t("尚未开始", "Not started yet")
          : stateKey === "done"
            ? t("目标日已到达", "Target date reached")
            : t("倒计时中", "Counting down")
      );
    }
  }

  update();
  const intervalId = window.setInterval(update, 250);

  return () => {
    if (disposed) return;
    disposed = true;
    window.clearInterval(intervalId);
  };
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

function mountMissing(root: HTMLElement, en: boolean): Cleanup {
  const section = h("div", "lab lab-missing");
  section.lang = en ? "en" : "zh-CN";
  section.append(
    h(
      "p",
      "lab-lead",
      en ? "That lab isn’t available. Choose gravity, life, or time." : "没有这个实验。请选择 gravity、life 或 time。"
    )
  );
  root.append(section);
  return () => undefined;
}

export function mountLab(id: string, root: HTMLElement, en: boolean): () => void {
  const hadLabClass = root.classList.contains("lab-content");
  let disposed = false;
  let inner: Cleanup | null = null;

  root.classList.add("lab-content");
  clearNode(root);

  try {
    switch (id) {
      case "gravity":
        inner = mountGravity(root, en);
        break;
      case "life":
        inner = mountLife(root, en);
        break;
      case "time":
        inner = mountTime(root, en);
        break;
      default:
        inner = mountMissing(root, en);
        break;
    }
  } catch {
    clearNode(root);
    const fallback = h("div", "lab lab-missing");
    fallback.lang = en ? "en" : "zh-CN";
    fallback.append(
      h("p", "lab-lead", en ? "This lab couldn’t be loaded." : "这个实验暂时无法加载。")
    );
    root.append(fallback);
    inner = null;
  }

  return () => {
    if (disposed) return;
    disposed = true;
    try {
      if (inner) inner();
    } catch {
      /* cleanup must always finish */
    }
    clearNode(root);
    if (!hadLabClass) root.classList.remove("lab-content");
  };
}
