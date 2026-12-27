import {
  createWidget,
  deleteWidget,
  widget,
  align,
  prop,
  setStatusBarVisible,
} from "@zos/ui";
import { back } from "@zos/router";
import {
  setPageBrightTime,
  resetPageBrightTime,
} from "@zos/display";
import * as hmBle from "@zos/ble";
import {
  OBD_NAME_KEYWORDS,
  copyAddrBuffer,
  formatMacAddress,
} from "../utils/obd-ble";

const PAGE_W = 480;
const MAX_DEVICES = 14;

const COLOR_WHITE = 0xffffff;
const COLOR_SILVER = 0xc8ccd6;
const COLOR_MUTED = 0x828896;
const COLOR_CRIMSON = 0xdc142a;
const COLOR_CRIMSON_PRESS = 0x9e0e1e;
const COLOR_CARD = 0x16171e;
const COLOR_CARD_PRESS = 0x262834;
const COLOR_CARD_OBD = 0x2a1017;
const COLOR_CARD_OBD_PRESS = 0x421622;
const COLOR_DARK_BTN = 0x1e2028;
const COLOR_DARK_BTN_PRESS = 0x2f3240;

function isLikelyObd(name, uuids) {
  const upper = (name || "").toUpperCase();
  if (OBD_NAME_KEYWORDS.some((kw) => upper.indexOf(kw) >= 0)) return true;
  if (
    Array.isArray(uuids) &&
    uuids.some((u) => {
      const s = String(u).toUpperCase();
      return (
        s.indexOf("FFF0") >= 0 ||
        s.indexOf("FFE0") >= 0 ||
        s.indexOf("AE00") >= 0 ||
        s.indexOf("18F0") >= 0
      );
    })
  ) {
    return true;
  }
  return false;
}

Page({
  state: {
    scanning: false,
    devicesMap: {},
    sortedDevices: [],
    dirty: false,
  },

  onInit() {
    try {
      setStatusBarVisible(false);
    } catch (e) {}
    try {
      setPageBrightTime({ brightTime: 120000 });
    } catch (e) {}

    this.rowWidgets = [];
    this.scanTimer = null;
    this.refreshTimer = null;
  },

  build() {
    // Pure black background header
    createWidget(widget.TEXT, {
      x: 60,
      y: 28,
      w: 360,
      h: 36,
      text: "BLE SCANNER",
      text_size: 28,
      color: COLOR_CRIMSON,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    this.statusTxt = createWidget(widget.TEXT, {
      x: 40,
      y: 66,
      w: 400,
      h: 28,
      text: "SCANNING NEARBY...",
      text_size: 19,
      color: COLOR_SILVER,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    // Top control buttons: RESCAN & BACK
    this.rescanBtn = createWidget(widget.BUTTON, {
      x: 78,
      y: 102,
      w: 154,
      h: 46,
      radius: 23,
      normal_color: COLOR_CRIMSON,
      press_color: COLOR_CRIMSON_PRESS,
      color: COLOR_WHITE,
      text_size: 20,
      text: "RESCAN",
      click_func: () => {
        this._startScan();
      },
    });

    createWidget(widget.BUTTON, {
      x: 248,
      y: 102,
      w: 154,
      h: 46,
      radius: 23,
      normal_color: COLOR_DARK_BTN,
      press_color: COLOR_DARK_BTN_PRESS,
      color: COLOR_SILVER,
      text_size: 20,
      text: "BACK",
      click_func: () => {
        this._stopScan();
        back();
      },
    });

    this.emptyTxt = createWidget(widget.TEXT, {
      x: 40,
      y: 220,
      w: 400,
      h: 80,
      text: "Looking for BLE devices...\nMake sure KW902 is powered ON",
      text_size: 20,
      color: COLOR_MUTED,
      align_h: align.CENTER_H,
      align_v: align.CENTER_V,
    });

    this._startScan();
  },

  _startScan() {
    this._stopScan();
    this.state.devicesMap = {};
    this.state.sortedDevices = [];
    this.state.dirty = false;
    this.state.scanning = true;

    this._clearRows();
    this.emptyTxt.setProperty(prop.VISIBLE, true);
    this.emptyTxt.setProperty(
      prop.TEXT,
      "Looking for BLE devices...\nMake sure KW902 is powered ON"
    );
    this.statusTxt.setProperty(prop.TEXT, "SCANNING... (0)");

    try {
      hmBle.mstStartScan((result) => {
        if (!result || !result.dev_addr) return;
        const macBuf = copyAddrBuffer(result.dev_addr);
        const macStr = formatMacAddress(macBuf);
        const rawName = (result.dev_name || "").trim();
        const rssi = typeof result.rssi === "number" ? result.rssi : -99;
        const uuids = Array.isArray(result.service_uuid_array)
          ? result.service_uuid_array.map((u) => String(u).toUpperCase())
          : [];

        const existing = this.state.devicesMap[macStr];
        if (existing) {
          if (rawName && !existing.name) existing.name = rawName;
          existing.rssi = rssi;
          if (uuids.length > 0 && existing.uuids.length === 0) {
            existing.uuids = uuids;
          }
          existing.likelyObd = isLikelyObd(existing.name, existing.uuids);
        } else {
          this.state.devicesMap[macStr] = {
            name: rawName,
            macStr,
            macBuf,
            rssi,
            uuids,
            likelyObd: isLikelyObd(rawName, uuids),
          };
          this.state.dirty = true;
        }
      });
    } catch (err) {
      this.state.scanning = false;
      this.statusTxt.setProperty(prop.TEXT, "BLE SCAN ERROR");
      return;
    }

    // Throttled UI render every 900ms so scrolling stays smooth
    this.refreshTimer = setInterval(() => {
      if (this.state.dirty) {
        this.state.dirty = false;
        this._renderList();
      }
    }, 900);

    // Auto-stop scan after 10 seconds to save battery & lock list order
    this.scanTimer = setTimeout(() => {
      this._stopScan();
      this._renderList();
      const count = this.state.sortedDevices.length;
      if (count === 0) {
        this.statusTxt.setProperty(prop.TEXT, "NO BLE DEVICES FOUND");
        this.emptyTxt.setProperty(prop.VISIBLE, true);
        this.emptyTxt.setProperty(
          prop.TEXT,
          "No BLE devices detected.\nCheck KW902 power & tap RESCAN"
        );
      } else {
        this.statusTxt.setProperty(prop.TEXT, "TAP DEVICE (" + count + ")");
      }
    }, 10000);
  },

  _stopScan() {
    this.state.scanning = false;
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
    try {
      hmBle.mstStopScan();
    } catch (e) {}
  },

  _clearRows() {
    for (let i = 0; i < this.rowWidgets.length; i++) {
      try {
        deleteWidget(this.rowWidgets[i]);
      } catch (e) {}
    }
    this.rowWidgets = [];
  },

  _renderList() {
    const keys = Object.keys(this.state.devicesMap);
    const list = keys.map((k) => this.state.devicesMap[k]);

    // Sort: likely OBD first, then named devices, then strongest RSSI
    list.sort((a, b) => {
      if (a.likelyObd !== b.likelyObd) return a.likelyObd ? -1 : 1;
      const aNamed = a.name ? 1 : 0;
      const bNamed = b.name ? 1 : 0;
      if (aNamed !== bNamed) return bNamed - aNamed;
      return b.rssi - a.rssi;
    });

    this.state.sortedDevices = list.slice(0, MAX_DEVICES);
    const count = this.state.sortedDevices.length;

    if (this.state.scanning) {
      this.statusTxt.setProperty(prop.TEXT, "SCANNING... (" + count + ")");
    } else if (count > 0) {
      this.statusTxt.setProperty(prop.TEXT, "TAP DEVICE (" + count + ")");
    }

    if (count === 0) return;

    this.emptyTxt.setProperty(prop.VISIBLE, false);
    this._clearRows();

    const startY = 164;
    const cardH = 88;
    const gap = 12;

    for (let i = 0; i < count; i++) {
      const dev = this.state.sortedDevices[i];
      const y = startY + i * (cardH + gap);
      const displayName = dev.name ? dev.name.slice(0, 18) : "UNNAMED BLE";
      const uuidTag =
        dev.uuids && dev.uuids.length > 0
          ? "UUID:" + dev.uuids[0].slice(0, 8)
          : dev.likelyObd
          ? "OBD MATCH"
          : "BLE";

      // Clickable card background button
      const cardBtn = createWidget(widget.BUTTON, {
        x: 44,
        y: y,
        w: 392,
        h: cardH,
        radius: 18,
        normal_color: dev.likelyObd ? COLOR_CARD_OBD : COLOR_CARD,
        press_color: dev.likelyObd ? COLOR_CARD_OBD_PRESS : COLOR_CARD_PRESS,
        text: "",
        click_func: () => {
          this._selectDevice(dev);
        },
      });
      this.rowWidgets.push(cardBtn);

      const nameTxt = createWidget(widget.TEXT, {
        x: 62,
        y: y + 10,
        w: 270,
        h: 32,
        text: displayName,
        text_size: 23,
        color: dev.likelyObd ? COLOR_WHITE : COLOR_SILVER,
        align_h: align.LEFT,
        align_v: align.CENTER_V,
      });
      try { nameTxt.setEnable && nameTxt.setEnable(false); } catch (e) {}
      this.rowWidgets.push(nameTxt);

      // RSSI pill text on right
      const rssiTxt = createWidget(widget.TEXT, {
        x: 334,
        y: y + 12,
        w: 84,
        h: 28,
        text: dev.rssi + "dB",
        text_size: 17,
        color: dev.likelyObd ? COLOR_CRIMSON : COLOR_MUTED,
        align_h: align.RIGHT,
        align_v: align.CENTER_V,
      });
      try { rssiTxt.setEnable && rssiTxt.setEnable(false); } catch (e) {}
      this.rowWidgets.push(rssiTxt);

      // MAC address + UUID tag
      const subTxt = createWidget(widget.TEXT, {
        x: 62,
        y: y + 48,
        w: 356,
        h: 28,
        text: dev.macStr + "  •  " + uuidTag,
        text_size: 16,
        color: COLOR_MUTED,
        align_h: align.LEFT,
        align_v: align.CENTER_V,
      });
      try { subTxt.setEnable && subTxt.setEnable(false); } catch (e) {}
      this.rowWidgets.push(subTxt);
    }

    // Bottom spacer so last card scrolls comfortably past the circular bottom edge
    const spacer = createWidget(widget.TEXT, {
      x: 0,
      y: startY + count * (cardH + gap),
      w: PAGE_W,
      h: 90,
      text: "",
      text_size: 14,
      color: 0x000000,
    });
    this.rowWidgets.push(spacer);
  },

  _selectDevice(dev) {
    this._stopScan();
    const app = getApp();
    if (app && app._options && app._options.globalData) {
      app._options.globalData.pendingBleDevice = {
        name: dev.name || dev.macStr,
        macStr: dev.macStr,
        macBuf: copyAddrBuffer(dev.macBuf),
        uuids: dev.uuids || [],
      };
    }
    back();
  },

  onDestroy() {
    this._stopScan();
    this._clearRows();
    try {
      resetPageBrightTime();
    } catch (e) {}
  },
});
