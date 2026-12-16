import {
  createIcons,
  VolumeOff,
  Volume2,
  Info,
  Moon,
  Sun,
  RotateCcw,
  Pause,
  Play,
  X,
  ArrowUpRight,
} from "lucide";
import { mountLab } from "./labs";
const $ = <T extends HTMLElement = HTMLElement>(s: string) =>
  document.querySelector<T>(s)!;
const icons = {
  VolumeOff,
  Volume2,
  Info,
  Moon,
  Sun,
  RotateCcw,
  Pause,
  Play,
  X,
  ArrowUpRight,
};
const modal = $<HTMLDialogElement>("#modal"),
  content = $(".lab-content");
const reduced = matchMedia("(prefers-reduced-motion:reduce)").matches;
let en = location.search.includes("lang=en"),
  night = false,
  spinning = !reduced,
  sound = false;
let globe: ReturnType<typeof import("./planet").createPlanet> | undefined;
let audio: AudioContext | undefined,
  timer = 0,
  note = 0;
const word = (zh: string, english: string) => (en ? english : zh);
const start = Date.parse("2026-12-16T00:00:00+08:00"),
  end = Date.parse("2126-12-16T00:00:00+08:00");
function tick() {
  const now = Date.now(),
    day = String(
      Math.max(1, Math.floor((now - start) / 86400000) + 1),
    ).padStart(3, "0");
  $("#day").textContent = word(
    `星球历 · 第 ${day} 天`,
    `PLANET LOG · DAY ${day}`,
  );
  const left = Math.max(0, Math.floor((end - now) / 1000));
  $("#ticker").textContent =
    Math.floor(left / 86400) +
    word(" 天  ", " d  ") +
    [3600, 60, 1]
      .map((v, i) =>
        String(Math.floor(left / v) % (i ? 60 : 24)).padStart(2, "0"),
      )
      .join(":");
}
function music() {
  if (!sound || !audio || document.hidden) return;
  const ctx = audio,
    frequency = [261.63, 392, 493.88, 329.63, 440, 293.66, 392, 523.25][
      note++ % 8
    ];
  for (const [ratio, gain] of [
    [1, 0.037],
    [0.5, 0.027],
    [2.003, 0.009],
  ]) {
    const osc = ctx.createOscillator(),
      volume = ctx.createGain(),
      t = ctx.currentTime;
    osc.frequency.value = frequency * ratio;
    volume.gain.setValueAtTime(0, t);
    volume.gain.linearRampToValueAtTime(gain, t + 0.15);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + 3.75);
    osc.connect(volume).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 4);
  }
}
function refresh() {
  document.documentElement.lang = en ? "en" : "zh-CN";
  document.title = "WERLD · 2126 — " + word("百年星球", "Tiny planet");
  document
    .querySelectorAll<HTMLElement>("[data-zh]")
    .forEach((el) => (el.textContent = (en ? el.dataset.en : el.dataset.zh)!));
  $("#lang").textContent = word("EN", "中文");
  const label = (id: string, text: string, icon?: string) => {
    const b = $("#" + id);
    b.title = text;
    b.setAttribute("aria-label", text);
    if (icon) b.innerHTML = `<i data-icon="${icon}"></i>`;
  };
  label("info", word("关于星球", "About this world"));
  label("close", word("关闭", "Close"));
  label("lang", word("Switch to English", "切换到中文"));
  label(
    "spin",
    spinning
      ? word("暂停自转", "Pause rotation")
      : word("开始自转", "Resume rotation"),
    spinning ? "pause" : "play",
  );
  label(
    "mode",
    night
      ? word("切换到白昼", "Switch to day")
      : word("切换到夜晚", "Switch to night"),
    night ? "sun" : "moon",
  );
  label("reset", word("恢复视角", "Reset view"));
  label(
    "sound",
    sound ? word("关闭音乐", "Mute") : word("播放音乐", "Play music"),
    sound ? "volume-2" : "volume-off",
  );
  $("#hint").textContent = word("拖动旋转星球", "Drag to rotate");
  $("#planet").setAttribute(
    "aria-label",
    word("可拖动的三维星球", "Rotatable 3D planet"),
  );
  createIcons({ icons, nameAttr: "data-icon" });
  tick();
}
$("#lang").onclick = () => {
  en = !en;
  refresh();
};
$("#sound").onclick = () => {
  sound = !sound;
  if (sound) {
    audio = new AudioContext();
    void audio.resume();
    music();
    timer = window.setInterval(music, 2100);
  } else {
    clearInterval(timer);
    void audio?.close();
    audio = undefined;
  }
  refresh();
};
$("#mode").onclick = () => {
  night = !night;
  globe?.night(night);
  refresh();
};
$("#spin").onclick = () => {
  spinning = !spinning;
  globe?.spin(spinning);
  refresh();
};
$("#planet").addEventListener("pointerdown", (e) => {
  if (e.button === 0 && spinning) {
    spinning = false;
    globe?.spin(false);
    refresh();
  }
});
$("#reset").onclick = () => {
  globe?.reset();
  globe?.spin(spinning);
};
let clean = () => {};
function open(id: string) {
  if (modal.open) return;
  $("#lab-title").textContent =
    id === "info"
      ? word("关于这颗星球", "About this world")
      : $(`[data-lab="${id}"] strong`).textContent;
  content.replaceChildren();
  modal.showModal();
  modal.scrollTop = 0;
  globe?.spin(false);
  if (id === "info") {
    content.innerHTML = `<div class="story">${word("<strong>2026 年 12 月 16 日</strong><p>这天，werld.loc.cc 注册成功。到期日写着 2126 年 12 月 16 日。于是我们把这两天之间的 36,524 个日子，做成了一颗小星球。</p><p>拖动星球寻找灯塔、天文台和树木，或从主页直接选一个实验。月亮按钮能点亮岛上的夜色，扬声器会奏起一段由浏览器合成的旋律。</p><p>生日只用于本页计算。本站没有添加追踪脚本。</p>", "<strong>16 December 2026</strong><p>When werld.loc.cc was registered, its expiry date read 16 December 2126. We gave the 36,524 days between those dates a little world of their own.</p><p>Drag the planet to find its lighthouse, observatory and trees, or choose an experiment from the menu. Try the moon for nightfall or the speaker for a melody generated by your browser.</p><p>Birthday calculations stay in this page. No tracking scripts are included.</p>")}<a href="https://github.com/werldl517-cyber/werld-2126" target="_blank" rel="noopener noreferrer">GitHub ↗</a><a href="./century.html">${word("轻量时钟", "Lite clock")} ↗</a></div>`;
  } else clean = mountLab(id, content, en);
}
$("#info").onclick = () => open("info");
for (const button of document.querySelectorAll<HTMLElement>("[data-lab]"))
  button.onclick = () => open(button.dataset.lab!);
$("#close").onclick = () => modal.close();
modal.onclick = (e) => {
  if (e.target === modal) {
    const b = modal.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      modal.close();
  }
};
modal.onclose = () => {
  clean();
  clean = () => {};
  content.replaceChildren();
  globe?.spin(spinning);
};
function sky() {
  const c = $<HTMLCanvasElement>("#stars"),
    ctx = c.getContext("2d")!,
    scale = Math.min(devicePixelRatio, 2),
    w = c.clientWidth,
    h = c.clientHeight;
  c.width = w * scale;
  c.height = h * scale;
  ctx.scale(scale, scale);
  let seed = 2126;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < (w * h) / 1850; i++) {
    const x = w * rand(),
      y = h * rand(),
      r = 0.28 + rand() ** 4 * 1.25;
    ctx.fillStyle = i % 7 === 0 ? "#ffcf97" : "#d4eaff";
    ctx.globalAlpha = 0.24 + rand() * 0.62;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (i % 37 === 0) {
      ctx.beginPath();
      for (let j = 0; j < 8; j++) {
        const l = j % 2 === 0 ? 4 + r : 1;
        ctx.lineTo(
          x + Math.sin((j * Math.PI) / 4) * l,
          y + Math.cos((j * Math.PI) / 4) * l,
        );
      }
      ctx.fill();
    }
  }
}
sky();
addEventListener("resize", sky);
refresh();
setInterval(tick, 1000);
import("./planet")
  .then(({ createPlanet }) => {
    globe = createPlanet($<HTMLCanvasElement>("#planet"), open);
    globe.night(night);
    globe.spin(spinning && !modal.open);
    $("#poster").hidden = true;
  })
  .catch((error) => {
    console.warn("3D rendering unavailable", error);
    $(".planet-controls").hidden = true;
    $("#planet").hidden = true;
    $("#world").classList.add("fallback");
  });
