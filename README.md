# Genesis G70 3.3T — Amazfit Active Max Watch App (Zepp OS 5.0)

Luxury Black & Crimson telemetry cockpit built for **Genesis G70 3.3T (2019)** on **Amazfit Active Max (480×480 AMOLED, Zepp OS 5.0 / API 4.4)** with direct **BLE 5.0** OBD-II support for **KONNWEI KW902**.

## Screens (Horizontal Swipe / Crown)
1. **Home** — Red Genesis G70 3.3T on pure-black AMOLED background, live OBD status pill, **CONNECT** & **DEMO** buttons.
2. **Speed** (`010D`) — 0–280 km/h sport dial.
3. **Turbo Boost** (`010B - 0133`) — Live boost + Peak readout; tap center to toggle **PSI ↔ BAR**.
4. **Coolant Temp** (`0105`) — 40–130 °C with thermal color zones.
5. **Gearbox Oil Temp / ATF** (`ATSH7E1 → 2101`) — 30–150 °C Hyundai/Genesis 8AT TCM readout.
6. **Engine Oil Temp** (`015C`) — 40–160 °C with thermal color zones.

## Install on Amazfit Active Max
1. Open the **Zepp** app on your phone → **Profile → Settings → About**.
2. Tap the blue **Zepp logo 7 times** to enable **Developer Mode**.
3. Go back to **Profile → ACTIVE MAX → Developer Mode → `+` / Scan**.
4. Scan the QR code below:

![Install QR Code](release/install-qr.png)

## Build from Source
```bash
npm install -g @zeppos/zeus-cli
python3 scripts/generate_assets.py
zeus build
```
