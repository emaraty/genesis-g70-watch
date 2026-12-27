import * as hmBle from "@zos/ble";

/**
 * Known BLE GATT profiles used by KONNWEI KW902 (BT 5.0) and standard ELM327 BLE adapters.
 * Ordered by likelihood for KONNWEI KW902 BT 5.0.
 */
const OBD_PROFILES = [
  {
    name: "FFF0",
    serviceUuid: "FFF0",
    notifyUuid: "0000fff1-0000-1000-8000-00805f9b34fb",
    writeUuid: "0000fff2-0000-1000-8000-00805f9b34fb",
    sameChar: false,
  },
  {
    name: "FFE0",
    serviceUuid: "FFE0",
    notifyUuid: "0000ffe1-0000-1000-8000-00805f9b34fb",
    writeUuid: "0000ffe1-0000-1000-8000-00805f9b34fb",
    sameChar: true,
  },
  {
    name: "18F0",
    serviceUuid: "18F0",
    notifyUuid: "00002af0-0000-1000-8000-00805f9b34fb",
    writeUuid: "00002af1-0000-1000-8000-00805f9b34fb",
    sameChar: false,
  },
];

const OBD_NAME_KEYWORDS = [
  "KONNWEI",
  "KW902",
  "OBD",
  "V-LINK",
  "VLINK",
  "ELM",
  "VEEPEAK",
  "VGATE",
  "CARISTA",
];

const INIT_SEQUENCE = [
  "ATZ",
  "ATE0",
  "ATL0",
  "ATS0",
  "ATH0",
  "ATAT1",
  "ATAL",
  "ATCAF1",
  "ATST32",
  "ATSP6",
  "0133", // Barometric pressure (kPa)
];

function strToArrayBuffer(str) {
  const buf = new ArrayBuffer(str.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < str.length; i++) {
    view[i] = str.charCodeAt(i) & 0xff;
  }
  return buf;
}

function arrayBufferToStr(buf) {
  if (!buf) return "";
  const view = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < view.length; i++) {
    out += String.fromCharCode(view[i]);
  }
  return out;
}

function toByteBuffer(arr) {
  const u8 = new Uint8Array(arr);
  return u8.buffer;
}

function parseSingleByte(hexResp, prefix) {
  const idx = hexResp.indexOf(prefix);
  if (idx < 0 || idx + prefix.length + 2 > hexResp.length) return null;
  const v = parseInt(hexResp.substring(idx + prefix.length, idx + prefix.length + 2), 16);
  return isNaN(v) ? null : v;
}

/**
 * Parses Hyundai/Genesis 8AT TCM (7E1 -> 7E9) Mode 2101 response for real ATF temperature.
 * Matches verified Genesis G70 3.3T logic from ObdBluetoothManager.kt.
 */
function extractHyundaiAtfTemp(hexResp) {
  // Strip multi-frame markers like "0:", "1:", "2:" if present
  const cleaned = hexResp.replace(/[0-9A-F]:/g, "");
  const idx = cleaned.indexOf("6101");
  if (idx < 0 || cleaned.length < idx + 18) return null;
  const rawByte = parseInt(cleaned.substring(idx + 14, idx + 16), 16);
  if (isNaN(rawByte)) return null;
  const celsius = rawByte - 40;
  return celsius >= -20 && celsius <= 165 ? celsius : null;
}

export class ObdBleController {
  constructor({ onStatus, onTelemetry }) {
    this.onStatus = onStatus || (() => {});
    this.onTelemetry = onTelemetry || (() => {});

    this.state = "IDLE"; // IDLE | SCANNING | CONNECTING | INIT | CONNECTED | DEMO
    this.activePage = 0; // 0=Home, 1=Speed, 2=Turbo, 3=Coolant, 4=ATF, 5=Oil

    this.connectId = -1;
    this.mac = null;
    this.deviceName = "";
    this.profileHandle = null;
    this.profileOrder = [0, 1, 2];
    this.profileAttempt = 0;
    this.currentProfile = OBD_PROFILES[0];

    this.rxBuffer = "";
    this.pendingCmd = null;
    this.cmdTimer = null;
    this.scanTimer = null;
    this.pollTimer = null;
    this.demoTimer = null;
    this.descFallbackTimer = null;

    this.initStep = 0;
    this.headerIsTcm = false;
    this.baroKpa = 101;
    this.demoPhase = 0;

    this.telemetry = {
      speedKmh: null,
      boostBar: null,
      boostPsi: null,
      peakBoostBar: null,
      peakBoostPsi: null,
      coolantC: null,
      atfC: null,
      oilC: null,
    };
  }

  setActivePage(pageIndex) {
    this.activePage = pageIndex;
  }

  resetPeakBoost() {
    this.telemetry.peakBoostBar = this.telemetry.boostBar;
    this.telemetry.peakBoostPsi = this.telemetry.boostPsi;
    this._emitTelemetry();
  }

  _setStatus(state, label) {
    this.state = state;
    this.onStatus({
      state,
      label,
      deviceName: this.deviceName,
    });
  }

  _emitTelemetry() {
    this.onTelemetry({ ...this.telemetry });
  }

  // ==================== DEMO MODE ====================

  startDemo() {
    this.disconnect(true);
    this.demoPhase = 0;
    this.deviceName = "G70 SIMULATOR";
    this._setStatus("DEMO", "DEMO MODE");

    const tickDemo = () => {
      this.demoPhase += 0.14;
      const p = this.demoPhase;

      // Realistic twin-turbo G70 3.3T pull & cruise wave
      const wave = (Math.sin(p * 0.55) + 1) * 0.5; // 0..1
      const surge = Math.sin(p * 1.15); // -1..1

      const speed = Math.round(18 + wave * 202 + Math.sin(p * 0.3) * 14);
      const clampedSpeed = Math.max(0, Math.min(265, speed));

      // Boost in Bar (-0.55 vacuum to +1.35 bar ~ +19.5 PSI)
      const boostBar = Number((-0.45 + Math.pow(wave, 1.35) * 1.72 + surge * 0.08).toFixed(2));
      const boostPsi = Number((boostBar * 14.5038).toFixed(1));

      if (this.telemetry.peakBoostBar === null || boostBar > this.telemetry.peakBoostBar) {
        this.telemetry.peakBoostBar = boostBar;
        this.telemetry.peakBoostPsi = boostPsi;
      }

      const coolantC = Math.round(88 + Math.sin(p * 0.22) * 5 + wave * 4);
      const atfC = Math.round(78 + Math.sin(p * 0.18 + 1.2) * 6 + wave * 8);
      const oilC = Math.round(97 + Math.sin(p * 0.2 + 0.5) * 7 + wave * 11);

      this.telemetry.speedKmh = clampedSpeed;
      this.telemetry.boostBar = boostBar;
      this.telemetry.boostPsi = boostPsi;
      this.telemetry.coolantC = coolantC;
      this.telemetry.atfC = atfC;
      this.telemetry.oilC = oilC;

      this._emitTelemetry();
    };

    tickDemo();
    this.demoTimer = setInterval(tickDemo, 180);
  }

  stopDemo() {
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    if (this.state === "DEMO") {
      this._clearValues();
      this._setStatus("IDLE", "READY • KW902");
    }
  }

  _clearValues() {
    this.telemetry = {
      speedKmh: null,
      boostBar: null,
      boostPsi: null,
      peakBoostBar: null,
      peakBoostPsi: null,
      coolantC: null,
      atfC: null,
      oilC: null,
    };
    this._emitTelemetry();
  }

  // ==================== REAL BLE 5.0 OBD-II ====================

  startConnect() {
    this.stopDemo();
    this.disconnect(true);

    this._setStatus("SCANNING", "SCANNING KW902...");
    let found = false;

    try {
      hmBle.mstStartScan((result) => {
        if (found || !result) return;
        const name = (result.dev_name || "").trim();
        const upper = name.toUpperCase();
        const uuids = Array.isArray(result.service_uuid_array)
          ? result.service_uuid_array.map((u) => String(u).toUpperCase())
          : [];

        const matchesName = OBD_NAME_KEYWORDS.some((kw) => upper.indexOf(kw) >= 0);
        const matchesUuid = uuids.some(
          (u) => u.indexOf("FFF0") >= 0 || u.indexOf("FFE0") >= 0 || u.indexOf("18F0") >= 0
        );

        if (!matchesName && !matchesUuid) return;

        found = true;
        this._clearScanTimer();
        try {
          hmBle.mstStopScan();
        } catch (e) {}

        this.mac = result.dev_addr;
        this.deviceName = name || "KONNWEI OBD";

        // Prioritize advertised service UUID if present
        this.profileOrder = [0, 1, 2];
        if (uuids.some((u) => u.indexOf("FFE0") >= 0)) {
          this.profileOrder = [1, 0, 2];
        } else if (uuids.some((u) => u.indexOf("18F0") >= 0)) {
          this.profileOrder = [2, 0, 1];
        }
        this.profileAttempt = 0;

        this._connectToMac(this.mac);
      });
    } catch (err) {
      this._setStatus("IDLE", "BLE ERR");
      return;
    }

    this.scanTimer = setTimeout(() => {
      if (!found && this.state === "SCANNING") {
        try {
          hmBle.mstStopScan();
        } catch (e) {}
        this._setStatus("IDLE", "NO OBD FOUND");
      }
    }, 12000);
  }

  _connectToMac(mac) {
    this._setStatus("CONNECTING", "LINKING " + this.deviceName.slice(0, 10));

    try {
      hmBle.mstConnect(mac, (conParam) => {
        if (!conParam || conParam.connected !== 0) {
          this._handleBleError("LINK FAILED");
          return;
        }

        this.connectId = conParam.connect_id;
        this._registerBleCallbacks();
        this._buildNextProfile();
      });
    } catch (err) {
      this._handleBleError("CONNECT ERR");
    }
  }

  _registerBleCallbacks() {
    hmBle.mstOnPrepare((preParam) => {
      if (!preParam || preParam.status !== 0) {
        // Try next GATT profile layout (FFF0 -> FFE0 -> 18F0)
        this.profileAttempt += 1;
        if (this.profileAttempt < this.profileOrder.length) {
          this._buildNextProfile();
        } else {
          this._handleBleError("GATT UNSUPPORTED");
        }
        return;
      }

      this.profileHandle = preParam.profile;
      this._enableNotifications();
    });

    hmBle.mstOnDescWriteComplete((dwcParam) => {
      this._clearDescFallback();
      if (this.state === "CONNECTING") {
        this._startElmInit();
      }
    });

    hmBle.mstOnCharaWriteComplete(() => {
      // Write acknowledged; response arrives on mstOnCharaNotification
    });

    hmBle.mstOnCharaNotification((cnParam) => {
      if (!cnParam || !cnParam.data) return;
      const chunk = arrayBufferToStr(cnParam.data);
      if (!chunk) return;
      this.rxBuffer += chunk;

      if (this.rxBuffer.indexOf(">") >= 0) {
        const fullResp = this.rxBuffer;
        this.rxBuffer = "";
        this._onCommandResponse(fullResp);
      }
    });

    hmBle.mstOnServiceChangeBegin(() => {});
    hmBle.mstOnServiceChangeEnd(() => {});
  }

  _buildNextProfile() {
    const idx = this.profileOrder[this.profileAttempt];
    const prof = OBD_PROFILES[idx];
    this.currentProfile = prof;

    const charList = prof.sameChar
      ? [
          {
            uuid: prof.notifyUuid,
            permission: 32,
            desc: 1,
            len: 1,
            list: [{ uuid: "2902", permission: 32 }],
          },
        ]
      : [
          {
            uuid: prof.writeUuid,
            permission: 32,
            desc: 0,
            len: 0,
          },
          {
            uuid: prof.notifyUuid,
            permission: 32,
            desc: 1,
            len: 1,
            list: [{ uuid: "2902", permission: 32 }],
          },
        ];

    const profileObj = {
      pair: false,
      id: this.connectId,
      profile: "g70obd",
      dev: this.mac,
      len: 1,
      list: [
        {
          uuid: true,
          size: 1,
          len: 1,
          list: [
            {
              uuid: prof.serviceUuid,
              permission: 0,
              serv: 0,
              len1: charList.length,
              len2: charList.length,
              list: charList,
            },
          ],
        },
      ],
    };

    try {
      hmBle.mstBuildProfile(profileObj);
    } catch (err) {
      this._handleBleError("PROFILE ERR");
    }
  }

  _enableNotifications() {
    try {
      const enableBytes = [1, 0];
      const buf = toByteBuffer(enableBytes);
      hmBle.mstWriteDescriptor(
        this.profileHandle,
        this.currentProfile.notifyUuid,
        "2902",
        buf,
        enableBytes.length
      );
      // Fallback timer in case adapter does not fire DescWriteComplete
      this._clearDescFallback();
      this.descFallbackTimer = setTimeout(() => {
        if (this.state === "CONNECTING") {
          this._startElmInit();
        }
      }, 450);
    } catch (err) {
      this._startElmInit();
    }
  }

  // ==================== ELM327 PROTOCOL ENGINE ====================

  _startElmInit() {
    this._setStatus("INIT", "INIT G70 CAN...");
    this.initStep = 0;
    this.headerIsTcm = false;
    this.rxBuffer = "";
    this._sendNextInitStep();
  }

  _sendNextInitStep() {
    if (this.state !== "INIT") return;
    if (this.initStep >= INIT_SEQUENCE.length) {
      this._setStatus("CONNECTED", "OBD CONNECTED");
      this._scheduleNextPoll(80);
      return;
    }

    const cmd = INIT_SEQUENCE[this.initStep];
    this.initStep += 1;
    const timeout = cmd === "ATZ" ? 1600 : 800;

    this._sendObdCommand(cmd, timeout, (cleanHex) => {
      if (cmd === "0133") {
        const baro = parseSingleByte(cleanHex, "4133");
        if (baro !== null && baro >= 60 && baro <= 115) {
          this.baroKpa = baro;
        }
      }
      this._sendNextInitStep();
    });
  }

  _scheduleNextPoll(delayMs) {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.state !== "CONNECTED") return;
    this.pollTimer = setTimeout(() => {
      this._pollActiveGauge();
    }, delayMs);
  }

  _pollActiveGauge() {
    if (this.state !== "CONNECTED") return;

    const page = this.activePage;

    // Page 4 = Transmission Oil Temp (Hyundai/Genesis 8AT TCM header 7E1 -> 2101)
    if (page === 4) {
      if (!this.headerIsTcm) {
        this._sendObdCommand("ATSH7E1", 700, () => {
          this.headerIsTcm = true;
          this._scheduleNextPoll(40);
        });
        return;
      }
      this._sendObdCommand("2101", 950, (cleanHex) => {
        const atf = extractHyundaiAtfTemp(cleanHex);
        if (atf !== null) {
          this.telemetry.atfC = atf;
          this._emitTelemetry();
        }
        this._scheduleNextPoll(380);
      });
      return;
    }

    // Restore standard broadcast ECU header 7DF when leaving ATF page
    if (this.headerIsTcm) {
      this._sendObdCommand("ATSH7DF", 700, () => {
        this.headerIsTcm = false;
        this._scheduleNextPoll(40);
      });
      return;
    }

    if (page === 1) {
      // Speedometer
      this._sendObdCommand("010D", 700, (cleanHex) => {
        const spd = parseSingleByte(cleanHex, "410D");
        if (spd !== null) {
          this.telemetry.speedKmh = spd;
          this._emitTelemetry();
        }
        this._scheduleNextPoll(140);
      });
    } else if (page === 2) {
      // Turbo Boost (MAP - Baro)
      this._sendObdCommand("010B", 700, (cleanHex) => {
        const mapKpa = parseSingleByte(cleanHex, "410B");
        if (mapKpa !== null) {
          const rawBar = (mapKpa - this.baroKpa) / 100.0;
          const bar = Number(Math.max(-1.0, Math.min(1.85, rawBar)).toFixed(2));
          const psi = Number((bar * 14.5038).toFixed(1));
          this.telemetry.boostBar = bar;
          this.telemetry.boostPsi = psi;
          if (this.telemetry.peakBoostBar === null || bar > this.telemetry.peakBoostBar) {
            this.telemetry.peakBoostBar = bar;
            this.telemetry.peakBoostPsi = psi;
          }
          this._emitTelemetry();
        }
        this._scheduleNextPoll(140);
      });
    } else if (page === 3) {
      // Engine Coolant Temp
      this._sendObdCommand("0105", 700, (cleanHex) => {
        const raw = parseSingleByte(cleanHex, "4105");
        if (raw !== null) {
          this.telemetry.coolantC = raw - 40;
          this._emitTelemetry();
        }
        this._scheduleNextPoll(350);
      });
    } else if (page === 5) {
      // Engine Oil Temp
      this._sendObdCommand("015C", 750, (cleanHex) => {
        const raw = parseSingleByte(cleanHex, "415C");
        if (raw !== null) {
          this.telemetry.oilC = raw - 40;
          this._emitTelemetry();
        }
        this._scheduleNextPoll(350);
      });
    } else {
      // Page 0 (Home): gentle keep-alive coolant ping
      this._sendObdCommand("0105", 700, (cleanHex) => {
        const raw = parseSingleByte(cleanHex, "4105");
        if (raw !== null) {
          this.telemetry.coolantC = raw - 40;
        }
        this._scheduleNextPoll(1800);
      });
    }
  }

  _sendObdCommand(cmd, timeoutMs, callback) {
    this._clearCmdTimer();
    this.rxBuffer = "";
    this.pendingCmd = { cmd, callback };

    const payload = strToArrayBuffer(cmd + "\r");
    try {
      hmBle.mstWriteCharacteristic(
        this.profileHandle,
        this.currentProfile.writeUuid,
        payload,
        payload.byteLength
      );
    } catch (err) {
      this._handleBleError("WRITE ERR");
      return;
    }

    this.cmdTimer = setTimeout(() => {
      const pending = this.pendingCmd;
      const partial = this.rxBuffer;
      this.pendingCmd = null;
      this.rxBuffer = "";
      if (pending && pending.callback) {
        pending.callback(this._cleanHex(partial));
      }
    }, timeoutMs);
  }

  _onCommandResponse(rawResp) {
    this._clearCmdTimer();
    const pending = this.pendingCmd;
    this.pendingCmd = null;
    if (pending && pending.callback) {
      pending.callback(this._cleanHex(rawResp));
    }
  }

  _cleanHex(raw) {
    return String(raw || "")
      .replace(/[\r\n\s>]/g, "")
      .toUpperCase();
  }

  _handleBleError(label) {
    this.disconnect(true);
    this._setStatus("IDLE", label);
  }

  _clearScanTimer() {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer);
      this.scanTimer = null;
    }
  }

  _clearCmdTimer() {
    if (this.cmdTimer) {
      clearTimeout(this.cmdTimer);
      this.cmdTimer = null;
    }
  }

  _clearDescFallback() {
    if (this.descFallbackTimer) {
      clearTimeout(this.descFallbackTimer);
      this.descFallbackTimer = null;
    }
  }

  disconnect(silent = false) {
    this._clearScanTimer();
    this._clearCmdTimer();
    this._clearDescFallback();
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    this.pendingCmd = null;
    this.rxBuffer = "";
    this.headerIsTcm = false;

    try {
      hmBle.mstStopScan();
    } catch (e) {}
    if (this.connectId >= 0) {
      try {
        hmBle.mstDisconnect(this.connectId);
      } catch (e) {}
    }
    try {
      hmBle.mstOffAllCb();
    } catch (e) {}

    this.connectId = -1;
    this.profileHandle = null;

    if (!silent) {
      this._clearValues();
      this._setStatus("IDLE", "READY • KW902");
    }
  }

  destroy() {
    this.disconnect(true);
  }
}
