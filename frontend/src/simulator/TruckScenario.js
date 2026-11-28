/**
 * Kumpulan skenario simulasi kendaraan.
 * Nilai di bawah merupakan berat (kg) yang akan dikirim secara bertahap.
 */

export const TruckScenario = {
  pickup: [
    0,
    80,
    180,
    350,
    500,
    700,
    820,
    850,
    850,
    850,
  ],

  engkel: [
    0,
    500,
    900,
    1400,
    2100,
    2800,
    3300,
    3500,
    3500,
    3500,
  ],

  tronton: [
    0,
    2000,
    5000,
    9000,
    13000,
    18000,
    22000,
    24000,
    24000,
    24000,
  ],

  // Skenario khusus tare (testing) — stabil di 1.000 kg
  engkel_tara: [
    0,
    200,
    500,
    700,
    900,
    1000,
    1000,
    1000,
  ],

  overload: [
    0,
    5000,
    10000,
    15000,
    22000,
    30000,
    40000,
    50000,
    60000,
    60000,
  ],
};