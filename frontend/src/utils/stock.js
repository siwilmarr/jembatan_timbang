/**
 * Arah stok dari urutan timbang: truk datang lebih berat daripada saat pergi
 * berarti barang dibongkar (stok masuk); sebaliknya barang dimuat (stok keluar).
 * null = belum selesai timbang kedua (atau data format lama).
 */
export function stockDirection(tx) {
  if (tx?.berat_tara_kg == null) return null;
  const first = Number(tx.berat_kg);
  const second = Number(tx.berat_tara_kg);
  if (first === second) return null;
  return first > second ? "in" : "out";
}

export const STOCK_LABELS = { in: "Barang Masuk", out: "Barang Keluar" };

/** Berat bersih pada arah tertentu; null bila transaksi bukan arah itu. */
export function stockKg(tx, direction) {
  if (tx?.berat_bersih_kg == null || stockDirection(tx) !== direction) return null;
  return Number(tx.berat_bersih_kg);
}

/** Nama kedua timbangan: yang lebih berat "Isi", yang lebih ringan "Kosong". */
export function weighLabels(first, second) {
  if (second == null) return ["Timbang 1", "Timbang 2"];
  return Number(first) >= Number(second) ? ["Isi", "Kosong"] : ["Kosong", "Isi"];
}
