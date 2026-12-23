# NetSpeedMeter

**Measure. Monitor. Master Your Network.**

NetSpeedMeter is a modern, browser-based internet speed test and network monitoring dashboard built with clean HTML5, CSS3, Vanilla JavaScript, Chart.js, and LocalStorage.

---

## Project Structure

```text
NetSpeedMeter/
  index.html   # Semantic dashboard layout & circular SVG speedometer
  style.css    # Midnight Signal theme, design tokens, and responsive layout
  script.js    # Real HTTP speed-test engine, Chart.js live graph & LocalStorage history
  README.md    # Documentation, local setup & free deployment guide
```

---

## Features

- **Animated Circular Speedometer:** Real-time needle rotation (`0–200 Mbps`), phase-coded arc progress, live Mbps counter, and clear visual states (`idle`, `testing`, `completed`, `error`).
- **Genuine Speed Test Engine:**
  - **Ping & Jitter:** Repeated uncached HTTPS probes timed with `performance.now()` (with an initial warmup probe).
  - **Download Speed:** Progressive chunk streaming using the Fetch API `ReadableStream`.
  - **Upload Speed:** Progressive `POST` uploads using incompressible random bytes (`crypto.getRandomValues`).
  - **Stop / Cancel:** Immediate cancellation via `AbortController`.
- **Live Network Graph (Chart.js):** Dual-axis live chart tracking Download (Mbps), Upload (Mbps), and Latency (ms) fluctuations over time.
- **Network Information:** Public IP, ISP, approximate location (via public CORS APIs), browser name, connection type (`navigator.connection` where supported), and online/offline status.
- **Analytics & Quality Evaluation:** Automatic Connection Quality grade, Network Stability indicator, and Download vs. Upload comparison bar.
- **History & Exports:** Automatic `LocalStorage` test history, CSV export, clipboard summary copy, downloadable `.txt` diagnostic report, and clear history control.
- **Midnight Signal Visual System & Responsiveness:** Fixed technical Midnight Signal color palette, Lucide SVG iconography, and responsive layouts across phones, tablets, and laptops.

---

## Running Locally

Because browsers enforce security and CORS policies, always serve the project over `http://localhost` instead of double-clicking `index.html` as a `file://` URL.

### Option 1: Using Python (Built-in)
```powershell
python -m http.server 8000
```
Then open `http://localhost:8000` in your browser.

### Option 2: Using VS Code Live Server
1. Open the `NetSpeedMeter` folder in Visual Studio Code.
2. Install the **Live Server** extension.
3. Right-click `index.html` and choose **Open with Live Server**.

---

## Honest Measurement Limitations

- **Browser vs. Hardware Accuracy:** Browser-based HTTP/HTTPS tests reflect real-world web transfer performance through your browser, OS network stack, and TLS encryption, and do not replace dedicated hardware testing equipment or native CLI tools.
- **Packet Loss:** Standard browser `fetch` / `XMLHttpRequest` runs over TCP, which automatically retransmits lost packets below JavaScript's layer. Therefore, NetSpeedMeter marks **Packet Loss** as *Unavailable (HTTP)* rather than displaying fabricated numbers. Measuring true packet loss requires a dedicated UDP/WebRTC echo server.
- **Public IP & ISP Lookup:** Uses public third-party IP geolocation APIs (`ipwho.is` / `ipapi.co`). Strict ad-blockers or VPN/privacy rules may block these requests, in which case the fields display `Unavailable`.

---

## Free Online Deployment Guide

NetSpeedMeter is a 100% static frontend app (HTML/CSS/JS), so you can host it free on any modern static hosting provider:

### GitHub Pages (Free)
1. Create a free account at [github.com](https://github.com) and create a new public repository named `NetSpeedMeter`.
2. Push your files (`index.html`, `style.css`, `script.js`, `README.md`) to the `main` branch.
3. Go to **Settings → Pages → Build and deployment → Source: Deploy from a branch (`main` / `/root`)**.
4. Wait ~1–2 minutes and open the live `https://<your-username>.github.io/NetSpeedMeter/` URL.

### Cloudflare Pages / Netlify / Vercel (Free)
- Connect your GitHub repository (or drag-and-drop the `NetSpeedMeter` folder in Netlify Drop).
- No build command is needed (Output directory: `.` or `/`).
- Your site goes live automatically over HTTPS.
