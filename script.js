/*
 * NetSpeedMeter — Phase 3: UI Controller + Real Speed Test Engine
 * ---------------------------------------------------------------
 * Includes:
 *  - Dark / Light theme switcher (persisted in LocalStorage)
 *  - Mobile navigation toggle & toast notifications
 *  - Circular SVG speedometer controller
 *  - Real Network Information loader (IP, ISP, Location, Browser, Connection Type)
 *  - Real Speed Test Engine:
 *      * Ping & Jitter via repeated uncached HTTPS requests + performance.now()
 *      * Download via streaming Fetch API (ReadableStream) to Cloudflare Speed endpoints
 *      * Upload via incompressible random payload POSTs (confirmed server receipt)
 *      * Full cancellation via AbortController
 *      * Honest Quality & Stability assessment (no simulated or fake numbers)
 */

document.addEventListener("DOMContentLoaded", () => {
  // ---------------- DOM ELEMENTS ----------------
  const rootEl = document.documentElement;
  const themeToggleBtn = document.getElementById("theme-toggle-btn");
  const themeIconSun = document.getElementById("theme-icon-sun");
  const themeIconMoon = document.getElementById("theme-icon-moon");
  const themeLabel = document.getElementById("theme-label");

  const mobileNavToggle = document.getElementById("mobile-nav-toggle");
  const mainNav = document.getElementById("main-nav");

  const connectionPill = document.getElementById("connection-pill");
  const connectionPillText = connectionPill?.querySelector(".status-text");
  const networkStatusEl = document.getElementById("info-network-status");

  const heroCard = document.getElementById("speedometer-section");
  const stateLabel = document.getElementById("test-state-label");
  const activePhaseLabel = document.getElementById("active-phase-label");
  const liveSpeedValue = document.getElementById("live-speed-value");
  const gaugeNeedle = document.getElementById("gauge-needle");
  const gaugeProgressArc = document.getElementById("gauge-progress-arc");

  const progressBar = document.getElementById("test-progress-bar");
  const progressStepText = document.getElementById("progress-step-text");
  const progressPercentText = document.getElementById("progress-percent-text");

  const startBtn = document.getElementById("start-test-btn");
  const stopBtn = document.getElementById("stop-test-btn");
  const resetBtn = document.getElementById("reset-test-btn");
  const errorBanner = document.getElementById("error-banner");
  const toastContainer = document.getElementById("toast-container");

  // Statistics elements
  const statDownloadEl = document.getElementById("stat-download");
  const statUploadEl = document.getElementById("stat-upload");
  const statPingEl = document.getElementById("stat-ping");
  const statJitterEl = document.getElementById("stat-jitter");
  const statPacketLossEl = document.getElementById("stat-packet-loss");
  const statQualityEl = document.getElementById("stat-quality");
  const stabilityBadgeEl = document.getElementById("stability-badge");

  // Comparison bar elements
  const compBarDl = document.getElementById("comparison-bar-dl");
  const compBarUl = document.getElementById("comparison-bar-ul");
  const compValDl = document.getElementById("comparison-val-dl");
  const compValUl = document.getElementById("comparison-val-ul");
  const compRatioEl = document.getElementById("comparison-ratio");

  // Network info elements
  const infoIpEl = document.getElementById("info-ip");
  const infoIspEl = document.getElementById("info-isp");
  const infoLocationEl = document.getElementById("info-location");
  const infoBrowserEl = document.getElementById("info-browser");
  const infoConnTypeEl = document.getElementById("info-connection-type");

  // Full SVG arc length for r=112 across a 240-degree sweep
  const GAUGE_ARC_LENGTH = 469.14;
  const GAUGE_MAX_MBPS = 200;

  // Real measurement endpoints (Cloudflare Speed Test CORS-enabled endpoints)
  const SPEED_ENDPOINTS = {
    download: "https://speed.cloudflare.com/__down",
    upload: "https://speed.cloudflare.com/__up",
  };

  // Active test state
  let activeAbortController = null;
  let isTestRunning = false;
  let lastCompletedResult = null;

  // ---------------- TOAST & ERROR HELPERS ----------------
  function showToast(message, type = "info") {
    if (!toastContainer) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.remove();
    }, 3800);
  }

  function showError(message) {
    if (!errorBanner) return;
    errorBanner.textContent = message;
    errorBanner.hidden = false;
  }

  function clearError() {
    if (!errorBanner) return;
    errorBanner.textContent = "";
    errorBanner.hidden = true;
  }

  // ---------------- THEME SWITCHER (MIDNIGHT SIGNAL DEFAULT) ----------------
  const THEME_STORAGE_KEY = "netspeedmeter_theme";

  function applyTheme(theme) {
    const safeTheme = theme === "light" ? "light" : "dark";
    rootEl.setAttribute("data-theme", safeTheme);

    if (themeIconSun && themeIconMoon && themeLabel) {
      if (safeTheme === "dark") {
        themeIconSun.hidden = false;
        themeIconMoon.hidden = true;
        themeLabel.textContent = "Light";
      } else {
        themeIconSun.hidden = true;
        themeIconMoon.hidden = false;
        themeLabel.textContent = "Dark";
      }
    }
    localStorage.setItem(THEME_STORAGE_KEY, safeTheme);
    window.dispatchEvent(new CustomEvent("netspeedmeter:themechange", { detail: { theme: safeTheme } }));
  }

  applyTheme(localStorage.getItem(THEME_STORAGE_KEY) || "dark");

  themeToggleBtn?.addEventListener("click", () => {
    const current = rootEl.getAttribute("data-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // ---------------- MOBILE NAVIGATION ----------------
  mobileNavToggle?.addEventListener("click", () => {
    const isOpen = mainNav.classList.toggle("open");
    mobileNavToggle.setAttribute("aria-expanded", String(isOpen));
  });

  mainNav?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      mainNav.classList.remove("open");
      mobileNavToggle?.setAttribute("aria-expanded", "false");
    });
  });

  // ---------------- ONLINE / OFFLINE STATUS ----------------
  function updateOnlineStatus() {
    const isOnline = navigator.onLine;
    const statusText = isOnline ? "Online" : "Offline";

    if (connectionPill && connectionPillText) {
      connectionPillText.textContent = statusText;
      connectionPill.classList.toggle("offline", !isOnline);
    }
    if (networkStatusEl) {
      networkStatusEl.textContent = statusText;
    }
  }

  updateOnlineStatus();
  window.addEventListener("online", updateOnlineStatus);
  window.addEventListener("offline", updateOnlineStatus);

  // ---------------- SPEEDOMETER GAUGE CONTROLLER ----------------
  // Generates crisp, mathematically aligned ticks and 0–500 Mbps labels
  function buildGaugeDial() {
    const ticksGroup = document.getElementById("gauge-ticks");
    const labelsGroup = document.getElementById("gauge-labels");
    if (!ticksGroup || !labelsGroup) return;

    const svgNS = "http://www.w3.org/2000/svg";
    const cx = 170;
    const cy = 160;
    const stepValues = [0, 25, 50, 75, 100, 125, 150, 175, 200];

    ticksGroup.innerHTML = "";
    labelsGroup.innerHTML = "";

    stepValues.forEach((val) => {
      const ratio = val / GAUGE_MAX_MBPS;
      const needleDeg = -120 + ratio * 240; // -120° (left) to +120° (right)
      const svgRad = ((needleDeg - 90) * Math.PI) / 180; // 0° needle = straight up (-90° SVG)
      const isMajor = val % 50 === 0;

      const rInner = 123;
      const rOuter = isMajor ? 131 : 127.5;

      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", (cx + rInner * Math.cos(svgRad)).toFixed(2));
      line.setAttribute("y1", (cy + rInner * Math.sin(svgRad)).toFixed(2));
      line.setAttribute("x2", (cx + rOuter * Math.cos(svgRad)).toFixed(2));
      line.setAttribute("y2", (cy + rOuter * Math.sin(svgRad)).toFixed(2));
      line.setAttribute("class", isMajor ? "gauge-tick-major" : "gauge-tick-minor");
      ticksGroup.appendChild(line);

      const rLabel = 145;
      const text = document.createElementNS(svgNS, "text");
      text.setAttribute("x", (cx + rLabel * Math.cos(svgRad)).toFixed(2));
      text.setAttribute("y", (cy + rLabel * Math.sin(svgRad)).toFixed(2));
      text.setAttribute("text-anchor", "middle");
      text.setAttribute("dominant-baseline", "central");
      text.textContent = String(val);
      labelsGroup.appendChild(text);
    });
  }

  buildGaugeDial();

  function mapMbpsToRatio(mbps) {
    const value = Math.max(0, Number(mbps) || 0);
    return Math.min(value / GAUGE_MAX_MBPS, 1);
  }

  function setGaugeValue(mbps) {
    const ratio = mapMbpsToRatio(mbps);
    const angle = -120 + ratio * 240;
    const offset = GAUGE_ARC_LENGTH * (1 - ratio);

    if (gaugeNeedle) {
      gaugeNeedle.style.transform = `rotate(${angle.toFixed(2)}deg)`;
    }
    if (gaugeProgressArc) {
      gaugeProgressArc.style.strokeDashoffset = offset.toFixed(2);
    }
    if (liveSpeedValue) {
      liveSpeedValue.textContent = (Number(mbps) || 0).toFixed(2);
    }
  }

  function setTestState(state, labelText, phaseText = "READY") {
    if (heroCard) {
      heroCard.setAttribute("data-state", state);
      heroCard.setAttribute("data-phase", phaseText);
    }
    if (stateLabel) stateLabel.textContent = labelText;
    if (activePhaseLabel) activePhaseLabel.textContent = phaseText;
  }

  function setProgress(percent, stepText) {
    const clamped = Math.max(0, Math.min(100, percent));
    if (progressBar) progressBar.style.width = `${clamped}%`;
    if (progressPercentText) progressPercentText.textContent = `${Math.round(clamped)}%`;
    if (progressStepText && stepText) progressStepText.textContent = stepText;
  }

  function updateComparisonBar(dlMbps, ulMbps) {
    const dl = Number(dlMbps);
    const ul = Number(ulMbps);
    const hasDl = Number.isFinite(dl) && dl >= 0;
    const hasUl = Number.isFinite(ul) && ul >= 0;

    if (!hasDl && !hasUl) {
      if (compBarDl) compBarDl.style.width = "0%";
      if (compBarUl) compBarUl.style.width = "0%";
      if (compValDl) compValDl.textContent = "--";
      if (compValUl) compValUl.textContent = "--";
      if (compRatioEl) compRatioEl.textContent = "--";
      return;
    }

    const maxSpeed = Math.max(dl || 0, ul || 0, 1);
    if (compBarDl) compBarDl.style.width = `${hasDl ? (dl / maxSpeed) * 100 : 0}%`;
    if (compBarUl) compBarUl.style.width = `${hasUl ? (ul / maxSpeed) * 100 : 0}%`;
    if (compValDl) compValDl.textContent = hasDl ? `${dl.toFixed(2)} Mbps` : "--";
    if (compValUl) compValUl.textContent = hasUl ? `${ul.toFixed(2)} Mbps` : "--";

    if (compRatioEl) {
      if (hasDl && hasUl && ul > 0) {
        compRatioEl.textContent = `DL/UL Ratio ${(dl / ul).toFixed(2)} : 1`;
      } else {
        compRatioEl.textContent = "--";
      }
    }
  }

  function resetDashboardUI() {
    if (isTestRunning) return;
    setGaugeValue(0);
    setTestState("idle", "Idle — Ready to measure", "READY");
    setProgress(0, "Press Start Speed Test to begin");
    clearError();

    if (startBtn) startBtn.disabled = false;
    if (stopBtn) stopBtn.disabled = true;

    if (statDownloadEl) statDownloadEl.textContent = "-- Mbps";
    if (statUploadEl) statUploadEl.textContent = "-- Mbps";
    if (statPingEl) statPingEl.textContent = "-- ms";
    if (statJitterEl) statJitterEl.textContent = "-- ms";
    if (statPacketLossEl) statPacketLossEl.textContent = "Unavailable (HTTP)";
    if (statQualityEl) statQualityEl.textContent = "--";
    if (stabilityBadgeEl) stabilityBadgeEl.textContent = "Stability: --";

    updateComparisonBar(null, null);
    window.dispatchEvent(new CustomEvent("netspeedmeter:reset"));
  }

  // ---------------- NETWORK INFORMATION DETECTION ----------------
  function detectBrowserName() {
    if (navigator.userAgentData?.brands?.length) {
      const realBrand = navigator.userAgentData.brands.find(
        (b) => !b.brand.toLowerCase().includes("not")
      );
      if (realBrand) {
        const platform = navigator.userAgentData.platform || "";
        return platform ? `${realBrand.brand} (${platform})` : realBrand.brand;
      }
    }
    const ua = navigator.userAgent;
    if (ua.includes("Edg/")) return "Microsoft Edge";
    if (ua.includes("Chrome/") && !ua.includes("Edg/")) return "Google Chrome";
    if (ua.includes("Firefox/")) return "Mozilla Firefox";
    if (ua.includes("Safari/") && !ua.includes("Chrome/")) return "Apple Safari";
    return "Web Browser";
  }

  function detectConnectionType() {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) return "Unavailable (Browser unsupported)";

    const parts = [];
    if (conn.type && conn.type !== "unknown") parts.push(conn.type.toUpperCase());
    if (conn.effectiveType) parts.push(conn.effectiveType.toUpperCase());
    if (typeof conn.downlink === "number" && conn.downlink > 0) {
      parts.push(`~${conn.downlink} Mbps est.`);
    }
    return parts.length ? parts.join(" · ") : "Unavailable";
  }

  async function loadPublicNetworkInfo() {
    if (infoBrowserEl) infoBrowserEl.textContent = detectBrowserName();
    if (infoConnTypeEl) infoConnTypeEl.textContent = detectConnectionType();

    if (!navigator.onLine) {
      if (infoIpEl) infoIpEl.textContent = "Offline";
      if (infoIspEl) infoIspEl.textContent = "Offline";
      if (infoLocationEl) infoLocationEl.textContent = "Offline";
      return;
    }

    // Try ipwho.is first, then ipapi.co as fallback (both support CORS)
    const providers = [
      {
        url: "https://ipwho.is/",
        parse: (d) =>
          d.success === false
            ? null
            : {
                ip: d.ip,
                isp: d.connection?.isp || d.connection?.org || "Unavailable",
                location: [d.city, d.region, d.country].filter(Boolean).join(", ") || "Unavailable",
              },
      },
      {
        url: "https://ipapi.co/json/",
        parse: (d) =>
          d.error
            ? null
            : {
                ip: d.ip,
                isp: d.org || "Unavailable",
                location: [d.city, d.region, d.country_name].filter(Boolean).join(", ") || "Unavailable",
              },
      },
    ];

    for (const provider of providers) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(provider.url, { cache: "no-store", signal: controller.signal });
        clearTimeout(timeoutId);

        if (!res.ok) continue;
        const data = await res.json();
        const parsed = provider.parse(data);
        if (parsed && parsed.ip) {
          if (infoIpEl) infoIpEl.textContent = parsed.ip;
          if (infoIspEl) infoIspEl.textContent = parsed.isp;
          if (infoLocationEl) infoLocationEl.textContent = parsed.location;
          return;
        }
      } catch {
        // Silently try next provider
      }
    }

    if (infoIpEl) infoIpEl.textContent = "Unavailable (Blocked/Timeout)";
    if (infoIspEl) infoIspEl.textContent = "Unavailable";
    if (infoLocationEl) infoLocationEl.textContent = "Unavailable";
  }

  // Refresh connection type if the browser fires a change event
  const netConn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  netConn?.addEventListener("change", () => {
    if (infoConnTypeEl) infoConnTypeEl.textContent = detectConnectionType();
  });

  loadPublicNetworkInfo();

  // ---------------- REAL SPEED TEST ENGINE ----------------
  function uniqueCacheBuster() {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  // Generates genuinely incompressible random bytes (respects 64 KB crypto limit per call)
  function createRandomPayload(byteLength) {
    const buffer = new Uint8Array(byteLength);
    const chunkLimit = 65536;
    for (let offset = 0; offset < byteLength; offset += chunkLimit) {
      const slice = buffer.subarray(offset, Math.min(offset + chunkLimit, byteLength));
      crypto.getRandomValues(slice);
    }
    return new Blob([buffer], { type: "text/plain" });
  }

  // 1. Ping & Jitter: 1 warmup request + 5 timed zero-byte HTTPS requests
  async function runPingAndJitterTest(signal) {
    const samples = [];
    const totalAttempts = 6; // index 0 is warmup (includes DNS/TLS handshake)

    for (let i = 0; i < totalAttempts; i++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");

      const url = `${SPEED_ENDPOINTS.download}?bytes=0&cb=${uniqueCacheBuster()}`;
      const start = performance.now();
      const response = await fetch(url, { method: "GET", cache: "no-store", signal });
      await response.arrayBuffer();
      const rtt = performance.now() - start;

      if (i > 0) {
        samples.push(rtt);
        const currentAvg = samples.reduce((sum, v) => sum + v, 0) / samples.length;
        if (statPingEl) statPingEl.textContent = `${currentAvg.toFixed(1)} ms`;

        window.dispatchEvent(
          new CustomEvent("netspeedmeter:sample", {
            detail: { phase: "ping", pingMs: rtt, downloadMbps: null, uploadMbps: null },
          })
        );
      }

      const pct = 5 + ((i + 1) / totalAttempts) * 15; // 5% -> 20%
      setProgress(pct, `Measuring latency & jitter (${i + 1}/${totalAttempts})...`);
    }

    // Median is more resilient to a single OS scheduling spike than raw mean
    const sorted = [...samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const pingMs = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];

    // RFC-style jitter: average absolute difference between consecutive RTT samples
    let jitterSum = 0;
    for (let i = 1; i < samples.length; i++) {
      jitterSum += Math.abs(samples[i] - samples[i - 1]);
    }
    const jitterMs = samples.length > 1 ? jitterSum / (samples.length - 1) : 0;

    if (statPingEl) statPingEl.textContent = `${pingMs.toFixed(1)} ms`;
    if (statJitterEl) statJitterEl.textContent = `${jitterMs.toFixed(1)} ms`;

    return { pingMs, jitterMs, samples };
  }

  // 2. Download Throughput: adaptive progressive byte streams via Fetch ReadableStream
  async function runDownloadTest(signal) {
    // Sizes scale up only while within the fast 2.5s budget so tests finish quickly
    const stages = [400_000, 2_000_000, 5_000_000, 8_000_000];
    let totalMeasuredBytes = 0;
    let totalMeasuredSeconds = 0;
    const overallBudgetMs = 2500;
    const testStart = performance.now();

    for (let idx = 0; idx < stages.length; idx++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (idx > 1 && performance.now() - testStart > overallBudgetMs) break;

      const targetBytes = stages[idx];
      const url = `${SPEED_ENDPOINTS.download}?bytes=${targetBytes}&cb=${uniqueCacheBuster()}`;
      const stageStart = performance.now();
      const response = await fetch(url, { method: "GET", cache: "no-store", signal });

      if (!response.ok) {
        throw new Error(`Download server returned HTTP ${response.status}`);
      }

      let stageBytes = 0;
      let lastUiUpdate = performance.now();

      if (response.body && response.body.getReader) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          stageBytes += value.byteLength;

          const now = performance.now();
          if (now - lastUiUpdate >= 120) {
            const elapsedSec = Math.max((now - stageStart) / 1000, 0.01);
            const liveMbps = (stageBytes * 8) / (elapsedSec * 1_000_000);
            setGaugeValue(liveMbps);
            if (statDownloadEl) statDownloadEl.textContent = `${liveMbps.toFixed(2)} Mbps`;

            window.dispatchEvent(
              new CustomEvent("netspeedmeter:sample", {
                detail: { phase: "download", downloadMbps: liveMbps, uploadMbps: null, pingMs: null },
              })
            );
            lastUiUpdate = now;
          }
        }
      } else {
        const buf = await response.arrayBuffer();
        stageBytes = buf.byteLength;
      }

      const stageSeconds = Math.max((performance.now() - stageStart) / 1000, 0.001);
      // Skip tiny 500 KB warmup stage in final average if larger stages ran, to avoid TCP slow-start bias
      if (idx > 0 || stages.length === 1) {
        totalMeasuredBytes += stageBytes;
        totalMeasuredSeconds += stageSeconds;
      }

      const stageMbps = (stageBytes * 8) / (stageSeconds * 1_000_000);
      setGaugeValue(stageMbps);
      if (statDownloadEl) statDownloadEl.textContent = `${stageMbps.toFixed(2)} Mbps`;

      window.dispatchEvent(
        new CustomEvent("netspeedmeter:sample", {
          detail: { phase: "download", downloadMbps: stageMbps, uploadMbps: null, pingMs: null },
        })
      );

      const pct = 20 + ((idx + 1) / stages.length) * 40; // 20% -> 60%
      setProgress(pct, `Measuring download speed (stage ${idx + 1}/${stages.length})...`);
    }

    // Fallback if only stage 0 completed before budget cutoff
    if (totalMeasuredBytes === 0 || totalMeasuredSeconds === 0) {
      throw new Error("Could not measure enough download bytes to compute throughput.");
    }

    const finalDownloadMbps = (totalMeasuredBytes * 8) / (totalMeasuredSeconds * 1_000_000);
    if (statDownloadEl) statDownloadEl.textContent = `${finalDownloadMbps.toFixed(2)} Mbps`;
    setGaugeValue(finalDownloadMbps);
    setProgress(60, "Download measurement complete.");
    return finalDownloadMbps;
  }

  // Helper: single XHR POST upload returning confirmed bytes & duration (supports AbortSignal)
  function uploadSingleChunk(blob, signal, onProgressMbps) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }

      const xhr = new XMLHttpRequest();
      const url = `${SPEED_ENDPOINTS.upload}?cb=${uniqueCacheBuster()}`;
      const start = performance.now();
      let lastTick = start;

      const onAbort = () => xhr.abort();
      signal.addEventListener("abort", onAbort, { once: true });

      xhr.open("POST", url, true);

      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const now = performance.now();
        if (now - lastTick >= 150) {
          const elapsedSec = Math.max((now - start) / 1000, 0.01);
          const estMbps = (event.loaded * 8) / (elapsedSec * 1_000_000);
          onProgressMbps(estMbps);
          lastTick = now;
        }
      };

      xhr.onload = () => {
        signal.removeEventListener("abort", onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          const elapsedSec = Math.max((performance.now() - start) / 1000, 0.001);
          resolve({ bytes: blob.size, seconds: elapsedSec });
        } else {
          reject(new Error(`Upload server returned HTTP ${xhr.status}`));
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener("abort", onAbort);
        reject(new Error("Network or CORS error during upload test."));
      };

      xhr.onabort = () => {
        signal.removeEventListener("abort", onAbort);
        reject(new DOMException("Aborted", "AbortError"));
      };

      xhr.send(blob);
    });
  }

  // 3. Upload Throughput: adaptive POSTs of incompressible random payloads
  async function runUploadTest(signal, downloadMbps) {
    const stages = [250_000, 1_000_000, 2_500_000, 4_000_000];
    let totalBytes = 0;
    let totalSeconds = 0;
    const overallBudgetMs = 2200;
    const testStart = performance.now();

    for (let idx = 0; idx < stages.length; idx++) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      if (idx > 1 && performance.now() - testStart > overallBudgetMs) break;

      const payload = createRandomPayload(stages[idx]);
      const result = await uploadSingleChunk(payload, signal, (liveMbps) => {
        setGaugeValue(liveMbps);
        if (statUploadEl) statUploadEl.textContent = `${liveMbps.toFixed(2)} Mbps`;
        window.dispatchEvent(
          new CustomEvent("netspeedmeter:sample", {
            detail: { phase: "upload", downloadMbps: null, uploadMbps: liveMbps, pingMs: null },
          })
        );
      });

      // Skip first small 250 KB warmup chunk if larger stages run
      if (idx > 0 || stages.length === 1) {
        totalBytes += result.bytes;
        totalSeconds += result.seconds;
      }

      const stageMbps = (result.bytes * 8) / (result.seconds * 1_000_000);
      setGaugeValue(stageMbps);
      if (statUploadEl) statUploadEl.textContent = `${stageMbps.toFixed(2)} Mbps`;
      updateComparisonBar(downloadMbps, stageMbps);

      window.dispatchEvent(
        new CustomEvent("netspeedmeter:sample", {
          detail: { phase: "upload", downloadMbps: null, uploadMbps: stageMbps, pingMs: null },
        })
      );

      const pct = 60 + ((idx + 1) / stages.length) * 38; // 60% -> 98%
      setProgress(pct, `Measuring upload speed (stage ${idx + 1}/${stages.length})...`);
    }

    if (totalBytes === 0 || totalSeconds === 0) {
      throw new Error("Could not measure enough upload bytes to compute throughput.");
    }

    const finalUploadMbps = (totalBytes * 8) / (totalSeconds * 1_000_000);
    if (statUploadEl) statUploadEl.textContent = `${finalUploadMbps.toFixed(2)} Mbps`;
    updateComparisonBar(downloadMbps, finalUploadMbps);
    return finalUploadMbps;
  }

  // 4. Connection Quality & Stability Assessment
  function evaluateConnectionQuality({ downloadMbps, uploadMbps, pingMs, jitterMs }) {
    let quality = "Fair";
    if (downloadMbps >= 100 && uploadMbps >= 20 && pingMs <= 35 && jitterMs <= 12) {
      quality = "Excellent";
    } else if (downloadMbps >= 35 && uploadMbps >= 10 && pingMs <= 70 && jitterMs <= 25) {
      quality = "Good";
    } else if (downloadMbps < 10 || pingMs > 150) {
      quality = "Poor";
    }

    let stability = "Stable";
    if (jitterMs <= 5 && pingMs <= 45) {
      stability = "Very Stable";
    } else if (jitterMs <= 15) {
      stability = "Stable";
    } else if (jitterMs <= 35) {
      stability = "Moderate Fluctuation";
    } else {
      stability = "Unstable";
    }

    return { quality, stability };
  }

  // ---------------- ORCHESTRATE FULL SPEED TEST ----------------
  async function startSpeedTest() {
    if (isTestRunning) return;
    if (!navigator.onLine) {
      setTestState("error", "Offline — No internet connection", "ERROR");
      showError("Your device appears to be offline. Reconnect to the internet and try again.");
      showToast("No internet connection detected.", "error");
      return;
    }

    resetDashboardUI();
    isTestRunning = true;
    activeAbortController = new AbortController();
    const { signal } = activeAbortController;

    if (startBtn) startBtn.disabled = true;
    if (stopBtn) stopBtn.disabled = false;
    if (resetBtn) resetBtn.disabled = true;

    window.dispatchEvent(new CustomEvent("netspeedmeter:start"));

    try {
      setTestState("testing", "Testing Ping & Jitter...", "PING");
      setProgress(5, "Sending latency probes...");
      const { pingMs, jitterMs } = await runPingAndJitterTest(signal);

      setTestState("testing", "Testing Download Speed...", "DOWNLOAD");
      setProgress(22, "Streaming download test...");
      const downloadMbps = await runDownloadTest(signal);
      updateComparisonBar(downloadMbps, null);

      setTestState("testing", "Testing Upload Speed...", "UPLOAD");
      setProgress(62, "Uploading test payload...");
      const uploadMbps = await runUploadTest(signal, downloadMbps);

      const { quality, stability } = evaluateConnectionQuality({
        downloadMbps,
        uploadMbps,
        pingMs,
        jitterMs,
      });

      if (statQualityEl) statQualityEl.textContent = quality;
      if (stabilityBadgeEl) stabilityBadgeEl.textContent = `Stability: ${stability}`;

      // Show Download speed as the primary headline dial value upon completion
      setGaugeValue(downloadMbps);
      setTestState("completed", `Completed — ${quality} Connection`, "DONE");
      setProgress(100, "All measurements completed.");
      showToast(`Test complete: ${downloadMbps.toFixed(1)} Mbps down / ${uploadMbps.toFixed(1)} Mbps up`, "success");

      lastCompletedResult = {
        timestamp: new Date().toISOString(),
        downloadMbps: Number(downloadMbps.toFixed(2)),
        uploadMbps: Number(uploadMbps.toFixed(2)),
        pingMs: Number(pingMs.toFixed(1)),
        jitterMs: Number(jitterMs.toFixed(1)),
        quality,
        stability,
      };

      window.dispatchEvent(new CustomEvent("netspeedmeter:complete", { detail: lastCompletedResult }));
    } catch (err) {
      if (err?.name === "AbortError") {
        setTestState("idle", "Stopped — Test cancelled by user", "STOPPED");
        setProgress(0, "Test stopped. Press Start Speed Test to run again.");
        setGaugeValue(0);
        showToast("Speed test stopped.", "info");
      } else {
        console.error("NetSpeedMeter test error:", err);
        setTestState("error", "Error — Measurement failed", "ERROR");
        setProgress(0, "Measurement interrupted by network or server error.");
        showError(
          `Measurement failed: ${err?.message || "Unable to reach speed-test server."} ` +
            "Check your internet connection, VPN/firewall, or try again."
        );
        showToast("Speed test encountered an error.", "error");
      }
    } finally {
      isTestRunning = false;
      activeAbortController = null;
      if (startBtn) startBtn.disabled = false;
      if (stopBtn) stopBtn.disabled = true;
      if (resetBtn) resetBtn.disabled = false;
    }
  }

  function stopSpeedTest() {
    if (activeAbortController) {
      activeAbortController.abort();
    }
  }

  startBtn?.addEventListener("click", startSpeedTest);
  stopBtn?.addEventListener("click", stopSpeedTest);
  resetBtn?.addEventListener("click", () => {
    resetDashboardUI();
    showToast("Dashboard reset.", "info");
  });

  // ---------------- LIVE NETWORK GRAPH (CHART.JS) ----------------
  const chartCanvas = document.getElementById("network-chart");
  const chartEmptyHint = document.getElementById("chart-empty-hint");
  let networkChart = null;
  let chartStartTimestamp = null;

  function getChartThemeColors() {
    const styles = getComputedStyle(rootEl);
    const token = (name) => styles.getPropertyValue(name).trim();
    return {
      text: token("--text-secondary"),
      grid: token("--border-subtle"),
      download: token("--download-color"),
      downloadFill: "rgba(53, 198, 232, 0.12)",
      upload: token("--upload-color"),
      uploadFill: "rgba(184, 230, 90, 0.12)",
      latency: token("--ping-color"),
      tooltipBg: token("--bg-elevated"),
      tooltipTitle: token("--text-primary"),
      tooltipBody: token("--text-secondary"),
      tooltipBorder: token("--border-default"),
    };
  }

  function applyChartResponsiveOptions() {
    if (!networkChart) return;
    const isMobile = window.innerWidth <= 640;

    networkChart.data.datasets[0].label = isMobile ? "DL (Mbps)" : "Download (Mbps)";
    networkChart.data.datasets[1].label = isMobile ? "UL (Mbps)" : "Upload (Mbps)";
    networkChart.data.datasets[2].label = isMobile ? "Ping (ms)" : "Latency (ms)";

    networkChart.data.datasets.forEach((ds, idx) => {
      ds.pointRadius = isMobile ? 0 : idx === 2 ? 2.5 : 2;
      ds.pointHitRadius = 12;
      ds.borderWidth = isMobile ? 2 : 2.5;
    });

    networkChart.options.plugins.legend.labels.font = { size: isMobile ? 10.5 : 12 };
    networkChart.options.plugins.legend.labels.padding = isMobile ? 10 : 14;
    networkChart.options.plugins.legend.labels.boxWidth = isMobile ? 6 : 8;

    networkChart.options.scales.x.ticks.maxTicksLimit = isMobile ? 5 : 8;
    networkChart.options.scales.x.ticks.font = { size: isMobile ? 10 : 11 };

    networkChart.options.scales.ySpeed.title.display = !isMobile;
    networkChart.options.scales.ySpeed.ticks.maxTicksLimit = isMobile ? 5 : 6;
    networkChart.options.scales.ySpeed.ticks.font = { size: isMobile ? 10 : 11 };

    networkChart.options.scales.yLatency.title.display = !isMobile;
    networkChart.options.scales.yLatency.ticks.maxTicksLimit = isMobile ? 5 : 6;
    networkChart.options.scales.yLatency.ticks.font = { size: isMobile ? 10 : 11 };

    networkChart.update("none");
  }

  function initLiveChart() {
    if (!chartCanvas || typeof Chart === "undefined") {
      if (chartEmptyHint) {
        chartEmptyHint.textContent = "Chart.js could not load (check internet/CDN access).";
      }
      return;
    }

    const colors = getChartThemeColors();
    networkChart = new Chart(chartCanvas, {
      type: "line",
      data: {
        labels: [],
        datasets: [
          {
            label: "Download (Mbps)",
            data: [],
            borderColor: colors.download,
            backgroundColor: colors.downloadFill,
            fill: true,
            tension: 0.32,
            pointRadius: 2,
            pointHitRadius: 12,
            borderWidth: 2.5,
            yAxisID: "ySpeed",
            spanGaps: false,
          },
          {
            label: "Upload (Mbps)",
            data: [],
            borderColor: colors.upload,
            backgroundColor: colors.uploadFill,
            fill: true,
            tension: 0.32,
            pointRadius: 2,
            pointHitRadius: 12,
            borderWidth: 2.5,
            yAxisID: "ySpeed",
            spanGaps: false,
          },
          {
            label: "Latency (ms)",
            data: [],
            borderColor: colors.latency,
            backgroundColor: "transparent",
            borderDash: [5, 4],
            fill: false,
            tension: 0.25,
            pointRadius: 2.5,
            pointHitRadius: 12,
            borderWidth: 2,
            yAxisID: "yLatency",
            spanGaps: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: {
          mode: "index",
          intersect: false,
        },
        plugins: {
          legend: {
            labels: {
              color: colors.text,
              usePointStyle: true,
              boxWidth: 8,
            },
          },
          tooltip: {
            backgroundColor: colors.tooltipBg,
            titleColor: colors.tooltipTitle,
            bodyColor: colors.tooltipBody,
            borderColor: colors.tooltipBorder,
            borderWidth: 1,
          },
        },
        scales: {
          x: {
            ticks: { color: colors.text, maxTicksLimit: 8, maxRotation: 0 },
            grid: { color: colors.grid },
          },
          ySpeed: {
            type: "linear",
            position: "left",
            beginAtZero: true,
            title: { display: true, text: "Speed (Mbps)", color: colors.text },
            ticks: { color: colors.text },
            grid: { color: colors.grid },
          },
          yLatency: {
            type: "linear",
            position: "right",
            beginAtZero: true,
            title: { display: true, text: "Ping (ms)", color: colors.latency },
            ticks: { color: colors.latency },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });

    applyChartResponsiveOptions();
    window.addEventListener("resize", applyChartResponsiveOptions);
  }

  function clearLiveChart() {
    if (!networkChart) return;
    networkChart.data.labels = [];
    networkChart.data.datasets.forEach((ds) => {
      ds.data = [];
    });
    networkChart.update("none");
    if (chartEmptyHint) chartEmptyHint.hidden = false;
  }

  window.addEventListener("netspeedmeter:start", () => {
    chartStartTimestamp = performance.now();
    clearLiveChart();
    if (chartEmptyHint) chartEmptyHint.hidden = true;
  });

  window.addEventListener("netspeedmeter:sample", (event) => {
    if (!networkChart) return;
    const { downloadMbps, uploadMbps, pingMs } = event.detail || {};
    const elapsedSec = chartStartTimestamp
      ? ((performance.now() - chartStartTimestamp) / 1000).toFixed(1)
      : "0.0";

    if (chartEmptyHint) chartEmptyHint.hidden = true;
    networkChart.data.labels.push(`${elapsedSec}s`);
    networkChart.data.datasets[0].data.push(
      typeof downloadMbps === "number" ? Number(downloadMbps.toFixed(2)) : null
    );
    networkChart.data.datasets[1].data.push(
      typeof uploadMbps === "number" ? Number(uploadMbps.toFixed(2)) : null
    );
    networkChart.data.datasets[2].data.push(
      typeof pingMs === "number" ? Number(pingMs.toFixed(1)) : null
    );
    networkChart.update("none");
  });

  window.addEventListener("netspeedmeter:reset", () => {
    chartStartTimestamp = null;
    clearLiveChart();
  });

  window.addEventListener("netspeedmeter:themechange", () => {
    if (!networkChart) return;
    const colors = getChartThemeColors();
    networkChart.data.datasets[0].borderColor = colors.download;
    networkChart.data.datasets[0].backgroundColor = colors.downloadFill;
    networkChart.data.datasets[1].borderColor = colors.upload;
    networkChart.data.datasets[1].backgroundColor = colors.uploadFill;
    networkChart.data.datasets[2].borderColor = colors.latency;

    networkChart.options.plugins.legend.labels.color = colors.text;
    networkChart.options.plugins.tooltip.backgroundColor = colors.tooltipBg;
    networkChart.options.plugins.tooltip.titleColor = colors.tooltipTitle;
    networkChart.options.plugins.tooltip.bodyColor = colors.tooltipBody;
    networkChart.options.plugins.tooltip.borderColor = colors.tooltipBorder;
    networkChart.options.scales.x.ticks.color = colors.text;
    networkChart.options.scales.x.grid.color = colors.grid;
    networkChart.options.scales.ySpeed.ticks.color = colors.text;
    networkChart.options.scales.ySpeed.title.color = colors.text;
    networkChart.options.scales.ySpeed.grid.color = colors.grid;
    networkChart.options.scales.yLatency.ticks.color = colors.latency;
    networkChart.options.scales.yLatency.title.color = colors.latency;
    networkChart.update("none");
  });

  initLiveChart();

  // ---------------- TEST HISTORY (LOCALSTORAGE) & EXPORTS ----------------
  const HISTORY_STORAGE_KEY = "netspeedmeter_history";
  const MAX_HISTORY_ITEMS = 50;

  const historyTable = document.getElementById("history-table");
  const historyTbody = document.getElementById("history-tbody");
  const historyEmptyState = document.getElementById("history-empty-state");
  const copyResultsBtn = document.getElementById("copy-results-btn");
  const downloadReportBtn = document.getElementById("download-report-btn");
  const exportCsvBtn = document.getElementById("export-csv-btn");
  const clearHistoryBtn = document.getElementById("clear-history-btn");

  function loadHistory() {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory(items) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_HISTORY_ITEMS)));
    } catch {
      showToast("Could not save history (browser storage may be full or disabled).", "error");
    }
  }

  function formatTimestamp(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function renderHistoryTable() {
    const items = loadHistory();
    const hasItems = items.length > 0;

    if (historyEmptyState) historyEmptyState.hidden = hasItems;
    if (historyTable) historyTable.hidden = !hasItems;
    if (exportCsvBtn) exportCsvBtn.disabled = !hasItems;
    if (clearHistoryBtn) clearHistoryBtn.disabled = !hasItems;

    const latestAvailable = lastCompletedResult || items[0] || null;
    if (copyResultsBtn) copyResultsBtn.disabled = !latestAvailable;
    if (downloadReportBtn) downloadReportBtn.disabled = !latestAvailable;

    if (!historyTbody) return;
    historyTbody.innerHTML = "";

    items.forEach((entry) => {
      const tr = document.createElement("tr");

      const tdDate = document.createElement("td");
      tdDate.textContent = formatTimestamp(entry.timestamp);

      const tdDl = document.createElement("td");
      tdDl.className = "mono";
      tdDl.textContent = Number(entry.downloadMbps).toFixed(2);

      const tdUl = document.createElement("td");
      tdUl.className = "mono";
      tdUl.textContent = Number(entry.uploadMbps).toFixed(2);

      const tdPing = document.createElement("td");
      tdPing.className = "mono";
      tdPing.textContent = Number(entry.pingMs).toFixed(1);

      const tdJitter = document.createElement("td");
      tdJitter.className = "mono";
      tdJitter.textContent = Number(entry.jitterMs).toFixed(1);

      const tdQuality = document.createElement("td");
      const badge = document.createElement("span");
      const qualityLower = String(entry.quality || "fair").toLowerCase();
      badge.className = `quality-pill quality-${qualityLower}`;
      badge.textContent = entry.quality || "N/A";
      tdQuality.appendChild(badge);

      tr.append(tdDate, tdDl, tdUl, tdPing, tdJitter, tdQuality);
      historyTbody.appendChild(tr);
    });
  }

  function getActiveReportSource() {
    if (lastCompletedResult) return lastCompletedResult;
    const history = loadHistory();
    return history.length ? history[0] : null;
  }

  function buildTextReport(result) {
    return [
      "NetSpeedMeter — Network Diagnostic Report",
      "Tagline: Measure. Monitor. Master Your Network.",
      "==========================================",
      `Timestamp        : ${new Date(result.timestamp).toLocaleString()}`,
      `Download Speed   : ${Number(result.downloadMbps).toFixed(2)} Mbps`,
      `Upload Speed     : ${Number(result.uploadMbps).toFixed(2)} Mbps`,
      `Ping (Median)    : ${Number(result.pingMs).toFixed(1)} ms`,
      `Jitter           : ${Number(result.jitterMs).toFixed(1)} ms`,
      "Packet Loss      : Unavailable over browser HTTP/TCP",
      `Connection Grade : ${result.quality} (${result.stability || "N/A"})`,
      "------------------------------------------",
      `Public IP        : ${infoIpEl?.textContent || "Unavailable"}`,
      `ISP              : ${infoIspEl?.textContent || "Unavailable"}`,
      `Location         : ${infoLocationEl?.textContent || "Unavailable"}`,
      `Browser          : ${infoBrowserEl?.textContent || "Unavailable"}`,
      `Connection Type  : ${infoConnTypeEl?.textContent || "Unavailable"}`,
      "------------------------------------------",
      "Disclaimer: Browser-based HTTP tests estimate real-world throughput",
      "and latency from your browser and do not replace hardware equipment.",
    ].join("\n");
  }

  function triggerFileDownload(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function csvEscape(value) {
    const str = String(value ?? "");
    return `"${str.replace(/"/g, '""')}"`;
  }

  window.addEventListener("netspeedmeter:complete", (event) => {
    const result = event.detail;
    if (!result) return;
    const history = loadHistory();
    history.unshift(result);
    saveHistory(history);
    renderHistoryTable();
  });

  copyResultsBtn?.addEventListener("click", async () => {
    const result = getActiveReportSource();
    if (!result) {
      showToast("Run a speed test first to copy results.", "info");
      return;
    }
    const summary =
      `NetSpeedMeter Results (${formatTimestamp(result.timestamp)}): ` +
      `Download ${Number(result.downloadMbps).toFixed(2)} Mbps | ` +
      `Upload ${Number(result.uploadMbps).toFixed(2)} Mbps | ` +
      `Ping ${Number(result.pingMs).toFixed(1)} ms | ` +
      `Jitter ${Number(result.jitterMs).toFixed(1)} ms | ` +
      `Quality: ${result.quality}`;

    try {
      await navigator.clipboard.writeText(summary);
      showToast("Results copied to clipboard.", "success");
    } catch {
      showToast("Clipboard access blocked by browser permissions.", "error");
    }
  });

  downloadReportBtn?.addEventListener("click", () => {
    const result = getActiveReportSource();
    if (!result) {
      showToast("Run a speed test first to download a report.", "info");
      return;
    }
    const dateStamp = new Date(result.timestamp).toISOString().slice(0, 10);
    triggerFileDownload(
      `NetSpeedMeter-Report-${dateStamp}.txt`,
      buildTextReport(result),
      "text/plain;charset=utf-8"
    );
    showToast("Diagnostic report downloaded.", "success");
  });

  exportCsvBtn?.addEventListener("click", () => {
    const history = loadHistory();
    if (!history.length) {
      showToast("No test history available to export.", "info");
      return;
    }

    const headers = [
      "Date & Time",
      "Download (Mbps)",
      "Upload (Mbps)",
      "Ping (ms)",
      "Jitter (ms)",
      "Quality",
      "Stability",
    ];
    const rows = history.map((item) =>
      [
        csvEscape(new Date(item.timestamp).toISOString()),
        csvEscape(Number(item.downloadMbps).toFixed(2)),
        csvEscape(Number(item.uploadMbps).toFixed(2)),
        csvEscape(Number(item.pingMs).toFixed(1)),
        csvEscape(Number(item.jitterMs).toFixed(1)),
        csvEscape(item.quality),
        csvEscape(item.stability || ""),
      ].join(",")
    );

    const csvContent = [headers.map(csvEscape).join(","), ...rows].join("\n");
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`NetSpeedMeter-History-${dateStamp}.csv`, csvContent, "text/csv;charset=utf-8");
    showToast("Test history exported as CSV.", "success");
  });

  clearHistoryBtn?.addEventListener("click", () => {
    const history = loadHistory();
    if (!history.length) return;
    if (!window.confirm("Clear all saved NetSpeedMeter test history?")) return;

    localStorage.removeItem(HISTORY_STORAGE_KEY);
    renderHistoryTable();
    showToast("Test history cleared.", "info");
  });

  renderHistoryTable();

  window.NetSpeedMeter = {
    showToast,
    getLastResult: () => lastCompletedResult,
  };

  console.info("NetSpeedMeter Phase 5 complete — all modules ready.");
});
