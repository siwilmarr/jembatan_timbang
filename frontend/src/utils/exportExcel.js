import * as XLSX from "xlsx";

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

export function exportTransactionsToExcel(transactions, filename = "riwayat-timbang") {
  const rows = transactions.map((tx) => ({
    "Jenis Timbangan": sanitizeCell(tx.weighing_type || "-"),
    "No. Polisi": sanitizeCell(tx.nomor_polisi),
    "Driver": sanitizeCell(tx.nama_driver),
    "Unit": sanitizeCell(tx.unit || "-"),
    "Customer/Supplier": sanitizeCell(tx.customer_supplier || "-"),
    "Alamat PT": sanitizeCell(tx.customer_address || "-"),


    "Muatan": sanitizeCell(tx.jenis_muatan),
    "Jenis": tx.jenis_timbang === "gross" ? "Masuk (Gross)" : "Keluar (Tare)",
    "Berat (kg)": tx.berat_kg,
    "Potongan (kg)": tx.berat_potongan_kg ?? "-",
    "Berat Bersih (kg)": tx.berat_bersih_kg ?? "-",
    "Harga / kg (Rp)": tx.harga_per_kg ? Number(tx.harga_per_kg) : "-",
    "Total Bayar (Rp)": tx.total_harga ? Number(tx.total_harga) : "-",
    "Waktu Lokal": new Date(tx.created_at_local).toLocaleString("id-ID"),
    "Status": tx.sync_status === "synced" ? "Tersinkron" : "Pending",
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Riwayat Timbang");

  const today = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filename}-${today}.xlsx`);
}

export function exportCashflowToExcel({ dailySummary, customerSummary, muatanSummary, grandTotal, startDate, endDate }) {
  const workbook = XLSX.utils.book_new();
  const today = new Date().toISOString().slice(0, 10);

  // Sheet 1: Ringkasan Harian
  const harian = [
    ["Cashflow Pendapatan", `Periode: ${startDate} s/d ${endDate}`],
    [],
    ["Tanggal", "Jumlah Transaksi", "Total Netto (kg)", "Total Pendapatan (Rp)", "Rata-rata / Transaksi (Rp)"],
    ...dailySummary.map((d) => [
      d.date,
      d.count,
      Number(d.netto.toFixed(2)),
      Number(d.pendapatan.toFixed(0)),
      d.count > 0 ? Number((d.pendapatan / d.count).toFixed(0)) : 0,
    ]),
    [],
    ["TOTAL", grandTotal.count, Number(grandTotal.netto.toFixed(2)), Number(grandTotal.pendapatan.toFixed(0)), ""],
  ];
  const wsHarian = XLSX.utils.aoa_to_sheet(harian);
  XLSX.utils.book_append_sheet(workbook, wsHarian, "Harian");

  // Sheet 2: Per Customer
  const customer = [
    ["Pendapatan per Customer / Supplier"],
    [],
    ["#", "Customer / Supplier", "Jumlah Transaksi", "Total Netto (kg)", "Total Pendapatan (Rp)"],
    ...customerSummary.map((c, i) => [i + 1, c.customer, c.count, Number(c.netto.toFixed(2)), Number(c.pendapatan.toFixed(0))]),
  ];
  const wsCustomer = XLSX.utils.aoa_to_sheet(customer);
  XLSX.utils.book_append_sheet(workbook, wsCustomer, "Per Customer");

  // Sheet 3: Per Muatan
  const muatan = [
    ["Pendapatan per Jenis Muatan"],
    [],
    ["#", "Jenis Muatan", "Jumlah Transaksi", "Total Netto (kg)", "Total Pendapatan (Rp)"],
    ...muatanSummary.map((m, i) => [i + 1, m.muatan, m.count, Number(m.netto.toFixed(2)), Number(m.pendapatan.toFixed(0))]),
  ];
  const wsMuatan = XLSX.utils.aoa_to_sheet(muatan);
  XLSX.utils.book_append_sheet(workbook, wsMuatan, "Per Muatan");

  XLSX.writeFile(workbook, `cashflow-${today}.xlsx`);
}