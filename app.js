"use strict";

import { WEATHER, AIR, METRICS, MAX_POINTS } from "./config.js";
import { LineChart } from "./charts.js";

// Decode a characteristic value: float32 little-endian (4 bytes), else text.
function decode(dataview) {
  if (dataview.byteLength === 4) return dataview.getFloat32(0, true);
  const n = parseFloat(new TextDecoder().decode(dataview));
  return isNaN(n) ? null : n;
}

// "14:05:09" from a timestamp in ms.
function formatTime(ms) {
  return new Date(ms).toLocaleTimeString();
}

// ---------------------------------------------------------------------------
// <metric-card>: one dashboard tile — current value, sparkline, full history.
// Attributes: metric, unit, decimals, label.
// Emits a bubbling "card-open" event (detail.card === this) when clicked.
// ---------------------------------------------------------------------------
class MetricCard extends HTMLElement {
  connectedCallback() {
    if (this._built) return;   // connectedCallback can fire more than once
    this._built = true;

    this.metric = this.getAttribute("metric");
    this.decimals = parseInt(this.getAttribute("decimals") ?? "0", 10);
    this.unit = this.getAttribute("unit") || "";
    this.name = this.getAttribute("label") || this.metric;
    this.transform = METRICS[this.metric]?.transform;

    this.data = [];       // sliding window for the sparkline
    this.history = [];     // full series, never trimmed
    this.times = [];       // timestamps (ms) aligned with history

    const nameEl = document.createElement("div");
    nameEl.className = "name";
    nameEl.textContent = this.name;
    this.appendChild(nameEl);

    // Value element: text node followed by an optional unit span.
    this.val = document.createElement("div");
    this.val.className = "val";
    this.val.textContent = "––";
    if (this.unit) {
      const u = document.createElement("span");
      u.className = "unit";
      u.textContent = this.unit;
      this.val.appendChild(u);
    }
    this.appendChild(this.val);

    this.chart = new LineChart({ width: 240, height: 40, fixedSpan: MAX_POINTS - 1 });
    this.appendChild(this.chart.element);

    this.addEventListener("click",
      () => this.dispatchEvent(new CustomEvent("card-open", { bubbles: true, detail: { card: this } })));
  }

  // Stores a raw reading and refreshes the display. Ignores null.
  push(raw) {
    if (raw === null) return;
    const transformed = this.transform ? this.transform(raw) : raw;

    // Round to the displayed precision so the curve and the number stay
    // consistent: the line only moves when the shown figure moves.
    const f = 10 ** this.decimals;
    const v = Math.round(transformed * f) / f;

    this.val.firstChild.nodeValue = v.toFixed(this.decimals);
    if (this.unit) this.val.appendChild(this.val.querySelector(".unit"));
    this.val.classList.add("live");

    this.data.push(v);
    if (this.data.length > MAX_POINTS) this.data.shift();
    this.history.push(v);
    this.times.push(Date.now());
    this.chart.render(this.data);
  }

  format(v) { return v.toFixed(this.decimals) + (this.unit ? " " + this.unit : ""); }

  setStale() { this.val.classList.remove("live"); }
}

// ---------------------------------------------------------------------------
// DetailModal: popup showing a metric's full history with summary stats.
// ---------------------------------------------------------------------------
class DetailModal {
  constructor() {
    this.card = null;

    this.overlay = document.createElement("div");
    this.overlay.className = "modal-overlay";
    this.overlay.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h2 class="modal-title"></h2>
          <button class="modal-close" aria-label="Fermer">×</button>
        </div>
        <div class="modal-stats"></div>
        <div class="modal-chart-wrap">
          <div class="cursor-line"></div>
          <div class="cursor-dot"></div>
          <div class="cursor-tip"></div>
        </div>
      </div>`;
    document.body.appendChild(this.overlay);

    this.title = this.overlay.querySelector(".modal-title");
    this.stats = this.overlay.querySelector(".modal-stats");
    this.wrap = this.overlay.querySelector(".modal-chart-wrap");
    this.cursorLine = this.overlay.querySelector(".cursor-line");
    this.cursorDot = this.overlay.querySelector(".cursor-dot");
    this.cursorTip = this.overlay.querySelector(".cursor-tip");

    this.chart = new LineChart({ width: 600, height: 260, padX: 8, padY: 12, className: "modal-chart" });
    this.wrap.insertBefore(this.chart.element, this.wrap.firstChild);

    this.overlay.querySelector(".modal-close").addEventListener("click", () => this.close());
    this.overlay.addEventListener("click", e => { if (e.target === this.overlay) this.close(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") this.close(); });

    // Cursor: follow pointer over the chart (and tap on touch).
    const svg = this.chart.element;
    svg.addEventListener("pointermove", e => this.moveCursor(e));
    svg.addEventListener("pointerdown", e => this.moveCursor(e));
    svg.addEventListener("pointerleave", () => this.hideCursor());
  }

  // Show the time + value of the point nearest the pointer.
  moveCursor(e) {
    const card = this.card;
    if (!card || card.history.length === 0) return;

    const svg = this.chart.element;
    const rect = svg.getBoundingClientRect();
    const { width: W, height: H } = this.chart.opts;
    const xVB = ((e.clientX - rect.left) / rect.width) * W;

    const i = this.chart.indexAtX(xVB);
    const v = card.history[i], t = card.times[i];

    // viewBox coords -> pixels within the wrapper
    const px = (this.chart.xOf(i) / W) * rect.width;
    const py = (this.chart.yOf(v) / H) * rect.height;

    this.cursorLine.style.left = `${px}px`;
    this.cursorLine.style.height = `${rect.height}px`;
    this.cursorDot.style.left = `${px}px`;
    this.cursorDot.style.top = `${py}px`;
    this.cursorTip.textContent = `${formatTime(t)} · ${card.format(v)}`;
    this.cursorTip.style.left = `${px}px`;
    this.cursorTip.style.top = `${py}px`;
    this.wrap.classList.add("active");
  }

  hideCursor() { this.wrap.classList.remove("active"); }

  open(card) {
    this.card = card;
    this.overlay.dataset.group = METRICS[card.metric].svc === AIR ? "air" : "weather";
    this.overlay.classList.add("open");
    this.render();
  }

  close() {
    this.card = null;
    this.hideCursor();
    this.overlay.classList.remove("open");
  }

  // Re-render if the popup is currently showing this card (live updates).
  refresh(card) { if (this.card === card) this.render(); }

  render() {
    const card = this.card;
    if (!card) return;
    const d = card.history;
    this.title.textContent = card.name;

    if (d.length === 0) {
      this.stats.textContent = "Aucune donnée pour l'instant.";
      this.chart.render([]);
      return;
    }

    const min = Math.min(...d), max = Math.max(...d);
    const avg = d.reduce((a, b) => a + b, 0) / d.length;
    this.stats.innerHTML =
      `<span><b>${d.length}</b> points</span>` +
      `<span>min <b>${card.format(min)}</b></span>` +
      `<span>max <b>${card.format(max)}</b></span>` +
      `<span>moy <b>${card.format(avg)}</b></span>` +
      `<span>actuel <b>${card.format(d[d.length - 1])}</b></span>`;

    this.chart.render(d);
  }
}

// ---------------------------------------------------------------------------
// BleClient: Web Bluetooth connection, dispatches readings per metric.
// ---------------------------------------------------------------------------
class BleClient {
  constructor({ onValue, onState }) {
    this.onValue = onValue;
    this.onState = onState;
    this.device = null;
  }

  get connected() { return this.device?.gatt.connected ?? false; }

  toggle() {
    if (this.connected) this.device.gatt.disconnect();
    else this.connect();
  }

  async connect() {
    if (!navigator.bluetooth) { this.onState(false, "Bluetooth web indisponible"); return; }
    try {
      this.onState(false, "Sélection…");
      this.device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [WEATHER] }],   // filter by service (reliable)
        optionalServices: [WEATHER, AIR],
      });
      this.device.addEventListener("gattserverdisconnected", () => this.onState(false, "Déconnecté"));

      this.onState(false, "Connexion…");
      const server = await this.device.gatt.connect();

      // Group characteristics by service to limit GATT calls.
      const byService = {};
      for (const [metric, m] of Object.entries(METRICS)) {
        (byService[m.svc] ||= []).push({ metric, chr: m.chr });
      }

      for (const [svcUuid, list] of Object.entries(byService)) {
        let service;
        try { service = await server.getPrimaryService(svcUuid); }
        catch { continue; }
        for (const { metric, chr } of list) {
          try {
            const ch = await service.getCharacteristic(chr);
            ch.addEventListener("characteristicvaluechanged",
              e => this.onValue(metric, decode(e.target.value)));
            await ch.startNotifications();
            this.onValue(metric, decode(await ch.readValue()));
          } catch { /* missing characteristic: ignore */ }
        }
      }
      this.onState(true, "Connecté");
    } catch (err) {
      this.onState(false, "Échec : " + (err.message || err));
    }
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
const btn = document.getElementById("btn");
const dot = document.getElementById("dot");
const stateEl = document.getElementById("state");

customElements.define("metric-card", MetricCard);

const modal = new DetailModal();

// Cards upgrade synchronously once defined, so they are ready to index here.
const cards = {};
for (const card of document.querySelectorAll("metric-card")) {
  cards[card.metric] = card;
}
document.addEventListener("card-open", e => modal.open(e.detail.card));

const ble = new BleClient({
  onValue: (metric, raw) => {
    const card = cards[metric];
    if (!card) return;
    card.push(raw);
    modal.refresh(card);
  },
  onState: (connected, label) => {
    stateEl.textContent = label;
    dot.classList.toggle("live", connected);
    btn.textContent = connected ? "Déconnecter" : "Connecter";
    if (!connected) for (const c of Object.values(cards)) c.setStale();
  },
});

btn.addEventListener("click", () => ble.toggle());
