(() => {
  "use strict";

  const SITE_CONFIG = {
    telegramUsername: "paaek",
    githubUsername: "ItsFLoweS",
    // После деплоя бесплатного Cloudflare Worker (без карты) можно вставить URL сюда:
    cloudflareWorkerUrl: "",
    localFallbackAvatar: "./assets/avatar.jpg",
  };

  const DEFAULT_PALETTE = {
    primary: "#9bb4ff",
    secondary: "#c4b5ff",
    tertiary: "#edb8d8",
    highlight: "#eef3ff",
    surface: "#070a14",
    surfaceDeep: "#03050b",
  };

  const DEFAULT_TRACKS = [
    {
      id: "smoke-it-off",
      title: "SMOKE IT OFF! (Slowed + Reverb)",
      artist: "Lumi Athena & jnhygs",
      cover: "./assets/covers/smoke-it-off.jpg",
      src: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/99/57/fb/9957fb42-cc3e-f32b-67ae-002963a99f13/mzaf_14742031256355465287.plus.aac.p.m4a",
      isLocal: false,
      nativeSlowed: true,
    },
    {
      id: "machine",
      title: "machine",
      artist: "auratoshi",
      cover: "./assets/covers/machine.jpg",
      src: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/ac/dd/62/acdd623e-c78d-114c-1dd6-0342041f5f27/mzaf_7148939070374650443.plus.aac.p.m4a",
      isLocal: false,
      nativeSlowed: false,
    },
    {
      id: "stressed-out",
      title: "Stressed Out",
      artist: "twenty one pilots",
      cover: "./assets/covers/stressed-out.jpg",
      src: "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/a9/74/e8/a974e8f2-0693-9371-bb6c-87047a486254/mzaf_1898989387861959316.plus.aac.p.m4a",
      isLocal: false,
      nativeSlowed: false,
    },
  ];

  const state = {
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    currentIndex: 0,
    isPlaying: false,
    isLoop: false,
    fxEnabled: true, // Always ON by default
    backendAvailable: false,
    perfLite: false,
    palette: { ...DEFAULT_PALETTE },
    audioCtx: null,
    mediaSource: null,
    dryGain: null,
    wetGain: null,
    convolver: null,
    lowpass: null,
    analyser: null,
    freqData: null,
    dspReady: false,
    dspFailed: false,
    visRafId: null,
    lastVisTs: 0,
  };

  const els = {
    auroraCanvas: document.getElementById("aurora-canvas"),
    heroAvatar: document.getElementById("hero-avatar"),
    tgDisplayName: document.getElementById("tg-display-name"),
    tgHandleLabel: document.getElementById("tg-handle-label"),
    mskDatetime: document.getElementById("msk-datetime"),
    contribMonths: document.getElementById("contrib-months"),
    contribGrid: document.getElementById("contrib-grid"),
    contribHoverInfo: document.getElementById("contrib-hover-info"),
    playerAmbientArt: document.getElementById("player-ambient-art"),
    playerMusicBadge: document.getElementById("player-music-badge"),
    coverWrap: document.getElementById("cover-wrap"),
    playerCover: document.getElementById("player-cover"),
    coverPlayBtn: document.getElementById("cover-play-btn"),
    coverPlayGlyph: document.getElementById("cover-play-glyph"),
    ringFill: document.getElementById("ring-fill"),
    trackTitle: document.getElementById("track-title"),
    trackArtist: document.getElementById("track-artist"),
    timeLabel: document.getElementById("time-label"),
    visualizerBars: document.getElementById("visualizer-bars"),
    seekSlider: document.getElementById("seek-slider"),
    prevBtn: document.getElementById("prev-btn"),
    playPauseBtn: document.getElementById("play-pause-btn"),
    mainPlayGlyph: document.getElementById("main-play-glyph"),
    nextBtn: document.getElementById("next-btn"),
    loopBtn: document.getElementById("loop-btn"),
    volumeSlider: document.getElementById("volume-slider"),
    tracklist: document.getElementById("tracklist"),
    tracklistCount: document.getElementById("tracklist-count"),
    toast: document.getElementById("toast"),
  };

  const audio = new Audio();
  audio.preload = "none";
  audio.crossOrigin = "anonymous";
  audio.volume = Number(els.volumeSlider.value) || 0.78;

  let toastTimer = null;
  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove("is-visible"), 2500);
  }

  /* ---------------- Auto Weak-PC Performance Detection ---------------- */

  function enablePerfLite() {
    if (state.perfLite) return;
    state.perfLite = true;
    document.body.classList.add("perf-lite");
  }

  function detectGpuIsLegacy() {
    try {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
      if (!gl) return true;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "") : "";
      if (!renderer) return false;
      return /GTX\s*[4567]\d\d|GT\s*[2-7]\d\d|GeForce\s*[4567]|Intel.*HD\s*Graphics|GMA|Radeon\s*HD|SwiftShader|llvmpipe|Microsoft Basic Render/i.test(
        renderer
      );
    } catch {
      return false;
    }
  }

  function initAutoPerformance() {
    const cores = navigator.hardwareConcurrency || 8;
    const ram = navigator.deviceMemory || 8;
    const reducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion || cores <= 4 || ram <= 6 || detectGpuIsLegacy()) {
      enablePerfLite();
      return;
    }

    let frames = 0;
    let slowFrames = 0;
    let totalDelta = 0;
    let lastTs = performance.now();

    function checkFrame(ts) {
      const dt = ts - lastTs;
      lastTs = ts;
      if (dt > 0 && dt < 250) {
        totalDelta += dt;
        frames += 1;
        if (dt > 34) slowFrames += 1;
      }
      if (slowFrames >= 3) {
        enablePerfLite();
        return;
      }
      if (frames < 24) {
        requestAnimationFrame(checkFrame);
      } else if (totalDelta / frames > 22) {
        enablePerfLite();
      }
    }

    requestAnimationFrame(checkFrame);
  }

  /* ---------------- Color Utilities & Static Aurora Canvas ---------------- */

  function hexToRgb(hex) {
    const clean = hex.replace("#", "");
    const num = parseInt(clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function rgbToHex(r, g, b) {
    const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
    return (
      "#" +
      [clamp(r), clamp(g), clamp(b)]
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")
    );
  }

  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h = 0;
    let s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    if (s === 0) {
      const val = Math.round(l * 255);
      return [val, val, val];
    }
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
      Math.round(hue2rgb(p, q, h) * 255),
      Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    ];
  }

  function liftForDarkUI(rgb, minSat = 0.42, targetLight = 0.72) {
    const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
    return hslToRgb(h, Math.max(s, minSat), Math.max(0.62, Math.min(0.84, (l + targetLight) / 2)));
  }

  function extractPaletteFromImage(img) {
    try {
      const size = 40;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, size, size);
      const { data } = ctx.getImageData(0, 0, size, size);

      const buckets = new Map();
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 180) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const [, s, l] = rgbToHsl(r, g, b);
        if (l < 0.12 || l > 0.94) continue;
        const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
        const prev = buckets.get(key) || { r: 0, g: 0, b: 0, count: 0, score: 0 };
        const weight = 0.5 + s * 2.2;
        prev.r += r;
        prev.g += g;
        prev.b += b;
        prev.count += 1;
        prev.score += weight;
        buckets.set(key, prev);
      }

      if (!buckets.size) return { ...DEFAULT_PALETTE };

      const sorted = Array.from(buckets.values())
        .map((item) => ({
          rgb: [item.r / item.count, item.g / item.count, item.b / item.count],
          score: item.score,
        }))
        .sort((a, b) => b.score - a.score);

      const chosen = [];
      for (const candidate of sorted) {
        const farEnough = chosen.every((picked) => {
          const dr = picked[0] - candidate.rgb[0];
          const dg = picked[1] - candidate.rgb[1];
          const db = picked[2] - candidate.rgb[2];
          return Math.sqrt(dr * dr + dg * dg + db * db) > 36;
        });
        if (farEnough) chosen.push(candidate.rgb);
        if (chosen.length >= 3) break;
      }

      const c1 = liftForDarkUI(chosen[0] || [155, 180, 255], 0.58, 0.74);
      const baseHsl = rgbToHsl(c1[0], c1[1], c1[2]);
      const c2 = chosen[1]
        ? liftForDarkUI(chosen[1], 0.52, 0.74)
        : hslToRgb((baseHsl[0] + 0.09) % 1, 0.65, 0.76);
      const c3 = chosen[2]
        ? liftForDarkUI(chosen[2], 0.48, 0.77)
        : hslToRgb((baseHsl[0] + 0.82) % 1, 0.6, 0.8);
      const highlight = hslToRgb(baseHsl[0], 0.72, 0.94);
      const surface = hslToRgb(baseHsl[0], 0.38, 0.055);
      const surfaceDeep = hslToRgb(baseHsl[0], 0.42, 0.028);

      return {
        primary: rgbToHex(...c1),
        secondary: rgbToHex(...c2),
        tertiary: rgbToHex(...c3),
        highlight: rgbToHex(...highlight),
        surface: rgbToHex(...surface),
        surfaceDeep: rgbToHex(...surfaceDeep),
      };
    } catch {
      return { ...DEFAULT_PALETTE };
    }
  }

  function renderAuroraOnce(palette) {
    const canvas = els.auroraCanvas;
    canvas.width = 160;
    canvas.height = 90;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const p = hexToRgb(palette.primary);
    const s = hexToRgb(palette.secondary);
    const t = hexToRgb(palette.tertiary);

    const blobs = [
      { x: 0.18, y: 0.22, r: 0.48, rgb: p, alpha: 0.34 },
      { x: 0.8, y: 0.24, r: 0.45, rgb: s, alpha: 0.28 },
      { x: 0.52, y: 0.78, r: 0.52, rgb: t, alpha: 0.22 },
      { x: 0.28, y: 0.72, r: 0.42, rgb: p, alpha: 0.18 },
    ];

    blobs.forEach((b) => {
      const cx = b.x * canvas.width;
      const cy = b.y * canvas.height;
      const radius = b.r * canvas.width;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      grad.addColorStop(0, `rgba(${b.rgb[0]}, ${b.rgb[1]}, ${b.rgb[2]}, ${b.alpha})`);
      grad.addColorStop(0.55, `rgba(${b.rgb[0]}, ${b.rgb[1]}, ${b.rgb[2]}, ${b.alpha * 0.32})`);
      grad.addColorStop(1, `rgba(${b.rgb[0]}, ${b.rgb[1]}, ${b.rgb[2]}, 0)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    });
  }

  function applyPalette(palette) {
    state.palette = { ...palette };
    const root = document.documentElement;
    const pRgb = hexToRgb(palette.primary);
    const sRgb = hexToRgb(palette.secondary);
    const tRgb = hexToRgb(palette.tertiary);

    root.style.setProperty("--c-primary", palette.primary);
    root.style.setProperty("--c-secondary", palette.secondary);
    root.style.setProperty("--c-tertiary", palette.tertiary);
    root.style.setProperty("--c-highlight", palette.highlight);
    root.style.setProperty("--c-surface", palette.surface);
    root.style.setProperty("--c-surface-deep", palette.surfaceDeep);

    root.style.setProperty("--rgb-primary", pRgb.join(", "));
    root.style.setProperty("--rgb-secondary", sRgb.join(", "));
    root.style.setProperty("--rgb-tertiary", tRgb.join(", "));

    renderAuroraOnce(palette);
  }

  /* ---------------- Avatar Resolution ---------------- */

  function buildAvatarCandidates(username) {
    const clean = username.replace(/^@/, "").trim() || SITE_CONFIG.telegramUsername;
    const list = [];

    if (SITE_CONFIG.cloudflareWorkerUrl) {
      const base = SITE_CONFIG.cloudflareWorkerUrl.replace(/\/$/, "");
      list.push(`${base}/?user=${encodeURIComponent(clean)}`);
    }

    if (state.backendAvailable || window.location.protocol.startsWith("http")) {
      list.push(`./api/telegram/avatar?user=${encodeURIComponent(clean)}`);
    }

    list.push(SITE_CONFIG.localFallbackAvatar);
    return list;
  }

  function loadImageWithCors(url, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        reject(new Error("timeout"));
      }, timeoutMs);

      img.onload = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (img.naturalWidth < 8) {
          reject(new Error("empty"));
          return;
        }
        resolve(img);
      };

      img.onerror = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error("error"));
      };

      img.src = url;
    });
  }

  async function resolveAndApplyAvatar(username) {
    const clean = username.replace(/^@/, "").trim() || SITE_CONFIG.telegramUsername;
    els.tgDisplayName.textContent = clean;
    els.tgHandleLabel.textContent = `t.me/${clean}`;

    for (const url of buildAvatarCandidates(clean)) {
      try {
        const img = await loadImageWithCors(url);
        els.heroAvatar.src = url;
        applyPalette(extractPaletteFromImage(img));
        return;
      } catch {
        // try next fallback
      }
    }
    els.heroAvatar.src = SITE_CONFIG.localFallbackAvatar;
  }

  /* ---------------- GitHub Contributions Graph (ItsFLoweS) ---------------- */

  function pluralContributions(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `${count} контрибуция`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} контрибуции`;
    return `${count} контрибуций`;
  }

  function renderContributionsCalendar(data) {
    const items = Array.isArray(data.contributions) ? data.contributions.slice() : [];
    items.sort((a, b) => a.date.localeCompare(b.date));

    els.contribGrid.innerHTML = "";
    els.contribMonths.innerHTML = "";

    if (!items.length) {
      return;
    }

    const firstDate = new Date(`${items[0].date}T00:00:00Z`);
    const leadingEmpty = firstDate.getUTCDay(); // 0=Sun..6=Sat

    const cells = [];
    for (let i = 0; i < leadingEmpty; i++) {
      cells.push(null);
    }
    items.forEach((item) => cells.push(item));

    const weekCount = Math.ceil(cells.length / 7);
    const monthNames = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
    els.contribMonths.style.gridTemplateColumns = `repeat(${weekCount}, minmax(11px, 1fr))`;

    let lastMonth = -1;
    for (let w = 0; w < weekCount; w++) {
      const slot = document.createElement("span");
      slot.className = "contrib-month-label";
      const weekSlice = cells.slice(w * 7, w * 7 + 7).find(Boolean);
      if (weekSlice) {
        const dt = new Date(`${weekSlice.date}T00:00:00Z`);
        const m = dt.getUTCMonth();
        if (m !== lastMonth) {
          slot.textContent = monthNames[m];
          lastMonth = m;
        }
      }
      els.contribMonths.appendChild(slot);
    }

    const frag = document.createDocumentFragment();
    cells.forEach((cell) => {
      const div = document.createElement("div");
      if (!cell) {
        div.className = "contrib-cell contrib-cell--empty";
        frag.appendChild(div);
        return;
      }
      const level = Math.max(0, Math.min(4, Number(cell.level) || 0));
      const count = Number(cell.count) || 0;
      div.className = "contrib-cell";
      div.dataset.level = String(level);
      div.dataset.date = cell.date;
      div.dataset.count = String(count);
      const label = `${cell.date}: ${count > 0 ? pluralContributions(count) : "нет активности"}`;
      div.title = label;
      frag.appendChild(div);
    });

    els.contribGrid.appendChild(frag);
    els.contribGrid.onmouseover = (e) => {
      const target = e.target.closest(".contrib-cell");
      if (!target || target.classList.contains("contrib-cell--empty")) return;
      els.contribHoverInfo.textContent = target.title;
    };
    els.contribGrid.onmouseleave = () => {
      els.contribHoverInfo.textContent = "Активность за последний год";
    };
  }

  async function loadAndRenderContributions() {
    const user = SITE_CONFIG.githubUsername;
    const sources = [];

    if (window.location.protocol.startsWith("http")) {
      sources.push(`./api/github/contributions?user=${encodeURIComponent(user)}`);
    }
    sources.push(`https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(user)}?y=last`);
    sources.push("./assets/contributions.json");

    for (const url of sources) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const resp = await fetch(url, { signal: controller.signal, cache: "no-store" });
        clearTimeout(timer);
        if (!resp.ok) continue;
        const json = await resp.json();
        const contribs = json.contributions || [];
        if (!contribs.length) continue;

        renderContributionsCalendar({ contributions: contribs });
        return;
      } catch {
        // try next source
      }
    }
  }

  /* ---------------- Web Audio Slowed + Reverb DSP ---------------- */

  function createImpulseResponse(ctx, durationSec = 2.1, decay = 2.6) {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const n = i / length;
        channelData[i] = (Math.random() * 2 - 1) * Math.pow(1 - n, decay);
      }
    }
    return impulse;
  }

  function ensureWebAudioDsp() {
    if (state.dspReady || state.dspFailed) return;
    try {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextCtor) {
        state.dspFailed = true;
        return;
      }
      const ctx = new AudioContextCtor();
      const source = ctx.createMediaElementSource(audio);
      const dryGain = ctx.createGain();
      const wetGain = ctx.createGain();
      const convolver = ctx.createConvolver();
      const lowpass = ctx.createBiquadFilter();
      const analyser = ctx.createAnalyser();

      convolver.buffer = createImpulseResponse(ctx, 2.2, 2.8);
      lowpass.type = "lowpass";
      lowpass.frequency.value = 18000;
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.78;

      source.connect(dryGain);
      dryGain.connect(analyser);

      source.connect(lowpass);
      lowpass.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(analyser);

      analyser.connect(ctx.destination);

      state.audioCtx = ctx;
      state.mediaSource = source;
      state.dryGain = dryGain;
      state.wetGain = wetGain;
      state.convolver = convolver;
      state.lowpass = lowpass;
      state.analyser = analyser;
      state.freqData = new Uint8Array(analyser.frequencyBinCount);
      state.dspReady = true;
      syncAudioFxState();
    } catch {
      state.dspFailed = true;
    }
  }

  function syncAudioFxState() {
    const track = state.tracks[state.currentIndex];
    const on = state.fxEnabled;

    if ("preservesPitch" in audio) audio.preservesPitch = false;
    if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = false;
    if ("mozPreservesPitch" in audio) audio.mozPreservesPitch = false;

    if (on) {
      audio.playbackRate = track && track.nativeSlowed ? 0.96 : 0.87;
    } else {
      audio.playbackRate = 1.0;
    }

    if (state.dspReady && state.audioCtx) {
      const now = state.audioCtx.currentTime;
      state.dryGain.gain.setTargetAtTime(on ? 0.78 : 1.0, now, 0.04);
      state.wetGain.gain.setTargetAtTime(on ? 0.34 : 0.0, now, 0.04);
      state.lowpass.frequency.setTargetAtTime(on ? 4600 : 18500, now, 0.05);
    }
  }

  /* ---------------- Visualizer ---------------- */

  function initVisualizer() {
    els.visualizerBars.innerHTML = "";
    for (let i = 0; i < 32; i++) {
      const bar = document.createElement("span");
      bar.className = "vis-bar";
      bar.style.transform = `scaleY(${(0.18 + ((i * 7) % 5) * 0.04).toFixed(2)})`;
      els.visualizerBars.appendChild(bar);
    }
  }

  function resetVisualizerIdle() {
    const bars = els.visualizerBars.children;
    for (let i = 0; i < bars.length; i++) {
      bars[i].style.transform = "scaleY(0.16)";
    }
  }

  function stopVisualizerLoop() {
    if (state.visRafId !== null) {
      cancelAnimationFrame(state.visRafId);
      state.visRafId = null;
    }
    resetVisualizerIdle();
  }

  function startVisualizerLoop() {
    if (state.visRafId !== null) return;
    const minInterval = state.perfLite ? 66 : 33;

    const tick = (ts) => {
      if (!state.isPlaying) {
        state.visRafId = null;
        resetVisualizerIdle();
        return;
      }

      if (ts - state.lastVisTs >= minInterval) {
        state.lastVisTs = ts;
        const bars = els.visualizerBars.children;

        if (state.dspReady && state.analyser && state.freqData) {
          state.analyser.getByteFrequencyData(state.freqData);
          const step = Math.max(1, Math.floor(state.freqData.length / bars.length));
          let hasEnergy = false;
          for (let i = 0; i < bars.length; i++) {
            const val = state.freqData[(i * step) % state.freqData.length] || 0;
            if (val > 2) hasEnergy = true;
            const scale = Math.max(0.15, Math.min(1, val / 255));
            bars[i].style.transform = `scaleY(${scale.toFixed(2)})`;
          }
          if (!hasEnergy) {
            drawSyntheticWave(bars, ts);
          }
        } else {
          drawSyntheticWave(bars, ts);
        }
      }

      state.visRafId = requestAnimationFrame(tick);
    };

    state.visRafId = requestAnimationFrame(tick);
  }

  function drawSyntheticWave(bars, ts) {
    const t = ts * 0.004;
    for (let i = 0; i < bars.length; i++) {
      const scale = 0.22 + Math.abs(Math.sin(t + i * 0.42) * Math.cos(t * 0.55 - i * 0.2)) * 0.72;
      bars[i].style.transform = `scaleY(${scale.toFixed(2)})`;
    }
  }

  /* ---------------- Music Player ---------------- */

  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function renderTracklist() {
    els.tracklist.innerHTML = "";
    els.tracklistCount.textContent = `${state.tracks.length} трека`;

    state.tracks.forEach((track, idx) => {
      const card = document.createElement("div");
      card.className = "track-row" + (idx === state.currentIndex ? " is-active" : "");
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");

      const glyph = idx === state.currentIndex && state.isPlaying ? "❚❚" : "▶";

      card.innerHTML = `
        <div class="track-row__thumb">
          <img src="${track.cover}" alt="${track.title}" loading="lazy" />
        </div>
        <div class="track-row__info">
          <span class="track-row__title">${track.title}</span>
          <span class="track-row__artist">${track.artist}</span>
        </div>
        <div class="track-row__actions">
          <span class="track-row__glyph">${glyph}</span>
        </div>
      `;

      card.addEventListener("click", () => {
        if (idx === state.currentIndex) {
          togglePlay();
        } else {
          selectTrack(idx, true);
        }
      });

      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (idx === state.currentIndex) togglePlay();
          else selectTrack(idx, true);
        }
      });

      card.addEventListener("dragover", (e) => e.preventDefault());
      card.addEventListener("drop", async (e) => {
        e.preventDefault();
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) await attachFullTrackFile(idx, file);
      });

      els.tracklist.appendChild(card);
    });
  }

  async function attachFullTrackFile(trackIdx, file) {
    const track = state.tracks[trackIdx];
    if (!track) return;

    if (state.backendAvailable) {
      try {
        showToast(`Загружаю ${file.name}...`);
        const resp = await fetch(`./api/audio/${encodeURIComponent(track.id)}`, {
          method: "POST",
          headers: {
            "Content-Type": file.type || "application/octet-stream",
            "X-Filename": encodeURIComponent(file.name),
          },
          body: file,
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.src) {
            track.src = `${data.src}?v=${Date.now()}`;
            track.isLocal = true;
            showToast(`Полный трек сохранён в audio/: ${track.title}`);
            await selectTrack(trackIdx, true);
            return;
          }
        }
      } catch {
        // fallback below
      }
    }

    const blobUrl = URL.createObjectURL(file);
    track.src = blobUrl;
    track.isLocal = true;
    showToast(`Загружен полный трек: ${file.name}`);
    await selectTrack(trackIdx, true);
  }

  function updateNowPlayingUI() {
    const track = state.tracks[state.currentIndex];
    if (!track) return;

    els.trackTitle.textContent = track.title;
    els.trackArtist.textContent = track.artist;
    els.playerCover.src = track.cover;
    els.playerAmbientArt.style.backgroundImage = `url("${track.cover}")`;

    const glyph = state.isPlaying ? "⏸" : "▶";
    els.coverPlayGlyph.textContent = glyph;
    els.mainPlayGlyph.textContent = glyph;
    els.playerMusicBadge.classList.toggle("is-live", state.isPlaying);
    els.coverWrap.classList.toggle("is-spinning", state.isPlaying);

    renderTracklist();
  }

  async function selectTrack(index, autoplay = false) {
    state.currentIndex = (index + state.tracks.length) % state.tracks.length;
    const track = state.tracks[state.currentIndex];

    audio.src = track.src;
    audio.load();
    syncAudioFxState();
    els.seekSlider.value = 0;
    els.ringFill.style.strokeDashoffset = "131.95";
    els.timeLabel.textContent = track.isLocal ? "0:00 / --:--" : "0:00 / 0:30";
    updateNowPlayingUI();

    if (autoplay) {
      await playCurrent();
    }
  }

  async function playCurrent() {
    ensureWebAudioDsp();
    if (state.audioCtx && state.audioCtx.state === "suspended") {
      try {
        await state.audioCtx.resume();
      } catch {}
    }

    if (!audio.src) {
      audio.src = state.tracks[state.currentIndex].src;
    }

    syncAudioFxState();
    try {
      await audio.play();
      state.isPlaying = true;
      updateNowPlayingUI();
      startVisualizerLoop();
    } catch {
      state.isPlaying = false;
      updateNowPlayingUI();
      stopVisualizerLoop();
      showToast("Нажми Play ещё раз для запуска звука");
    }
  }

  function pauseCurrent() {
    audio.pause();
    state.isPlaying = false;
    updateNowPlayingUI();
    stopVisualizerLoop();
  }

  function togglePlay() {
    if (state.isPlaying) pauseCurrent();
    else playCurrent();
  }

  function bindPlayerEvents() {
    els.playPauseBtn.addEventListener("click", togglePlay);
    els.coverPlayBtn.addEventListener("click", togglePlay);
    els.prevBtn.addEventListener("click", () => selectTrack(state.currentIndex - 1, true));
    els.nextBtn.addEventListener("click", () => selectTrack(state.currentIndex + 1, true));

    els.loopBtn.addEventListener("click", () => {
      state.isLoop = !state.isLoop;
      audio.loop = state.isLoop;
      els.loopBtn.classList.toggle("is-active", state.isLoop);
      showToast(state.isLoop ? "Повтор трека включён" : "Повтор выключен");
    });

    els.volumeSlider.addEventListener("input", () => {
      audio.volume = Number(els.volumeSlider.value);
    });

    let seeking = false;
    els.seekSlider.addEventListener("input", () => {
      seeking = true;
      const pct = Number(els.seekSlider.value) / 100;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        els.timeLabel.textContent = `${formatTime(audio.duration * pct)} / ${formatTime(audio.duration)}`;
      }
    });

    els.seekSlider.addEventListener("change", () => {
      const pct = Number(els.seekSlider.value) / 100;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = audio.duration * pct;
      }
      seeking = false;
    });

    audio.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        els.timeLabel.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
      }
    });

    audio.addEventListener("timeupdate", () => {
      if (seeking) return;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 30;
      const cur = audio.currentTime || 0;
      const ratio = Math.max(0, Math.min(1, cur / dur));
      els.seekSlider.value = (ratio * 100).toFixed(1);
      els.ringFill.style.strokeDashoffset = (131.95 * (1 - ratio)).toFixed(2);
      els.timeLabel.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    });

    audio.addEventListener("ended", () => {
      if (!state.isLoop) {
        selectTrack(state.currentIndex + 1, true);
      }
    });

    audio.addEventListener("error", () => {
      showToast("Не удалось загрузить аудиопоток трека");
      state.isPlaying = false;
      updateNowPlayingUI();
      stopVisualizerLoop();
    });

    document.addEventListener("keydown", (e) => {
      if (e.code !== "Space") return;
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      e.preventDefault();
      togglePlay();
    });
  }

  /* ---------------- Glass Interactions (Skipped in perf-lite) ---------------- */

  function initGlassInteractions() {
    if (state.perfLite) return;

    document.querySelectorAll("[data-caustic]").forEach((card) => {
      let rafPending = false;
      card.addEventListener("pointermove", (e) => {
        if (state.perfLite || rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          const rect = card.getBoundingClientRect();
          const x = ((e.clientX - rect.left) / rect.width) * 100;
          const y = ((e.clientY - rect.top) / rect.height) * 100;
          card.style.setProperty("--mx", `${x.toFixed(1)}%`);
          card.style.setProperty("--my", `${y.toFixed(1)}%`);
          card.style.setProperty("--spot-opacity", "1");
        });
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--spot-opacity", "0");
      });
    });

    document.querySelectorAll("[data-magnetic]").forEach((btn) => {
      btn.addEventListener("pointermove", (e) => {
        if (state.perfLite) return;
        const rect = btn.getBoundingClientRect();
        const dx = (e.clientX - (rect.left + rect.width / 2)) * 0.12;
        const dy = (e.clientY - (rect.top + rect.height / 2)) * 0.16;
        btn.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      });
      btn.addEventListener("pointerleave", () => {
        btn.style.transform = "";
      });
    });
  }

  /* ---------------- Backend Probe & Moscow Date/Time ---------------- */

  async function probeBackend() {
    if (!window.location.protocol.startsWith("http")) return;

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const healthResp = await fetch("./api/health", { signal: controller.signal });
      clearTimeout(timer);
      if (healthResp.ok) {
        state.backendAvailable = true;
      }
    } catch {
      return;
    }

    if (state.backendAvailable) {
      try {
        const tracksResp = await fetch("./api/tracks");
        if (tracksResp.ok) {
          const payload = await tracksResp.json();
          if (Array.isArray(payload.tracks) && payload.tracks.length) {
            state.tracks = payload.tracks;
            audio.src = state.tracks[0].src;
            syncAudioFxState();
            updateNowPlayingUI();
          }
        }
      } catch {
        // keep defaults
      }
    }
  }

  function updateMoscowDateTime() {
    try {
      const now = new Date();
      const dateStr = new Intl.DateTimeFormat("ru-RU", {
        timeZone: "Europe/Moscow",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(now);
      const timeStr = new Intl.DateTimeFormat("ru-RU", {
        timeZone: "Europe/Moscow",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(now);
      els.mskDatetime.textContent = `${dateStr} · ${timeStr} MSK`;
    } catch {
      const now = new Date();
      const d = String(now.getDate()).padStart(2, "0");
      const m = String(now.getMonth() + 1).padStart(2, "0");
      const y = now.getFullYear();
      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      const ss = String(now.getSeconds()).padStart(2, "0");
      els.mskDatetime.textContent = `${d}.${m}.${y} · ${hh}:${mm}:${ss}`;
    }
  }

  /* ---------------- Boot ---------------- */

  async function init() {
    initAutoPerformance();
    applyPalette(DEFAULT_PALETTE);
    initVisualizer();
    initGlassInteractions();
    bindPlayerEvents();

    updateMoscowDateTime();
    setInterval(updateMoscowDateTime, 1000);

    audio.src = state.tracks[0].src;
    syncAudioFxState();
    updateNowPlayingUI();

    await probeBackend();
    await Promise.all([
      resolveAndApplyAvatar(SITE_CONFIG.telegramUsername),
      loadAndRenderContributions(),
    ]);
  }

  init();
})();
