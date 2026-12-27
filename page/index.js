import {
  createWidget,
  widget,
  align,
  prop,
  event,
  setStatusBarVisible,
} from "@zos/ui";
import {
  setScrollMode,
  SCROLL_MODE_SWIPER_HORIZONTAL,
} from "@zos/page";
import { push } from "@zos/router";
import {
  setPageBrightTime,
  resetPageBrightTime,
  pauseDropWristScreenOff,
  resetDropWristScreenOff,
} from "@zos/display";
import { ObdBleController } from "../utils/obd-ble";

const PAGE_W = 480;
const PAGE_H = 480;
const PAGE_COUNT = 6;

const ARC_START = 135;
const ARC_SWEEP = 270;
const ARC_X_OFFSET = 36;
const ARC_Y = 36;
const ARC_SIZE = 408;
const ARC_WIDTH = 14;

const COLOR_WHITE = 0xffffff;
const COLOR_SILVER = 0xc8ccd6;
const COLOR_MUTED = 0x7c8290;
const COLOR_TRACK = 0x202026;
const COLOR_CRIMSON = 0xdc142a;
const COLOR_CRIMSON_PRESS = 0x9e0e1e;
const COLOR_CRIMSON_BRIGHT = 0xff2838;
const COLOR_BLUE = 0x3b9eff;
const COLOR_GREEN = 0x22c55e;
const COLOR_AMBER = 0xf59e0b;
const COLOR_DARK_BTN = 0x1b1c22;
const COLOR_DARK_BTN_PRESS = 0x2c2e38;
const COLOR_PILL_BG = 0x14151a;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function valueToEndAngle(value, minVal, maxVal) {
  if (value === null || value === undefined || isNaN(value)) {
    return ARC_START + 2;
  }
  const frac = clamp((value - minVal) / (maxVal - minVal), 0, 1);
  return Math.max(ARC_START + 2, Math.round(ARC_START + frac * ARC_SWEEP));
}

Page({
  state: {
    activePage: 0,
    turboUnit: "PSI", // "PSI" | "BAR"
    statusState: "IDLE",
    lastTelemetry: {
      speedKmh: null,
      boostBar: null,
      boostPsi: null,
      peakBoostBar: null,
      peakBoostPsi: null,
      coolantC: null,
      atfC: null,
      oilC: null,
    },
  },

  onInit() {
    try {
      setStatusBarVisible(false);
    } catch (e) {}

    this._keepScreenAwake();

    this.obd = new ObdBleController({
      onStatus: (info) => this._handleStatusChange(info),
      onTelemetry: (data) => this._handleTelemetry(data),
    });
  },

  _keepScreenAwake() {
    try {
      setPageBrightTime({ brightTime: 300000 });
    } catch (e) {}
    try {
      pauseDropWristScreenOff({ duration: 0 });
    } catch (e) {}
  },

  build() {
    setScrollMode({
      mode: SCROLL_MODE_SWIPER_HORIZONTAL,
      options: {
        width: PAGE_W,
        count: PAGE_COUNT,
        modeParams: {
          crown_enable: true,
          on_page: (idx) => {
            this.state.activePage = idx;
            if (this.obd) {
              this.obd.setActivePage(idx);
            }
            this._keepScreenAwake();
          },
        },
      },
    });

    this.ui = {};

    this._buildHomePage(0);
    this._buildSpeedPage(1);
    this._buildTurboPage(2);
    this._buildTempPage(3, {
      key: "coolant",
      bg: "dial_coolant.png",
      coldMax: 65,
      warnMin: 105,
    });
    this._buildTempPage(4, {
      key: "atf",
      bg: "dial_atf.png",
      coldMax: 55,
      warnMin: 115,
    });
    this._buildTempPage(5, {
      key: "oil",
      bg: "dial_oil.png",
      coldMax: 68,
      warnMin: 125,
    });

    // Global bottom page indicator dots
    createWidget(widget.PAGE_INDICATOR, {
      x: 0,
      y: 452,
      w: PAGE_W,
      h: 16,
      align_h: align.CENTER_H,
      h_space: 10,
      select_src: "dot_on.png",
      unselect_src: "dot_off.png",
    });

    // Periodic awake refresh while active
    this.awakeTimer = setInterval(() => {
      if (this.state.statusState === "CONNECTED" || this.state.statusState === "DEMO") {
        this._keepScreenAwake();
      }
    }, 60000);

    // If user just selected a BLE device from page/scan, connect immediately
    const app = getApp();
    const pending =
      app && app._options && app._options.globalData
        ? app._options.globalData.pendingBleDevice
        : null;
    if (pending) {
      app._options.globalData.pendingBleDevice = null;
      this.obd.connectToDevice(pending);
    }
  },

  // ==================== PAGE 0: HOME (GENESIS G70 CAR PHOTO) ====================

  _buildHomePage(pageIdx) {
    const ox = pageIdx * PAGE_W;

    // Edited red G70 on pure-black AMOLED luxury studio background
    createWidget(widget.IMG, {
      x: ox,
      y: 0,
      w: PAGE_W,
      h: PAGE_H,
      src: "car_home.png",
    });

    // Top GENESIS brand wordmark
    createWidget(widget.TEXT, {
      x: ox + 60,
      y: 28,
      w: 360,
      h: 28,
      text: "G E N E S I S",
      text_size: 20,
      color: COLOR_SILVER,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    // G70 3.3T crimson title
    createWidget(widget.TEXT, {
      x: ox + 60,
      y: 54,
      w: 360,
      h: 42,
      text: "G70 3.3T",
      text_size: 34,
      color: COLOR_CRIMSON,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    // Live connection status pill
    createWidget(widget.FILL_RECT, {
      x: ox + 114,
      y: 104,
      w: 252,
      h: 34,
      radius: 17,
      color: COLOR_PILL_BG,
    });

    this.ui.statusDot = createWidget(widget.CIRCLE, {
      center_x: ox + 136,
      center_y: 121,
      radius: 5,
      color: COLOR_MUTED,
    });

    this.ui.statusText = createWidget(widget.TEXT, {
      x: ox + 146,
      y: 104,
      w: 210,
      h: 34,
      text: "READY • KW902",
      text_size: 19,
      color: COLOR_SILVER,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    // Bottom twin buttons: CONNECT (opens BLE Device Picker) & DEMO
    this.ui.connectBtn = createWidget(widget.BUTTON, {
      x: ox + 66,
      y: 348,
      w: 168,
      h: 58,
      radius: 29,
      normal_color: COLOR_CRIMSON,
      press_color: COLOR_CRIMSON_PRESS,
      color: COLOR_WHITE,
      text_size: 22,
      text: "CONNECT",
      click_func: () => {
        const st = this.state.statusState;
        if (st === "CONNECTED" || st === "CONNECTING" || st === "INIT") {
          this.obd.disconnect(false);
        } else {
          this.obd.stopDemo();
          push({ url: "page/scan" });
        }
      },
    });

    this.ui.demoBtn = createWidget(widget.BUTTON, {
      x: ox + 246,
      y: 348,
      w: 168,
      h: 58,
      radius: 29,
      normal_color: COLOR_DARK_BTN,
      press_color: COLOR_DARK_BTN_PRESS,
      color: COLOR_SILVER,
      text_size: 22,
      text: "DEMO",
      click_func: () => {
        if (this.state.statusState === "DEMO") {
          this.obd.stopDemo();
        } else {
          this.obd.startDemo();
        }
      },
    });

    // Swipe hint
    createWidget(widget.TEXT, {
      x: ox + 90,
      y: 414,
      w: 300,
      h: 26,
      text: "SWIPE FOR GAUGES  ›",
      text_size: 17,
      color: COLOR_MUTED,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });
  },

  // ==================== PAGE 1: SPEEDOMETER ====================

  _buildSpeedPage(pageIdx) {
    const ox = pageIdx * PAGE_W;

    createWidget(widget.IMG, {
      x: ox,
      y: 0,
      w: PAGE_W,
      h: PAGE_H,
      src: "dial_speed.png",
    });

    this.ui.speedArc = createWidget(widget.ARC, {
      x: ox + ARC_X_OFFSET,
      y: ARC_Y,
      w: ARC_SIZE,
      h: ARC_SIZE,
      start_angle: ARC_START,
      end_angle: ARC_START + 2,
      line_width: ARC_WIDTH,
      color: COLOR_TRACK,
    });

    this.ui.speedVal = createWidget(widget.TEXT, {
      x: ox + 90,
      y: 170,
      w: 300,
      h: 112,
      text: "--",
      text_size: 102,
      color: COLOR_WHITE,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    createWidget(widget.TEXT, {
      x: ox + 140,
      y: 282,
      w: 200,
      h: 34,
      text: "KM/H",
      text_size: 26,
      color: COLOR_CRIMSON,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    this.ui.speedBadge = createWidget(widget.TEXT, {
      x: ox + 120,
      y: 320,
      w: 240,
      h: 26,
      text: "OFFLINE",
      text_size: 18,
      color: COLOR_MUTED,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });
  },

  // ==================== PAGE 2: TURBO BOOST (PSI / BAR TOGGLE) ====================

  _buildTurboPage(pageIdx) {
    const ox = pageIdx * PAGE_W;

    this.ui.turboBg = createWidget(widget.IMG, {
      x: ox,
      y: 0,
      w: PAGE_W,
      h: PAGE_H,
      src: "dial_turbo_psi.png",
    });

    this.ui.turboArc = createWidget(widget.ARC, {
      x: ox + ARC_X_OFFSET,
      y: ARC_Y,
      w: ARC_SIZE,
      h: ARC_SIZE,
      start_angle: ARC_START,
      end_angle: ARC_START + 2,
      line_width: ARC_WIDTH,
      color: COLOR_TRACK,
    });

    this.ui.turboVal = createWidget(widget.TEXT, {
      x: ox + 80,
      y: 174,
      w: 320,
      h: 104,
      text: "--",
      text_size: 86,
      color: COLOR_WHITE,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    this.ui.turboUnitTxt = createWidget(widget.TEXT, {
      x: ox + 150,
      y: 278,
      w: 180,
      h: 34,
      text: "PSI",
      text_size: 26,
      color: COLOR_CRIMSON,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    this.ui.turboPeakTxt = createWidget(widget.TEXT, {
      x: ox + 110,
      y: 316,
      w: 260,
      h: 28,
      text: "PEAK --",
      text_size: 20,
      color: COLOR_SILVER,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    // Center tap zone to toggle PSI <-> BAR
    this.ui.turboVal.addEventListener(event.CLICK_UP, () => {
      this._toggleTurboUnit();
    });
    this.ui.turboUnitTxt.addEventListener(event.CLICK_UP, () => {
      this._toggleTurboUnit();
    });
  },

  _toggleTurboUnit() {
    this.state.turboUnit = this.state.turboUnit === "PSI" ? "BAR" : "PSI";
    const isPsi = this.state.turboUnit === "PSI";
    this.ui.turboBg.setProperty(prop.SRC, isPsi ? "dial_turbo_psi.png" : "dial_turbo_bar.png");
    this.ui.turboUnitTxt.setProperty(prop.TEXT, this.state.turboUnit);
    this._renderTurbo(this.state.lastTelemetry);
  },

  // ==================== PAGES 3, 4, 5: TEMPERATURE GAUGES ====================

  _buildTempPage(pageIdx, cfg) {
    const ox = pageIdx * PAGE_W;

    createWidget(widget.IMG, {
      x: ox,
      y: 0,
      w: PAGE_W,
      h: PAGE_H,
      src: cfg.bg,
    });

    const arc = createWidget(widget.ARC, {
      x: ox + ARC_X_OFFSET,
      y: ARC_Y,
      w: ARC_SIZE,
      h: ARC_SIZE,
      start_angle: ARC_START,
      end_angle: ARC_START + 2,
      line_width: ARC_WIDTH,
      color: COLOR_TRACK,
    });

    const valTxt = createWidget(widget.TEXT, {
      x: ox + 90,
      y: 172,
      w: 300,
      h: 108,
      text: "--",
      text_size: 98,
      color: COLOR_WHITE,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    createWidget(widget.TEXT, {
      x: ox + 160,
      y: 280,
      w: 160,
      h: 34,
      text: "°C",
      text_size: 28,
      color: COLOR_CRIMSON,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    const statusTxt = createWidget(widget.TEXT, {
      x: ox + 120,
      y: 318,
      w: 240,
      h: 28,
      text: "OFFLINE",
      text_size: 19,
      color: COLOR_MUTED,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    this.ui[cfg.key] = { arc, valTxt, statusTxt, coldMax: cfg.coldMax, warnMin: cfg.warnMin };
  },

  // ==================== STATE & LIVE UI UPDATES ====================

  _handleStatusChange({ state, label }) {
    this.state.statusState = state;

    let dotColor = COLOR_MUTED;
    if (state === "CONNECTED") dotColor = COLOR_GREEN;
    else if (state === "DEMO") dotColor = COLOR_CRIMSON_BRIGHT;
    else if (state === "SCANNING" || state === "CONNECTING" || state === "INIT") {
      dotColor = COLOR_AMBER;
    }

    this.ui.statusDot.setProperty(prop.COLOR, dotColor);
    this.ui.statusText.setProperty(prop.TEXT, label);

    const isConnectingOrLive =
      state === "CONNECTED" || state === "SCANNING" || state === "CONNECTING" || state === "INIT";
    this.ui.connectBtn.setProperty(prop.TEXT, isConnectingOrLive ? "STOP OBD" : "CONNECT");

    const isDemo = state === "DEMO";
    this.ui.demoBtn.setProperty(prop.TEXT, isDemo ? "STOP DEMO" : "DEMO");

    const badgeText =
      state === "CONNECTED" ? "OBD LIVE" : state === "DEMO" ? "DEMO LIVE" : "OFFLINE";
    const badgeColor =
      state === "CONNECTED" ? COLOR_GREEN : state === "DEMO" ? COLOR_CRIMSON : COLOR_MUTED;
    this.ui.speedBadge.setProperty(prop.TEXT, badgeText);
    this.ui.speedBadge.setProperty(prop.COLOR, badgeColor);
  },

  _handleTelemetry(data) {
    this.state.lastTelemetry = data;

    // 1. Speed
    this._renderSpeed(data.speedKmh);

    // 2. Turbo Boost
    this._renderTurbo(data);

    // 3. Coolant Temp (40 - 130 C)
    this._renderTemp("coolant", data.coolantC, 40, 130);

    // 4. Transmission ATF Temp (30 - 150 C)
    this._renderTemp("atf", data.atfC, 30, 150);

    // 5. Engine Oil Temp (40 - 160 C)
    this._renderTemp("oil", data.oilC, 40, 160);
  },

  _renderSpeed(speedKmh) {
    if (speedKmh === null || speedKmh === undefined) {
      this.ui.speedVal.setProperty(prop.TEXT, "--");
      this.ui.speedArc.setProperty(prop.MORE, {
        end_angle: ARC_START + 2,
        color: COLOR_TRACK,
      });
      return;
    }

    const s = Math.round(speedKmh);
    this.ui.speedVal.setProperty(prop.TEXT, String(s));
    const arcColor = s >= 220 ? COLOR_CRIMSON_BRIGHT : COLOR_CRIMSON;
    this.ui.speedArc.setProperty(prop.MORE, {
      end_angle: valueToEndAngle(s, 0, 280),
      color: arcColor,
    });
  },

  _renderTurbo(data) {
    const isPsi = this.state.turboUnit === "PSI";
    const val = isPsi ? data.boostPsi : data.boostBar;
    const peak = isPsi ? data.peakBoostPsi : data.peakBoostBar;

    if (val === null || val === undefined) {
      this.ui.turboVal.setProperty(prop.TEXT, "--");
      this.ui.turboPeakTxt.setProperty(prop.TEXT, "PEAK --");
      this.ui.turboArc.setProperty(prop.MORE, {
        end_angle: ARC_START + 2,
        color: COLOR_TRACK,
      });
      return;
    }

    const formatted = isPsi
      ? (val >= 0 ? "+" : "") + val.toFixed(1)
      : (val >= 0 ? "+" : "") + val.toFixed(2);
    this.ui.turboVal.setProperty(prop.TEXT, formatted);

    const peakStr =
      peak !== null && peak !== undefined
        ? (peak >= 0 ? "+" : "") + (isPsi ? peak.toFixed(1) : peak.toFixed(2))
        : "--";
    this.ui.turboPeakTxt.setProperty(prop.TEXT, "PEAK " + peakStr);

    const minV = isPsi ? -15 : -1.0;
    const maxV = isPsi ? 25 : 1.8;
    const highThreshold = isPsi ? 18 : 1.3;

    let arcColor = COLOR_CRIMSON;
    if (val < 0) arcColor = COLOR_BLUE;
    else if (val >= highThreshold) arcColor = COLOR_CRIMSON_BRIGHT;

    this.ui.turboArc.setProperty(prop.MORE, {
      end_angle: valueToEndAngle(val, minV, maxV),
      color: arcColor,
    });
  },

  _renderTemp(key, tempC, minV, maxV) {
    const g = this.ui[key];
    if (!g) return;

    if (tempC === null || tempC === undefined) {
      g.valTxt.setProperty(prop.TEXT, "--");
      g.statusTxt.setProperty(prop.TEXT, this.state.statusState === "CONNECTED" ? "READING..." : "OFFLINE");
      g.statusTxt.setProperty(prop.COLOR, COLOR_MUTED);
      g.arc.setProperty(prop.MORE, {
        end_angle: ARC_START + 2,
        color: COLOR_TRACK,
      });
      return;
    }

    const t = Math.round(tempC);
    g.valTxt.setProperty(prop.TEXT, String(t));

    let arcColor = COLOR_CRIMSON;
    let label = "OPTIMAL";
    let labelColor = COLOR_SILVER;

    if (t < g.coldMax) {
      arcColor = COLOR_BLUE;
      label = "WARMING UP";
      labelColor = COLOR_BLUE;
    } else if (t >= g.warnMin) {
      arcColor = COLOR_CRIMSON_BRIGHT;
      label = "HIGH TEMP!";
      labelColor = COLOR_CRIMSON_BRIGHT;
    }

    g.statusTxt.setProperty(prop.TEXT, label);
    g.statusTxt.setProperty(prop.COLOR, labelColor);
    g.arc.setProperty(prop.MORE, {
      end_angle: valueToEndAngle(t, minV, maxV),
      color: arcColor,
    });
  },

  onDestroy() {
    if (this.awakeTimer) {
      clearInterval(this.awakeTimer);
      this.awakeTimer = null;
    }
    if (this.obd) {
      this.obd.destroy();
    }
    try {
      resetPageBrightTime();
    } catch (e) {}
    try {
      resetDropWristScreenOff();
    } catch (e) {}
  },
});
