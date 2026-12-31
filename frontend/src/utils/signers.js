// Data gudang (alamat dan penanda tangan ketiga), disimpan di perangkat supaya tetap tercetak saat offline.
import { API_BASE_URL } from "../config/env";

const KEY = "jembatan_timbang_ttd_gudang";

export async function refreshSigners(token) {
  try {
    const res = await fetch(`${API_BASE_URL}/warehouses/`, { headers: { Authorization: `Token ${token}` } });
    if (res.ok) localStorage.setItem(KEY, JSON.stringify(await res.json()));
  } catch {
    // Offline: pakai salinan terakhir.
  }
}

export function warehouseFor(tx) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    const id = tx.warehouse_id ?? tx.warehouse;
    return list.find((w) => String(w.id) === String(id));
  } catch {
    return undefined;
  }
}

// Gudang tanpa nama penanda tangan mengikuti pengaturan cetakan di perangkat.
export function signerFor(tx, print) {
  const warehouse = warehouseFor(tx);
  return {
    title: warehouse?.checker_title || print.checkerTitle,
    name: warehouse?.checker_name || print.checkerName,
  };
}
