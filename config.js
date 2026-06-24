"use strict";

// BLE UUIDs (lowercase for Web Bluetooth), identical to the Arduino sketch.
export const WEATHER = "19b10000-e8f2-537e-4f6c-d104768a1214";
export const AIR     = "19b20000-e8f2-537e-4f6c-d104768a1214";

// metric -> { svc, chr, transform? }
// transform: converts the raw value before display (e.g. ohms -> kΩ).
export const METRICS = {
  temp:  { svc:WEATHER, chr:"19b10001-e8f2-537e-4f6c-d104768a1214" },
  hum:   { svc:WEATHER, chr:"19b10002-e8f2-537e-4f6c-d104768a1214" },
  press: { svc:WEATHER, chr:"19b10003-e8f2-537e-4f6c-d104768a1214" },
  gas:   { svc:AIR,     chr:"19b20001-e8f2-537e-4f6c-d104768a1214", transform:v => v / 1000 }, // Ω -> kΩ
  voc:   { svc:AIR,     chr:"19b20002-e8f2-537e-4f6c-d104768a1214" },
  co2:   { svc:AIR,     chr:"19b20003-e8f2-537e-4f6c-d104768a1214" },
};

export const MAX_POINTS = 60;   // points kept in the sliding sparkline window
