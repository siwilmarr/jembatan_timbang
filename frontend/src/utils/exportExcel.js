import * as XLSX from "xlsx";
import { stockKg } from "./stock";
import { sumLedger } from "./cashLedger";

// ADDED: kalau field teks bebas (nomor_polisi, nama_driver, jenis_muatan)
// kebetulan diawali karakter =, +, -, atau @, Excel bisa menganggapnya
// FORMULA saat file dibuka (formula injection). Prefix dengan tanda kutip
// supaya Excel selalu memperlakukannya sebagai teks biasa.
function sanitizeCell(value) {
  if (typeof value === "string" && /^[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function writeWorkbook(workbook, filename) {
  for (const sheet of Object.values(workbook.Sheets)) {
    for (const cell of Object.values(sheet)) {
      if (cell?.t === "n") cell.z = Number.isInteger(cell.v) ? "#,##0" : "#,##0.00";
    }
  }
  XLSX.writeFile(workbook, filename);
}

export function exportTransactionsToExcel(transactions, filename = "riwayat-timbang") {
  const rows = transactions.map((tx) => ({
    "Jenis Timbangan": sanitizeCell(tx.weighing_type || "-"),
    "No. Polisi": sanitizeCell(tx.nomor_polisi),
    "Driver": sanitizeCell(tx.nama_driver),
    "Unit": sanitizeCell(tx.unit || "-"),
    "Customer/Supplier": sanitizeCell(tx.customer_supplier || "-"),
    "Alamat PT": sanitizeCell(tx.customer_address || "-"),


    "Muatan": sanitizeCell(tx.jenis_muatan),
    "Tahap": tx.jenis_timbang !== "gross" ? "Timbang 2" : tx.berat_tara_kg != null ? "Selesai" : "Timbang 1",
    "Timbang 1 (kg)": Number(tx.berat_kg),
    "Timbang 2 (kg)": tx.berat_tara_kg != null ? Number(tx.berat_tara_kg) : "-",
    "Potongan (kg)": tx.berat_potongan_kg != null ? Number(tx.berat_potongan_kg) : "-",
    "Berat Bersih (kg)": tx.berat_bersih_kg != null ? Number(tx.berat_bersih_kg) : "-",
    "Barang Masuk (kg)": stockKg(tx, "in") ?? "-",
    "Barang Keluar (kg)": stockKg(tx, "out") ?? "-",
    "Harga / kg (Rp)": tx.harga_per_kg ? Number(tx.harga_per_kg) : "-",
    "Total Bayar (Rp)": tx.total_harga ? Number(tx.total_harga) : "-",
    "Cara Timbang": tx.tare_from_master ? "1 kali (tara master)" : "2 kali",
    "Timbang Manual": sanitizeCell(tx.manual_reason || "-"),
    "Tarif Timbang (Rp)": Number(tx.tarif) || "-",
    "Waktu Lokal": new Date(tx.created_at_local).toLocaleString("id-ID"),
    "Status": tx.sync_status === "synced" ? "Tersinkron" : "Pending",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Riwayat Timbang");

  const today = new Date().toISOString().slice(0, 10);
  writeWorkbook(workbook, `${filename}-${today}.xlsx`);
}

export function exportRecapToExcel({ label, rows, startDate, endDate }) {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Rekap Timbangan", `Periode: ${startDate} s/d ${endDate}`],
    [],
    [label, "Truk", "Timbang 1 kali", "Bruto (kg)", "Tara (kg)", "Berat Bersih (kg)", "Tarif Timbang (Rp)"],
    ...rows.map((r) => [sanitizeCell(r.name), r.count, r.single, r.gross, r.tare, r.netto, r.tarif]),
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Rekap");
  writeWorkbook(workbook, `rekap-timbang-${startDate}_${endDate}.xlsx`);
}

export function exportCashflowToExcel({ dailySummary, customerSummary, muatanSummary, grandTotal, cashEntries = [], warehouseSummary = [], ledger = [], cashUnavailable = false, startDate, endDate }) {
  const workbook = XLSX.utils.book_new();
  const today = new Date().toISOString().slice(0, 10);

  // Sheet 1: Ringkasan Harian
  const harian = [
    ["Cashflow Timbangan", `Periode: ${startDate} s/d ${endDate}`],
    [],
    ["Tanggal", "Jumlah Transaksi", "Total Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)", "Selisih (Rp)"],
    ...dailySummary.map((d) => [
      d.date,
      d.count,
      Number(d.netto.toFixed(2)),
      Math.round(d.pembelian),
      Math.round(d.pendapatan),
      Math.round(d.pendapatan - d.pembelian),
    ]),
    [],
    ["TOTAL", grandTotal.count, Number(grandTotal.netto.toFixed(2)), Math.round(grandTotal.pembelian), Math.round(grandTotal.pendapatan), Math.round(grandTotal.pendapatan - grandTotal.pembelian)],
  ];
  const wsHarian = XLSX.utils.aoa_to_sheet(harian);
  XLSX.utils.book_append_sheet(workbook, wsHarian, "Harian");

  // Sheet 2: Per Customer
  const customer = [
    ["Uang Timbangan per Customer / Supplier"],
    [],
    ["#", "Customer / Supplier", "Jumlah Transaksi", "Total Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)"],
    ...customerSummary.map((c, i) => [i + 1, c.customer, c.count, Number(c.netto.toFixed(2)), Math.round(c.pembelian), Math.round(c.pendapatan)]),
  ];
  const wsCustomer = XLSX.utils.aoa_to_sheet(customer);
  XLSX.utils.book_append_sheet(workbook, wsCustomer, "Per Customer");

  // Sheet 3: Per Muatan
  const muatan = [
    ["Uang Timbangan per Jenis Muatan"],
    [],
    ["#", "Jenis Muatan", "Jumlah Transaksi", "Total Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)"],
    ...muatanSummary.map((m, i) => [i + 1, m.muatan, m.count, Number(m.netto.toFixed(2)), Math.round(m.pembelian), Math.round(m.pendapatan)]),
  ];
  const wsMuatan = XLSX.utils.aoa_to_sheet(muatan);
  XLSX.utils.book_append_sheet(workbook, wsMuatan, "Per Muatan");

  // Sheet 4: Catatan kas
  const types = { in: "Pemasukan", out: "Pengeluaran", transfer: "Transfer" };
  const kas = [
    ["Kas Masuk, Keluar & Transfer"],
    [],
    ["Tanggal", "Jenis", "Kategori", "Keterangan", "Gudang", "Gudang Tujuan", "Jumlah (Rp)"],
    ...cashEntries.map((e) => [
      e.date,
      types[e.entry_type],
      sanitizeCell(e.category),
      sanitizeCell(e.description || "-"),
      sanitizeCell(e.warehouse_name || "-"),
      sanitizeCell(e.to_warehouse_name || "-"),
      Number(e.amount),
    ]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(kas), "Kas");

  // Sheet 5: Saldo per gudang
  const saldo = [
    ["Saldo per Gudang", `Periode: ${startDate} s/d ${endDate}`],
    [],
    ["Gudang", "Pembelian", "Pendapatan", "Kas Masuk Lain", "Pengeluaran Lain", "Transfer Masuk", "Transfer Keluar", "Saldo Periode"],
    ...warehouseSummary.map((w) => [
      sanitizeCell(w.name), w.pembelian, w.pendapatan, w.masuk, w.keluar, w.transferMasuk, w.transferKeluar, w.saldo,
    ]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(saldo), "Saldo Gudang");

  // Sheet 6: Riwayat uang masuk dan keluar
  const total = sumLedger(ledger);
  const riwayat = [
    ["Riwayat Uang Masuk & Keluar", `Periode: ${startDate} s/d ${endDate}`],
    [cashUnavailable ? "Catatan kas belum termuat, saldo tidak dihitung" : "Saldo dihitung dari 0 pada awal periode"],
    ["Tanggal", "Jam", "Sumber", "Keterangan", "Gudang", "Uang Masuk (Rp)", "Uang Keluar (Rp)", "Saldo (Rp)"],
    ...ledger.map((r) => [
      r.tanggal, r.jam || "-", r.sumber, sanitizeCell(r.keterangan || "-"), sanitizeCell(r.gudang),
      r.masuk, r.keluar, cashUnavailable ? "-" : r.saldo,
    ]),
    [],
    ["TOTAL", "", "", "", "", total.masuk, total.keluar, cashUnavailable ? "-" : total.masuk - total.keluar],
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(riwayat), "Riwayat Uang");

  writeWorkbook(workbook, `cashflow-${today}.xlsx`);
}
export function exportWarehouseToExcel({ rows, cargoRows, stockRows = [], showCash, startDate, endDate }) {
  const workbook = XLSX.utils.book_new();
  const cash = (values) => (showCash ? values : []);

  const rekap = [
    ["Laporan per Gudang", `Periode: ${startDate} s/d ${endDate}`],
    [],
    ["Gudang", "Timbangan", "Selesai", "Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)",
      ...cash(["Kas Masuk Lain", "Pengeluaran Lain", "Transfer Masuk", "Transfer Keluar", "Saldo Periode"])],
    ...rows.map((r) => [
      sanitizeCell(r.name), r.timbangan, r.selesai, r.netto, r.pembelian, r.pendapatan,
      ...cash([r.masuk, r.keluar, r.transferMasuk, r.transferKeluar, r.saldo]),
    ]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rekap), "Rekap Gudang");

  const muatan = [
    ["Gudang", "Jenis Muatan", "Transaksi Selesai", "Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)"],
    ...cargoRows.map((r) => [sanitizeCell(r.gudang), sanitizeCell(r.muatan), r.count, r.netto, r.pembelian, r.pendapatan]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(muatan), "Muatan per Gudang");

  const stok = [
    ["Gudang", "Jenis Muatan", "Transaksi", "Stok Awal (kg)", "Barang Masuk (kg)", "Barang Keluar (kg)", "Stok Akhir (kg)"],
    ...stockRows.map((r) => [
      sanitizeCell(r.gudang), sanitizeCell(r.muatan), r.transaksi,
      Number(r.stok_awal), Number(r.masuk), Number(r.keluar), Number(r.stok_akhir),
    ]),
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(stok), "Stok Barang");

  writeWorkbook(workbook, `laporan-gudang-${startDate}_${endDate}.xlsx`);
}
