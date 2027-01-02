import { isDuplicateRow, weighMoney } from "./stock";

/** Tambahkan uang timbangan ke baris rekap yang punya pembelian dan pendapatan. */
export function addWeighMoney(row, tx) {
  const money = weighMoney(tx);
  row.pembelian += money.pembelian;
  row.pendapatan += money.pendapatan;
}

/**
 * Rekap per gudang dari transaksi timbang dan catatan kas.
 * saldo = pendapatan + kas masuk + transfer masuk - pembelian - pengeluaran - transfer keluar
 */
export function summarizeByWarehouse({ transactions, cashEntries, warehouses, selectedWarehouse }) {
  const map = new Map();
  const rowFor = (id, name) => {
    const key = id ? String(id) : "";
    if (!map.has(key)) {
      const known = warehouses.find((w) => String(w.id) === key);
      map.set(key, {
        id: key,
        name: known?.name || name || "Tanpa Gudang",
        timbangan: 0, selesai: 0, netto: 0, pembelian: 0, pendapatan: 0,
        masuk: 0, keluar: 0, transferMasuk: 0, transferKeluar: 0,
      });
    }
    return map.get(key);
  };

  for (const tx of transactions) {
    const row = rowFor(tx.warehouse_id ?? tx.warehouse, tx.warehouse_name);
    if (isDuplicateRow(tx)) continue;
    row.timbangan += 1;
    if (tx.berat_bersih_kg != null) {
      row.selesai += 1;
      row.netto += parseFloat(tx.berat_bersih_kg || 0);
      addWeighMoney(row, tx);
    }
  }

  for (const entry of cashEntries) {
    const amount = Number(entry.amount);
    const source = rowFor(entry.warehouse, entry.warehouse_name);
    if (entry.entry_type === "in") source.masuk += amount;
    else if (entry.entry_type === "out") source.keluar += amount;
    else {
      source.transferKeluar += amount;
      rowFor(entry.to_warehouse, entry.to_warehouse_name).transferMasuk += amount;
    }
  }

  return [...map.values()]
    .filter((row) => !selectedWarehouse || row.id === String(selectedWarehouse))
    .map((row) => ({
      ...row,
      saldo: row.pendapatan + row.masuk + row.transferMasuk - row.pembelian - row.keluar - row.transferKeluar,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Rincian timbangan selesai per gudang dan jenis muatan. */
export function summarizeByCargo(transactions) {
  const map = new Map();
  for (const tx of transactions) {
    if (tx.berat_bersih_kg == null || isDuplicateRow(tx)) continue;
    const gudang = tx.warehouse_name || "Tanpa Gudang";
    const muatan = tx.jenis_muatan?.trim() || "Tanpa Muatan";
    const key = `${gudang}\u0000${muatan}`;
    if (!map.has(key)) map.set(key, { gudang, muatan, count: 0, netto: 0, pembelian: 0, pendapatan: 0 });
    const row = map.get(key);
    row.count += 1;
    row.netto += parseFloat(tx.berat_bersih_kg || 0);
    addWeighMoney(row, tx);
  }
  return [...map.values()].sort((a, b) => a.gudang.localeCompare(b.gudang) || b.netto - a.netto);
}
