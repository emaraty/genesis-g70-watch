App({
  globalData: {
    appVersion: "1.1.0",
    pendingBleDevice: null,
  },
  onCreate() {
    console.log("G70 3.3T Telemetry App v1.1.0 onCreate");
  },
  onDestroy() {
    console.log("G70 3.3T Telemetry App onDestroy");
  },
});
