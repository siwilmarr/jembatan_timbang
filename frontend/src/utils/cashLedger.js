import { formatKg, formatRupiah } from "./format";
import { isDuplicateRow, weighMoney } from "./stock";

const pad = (n) => String(n).padStart(2, "0");

/**
 * Buku kas: setiap uang masuk dan keluar dari timbangan dan catatan kas,
 * urut dari yang paling lama, dengan saldo berjalan mulai dari 0.
 * Transfer menjadi dua baris (keluar dari asal, masuk ke tujuan); bila satu
 * gudang dipilih, hanya sisi gudang itu yang tampil.
 */
export function buildCashLedger({ transactions, cashEntries, warehouses, selectedWarehouse }) {
  const rows = [];
  const gudang = (id, name) =>
    warehouses.find((w) => String(w.id) === String(id))?.name || name || "Tanpa Gudang";

  for (const tx of transactions) {
    if (tx.berat_bersih_kg == null || isDuplicateRow(tx)) continue;
    const { pembelian, pendapatan } = weighMoney(tx);
    if (!pembelian && !pendapatan) continue;
    const at = new Date(tx.created_at_local);
    const harga = Number(tx.harga_per_kg || 0);
    rows.push({
      key: `timbang-${tx.id}`,
      tanggal: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
      jam: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
      order: at.getTime(),
      sumber: pendapatan ? "Penjualan" : "Pembelian",
      keterangan: [
        tx.nomor_polisi,
        tx.customer_supplier?.trim(),
        tx.jenis_muatan?.trim(),
        `${formatKg(tx.berat_bersih_kg)}${harga ? ` x ${formatRupiah(harga)}` : ""}`,
      ].filter(Boolean).join(", "),
      gudang: gudang(tx.warehouse_id ?? tx.warehouse, tx.warehouse_name),
      masuk: pendapatan,
      keluar: pembelian,
    });
  }

  for (const entry of cashEntries) {
    const amount = Number(entry.amount);
    const add = (side, warehouse, sumber, keterangan) => {
      if (selectedWarehouse && String(warehouse.id) !== String(selectedWarehouse)) return;
      rows.push({
        key: `kas-${entry.id}-${side}`,
        tanggal: entry.date,
        // Catatan kas tidak punya jam, jadi diletakkan di awal harinya.
        jam: "",
        order: entry.id,
        sumber,
        keterangan: [keterangan, entry.description].filter(Boolean).join(", "),
        gudang: gudang(warehouse.id, warehouse.name),
        masuk: side === "in" ? amount : 0,
        keluar: side === "out" ? amount : 0,
      });
    };
    const from = { id: entry.warehouse, name: entry.warehouse_name };
    const to = { id: entry.to_warehouse, name: entry.to_warehouse_name };
    if (entry.entry_type === "transfer") {
      add("out", from, "Transfer", `Ke ${gudang(to.id, to.name)}`);
      add("in", to, "Transfer", `Dari ${gudang(from.id, from.name)}`);
    } else {
      add(entry.entry_type, from, entry.entry_type === "in" ? "Pemasukan" : "Pengeluaran", entry.category);
    }
  }

  rows.sort((a, b) =>
    a.tanggal.localeCompare(b.tanggal) || Number(Boolean(a.jam)) - Number(Boolean(b.jam)) || a.order - b.order);

  let saldo = 0;
  return rows.map((row) => ({ ...row, saldo: (saldo += row.masuk - row.keluar) }));
}

export const sumLedger = (rows) =>
  rows.reduce((sum, row) => ({ masuk: sum.masuk + row.masuk, keluar: sum.keluar + row.keluar }), { masuk: 0, keluar: 0 });
