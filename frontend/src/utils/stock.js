/** Tebakan arah dari urutan berat: datang lebih berat = dibongkar (masuk), lebih ringan = dimuat (keluar). */
export function guessDirection(first, second) {
  if (Number(first) === Number(second)) return null;
  return Number(first) > Number(second) ? "in" : "out";
}

/**
 * Arah barang pilihan operator; data lama tanpa pilihan ditebak dari berat.
 * null = belum selesai timbang kedua (atau data format lama).
 */
export function stockDirection(tx) {
  if (tx?.berat_tara_kg == null) return null;
  return tx.arah || guessDirection(tx.berat_kg, tx.berat_tara_kg);
}

export const STOCK_LABELS = { in: "Barang Masuk", out: "Barang Keluar" };

/** Berat bersih pada arah tertentu; null bila transaksi bukan arah itu. */
export function stockKg(tx, direction) {
  if (tx?.berat_bersih_kg == null || stockDirection(tx) !== direction) return null;
  return Number(tx.berat_bersih_kg);
}

/**
 * Arah uang timbangan: barang keluar = pendapatan, selain itu = pembelian (uang keluar).
 * Data format lama tidak menyimpan arah barang, jadi ikut pembelian.
 */
export function weighMoney(tx) {
  const amount = parseFloat(tx?.total_harga || 0);
  return stockDirection(tx) === "out" ? { pembelian: 0, pendapatan: amount } : { pembelian: amount, pendapatan: 0 };
}

/** Data lama menyimpan gross & tare sebagai dua baris dengan total sama; baris tare dilewati. */
export const isDuplicateRow = (tx) => tx.jenis_timbang === "tare" && Boolean(tx.pasangan);

/** Nama kedua timbangan: yang lebih berat "Isi", yang lebih ringan "Kosong". */
export function weighLabels(first, second) {
  if (second == null) return ["Timbang 1", "Timbang 2"];
  return Number(first) >= Number(second) ? ["Isi", "Kosong"] : ["Kosong", "Isi"];
}
