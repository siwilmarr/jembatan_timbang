import { stockKg, weighLabels } from "./stock";
import { sumLedger } from "./cashLedger";
import { formatNumber } from "./format";

export async function exportTransactionsToPdf(transactions, filename = "riwayat-timbang") {
  try {
    // Load libraries dynamically on client-side to prevent SSR and loading issues
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF("landscape", "mm", "a4");

    // Title
    doc.setFontSize(16);
    doc.text("Laporan Riwayat Transaksi Jembatan Timbang", 14, 15);
    doc.setFontSize(10);
    doc.text(`Tanggal Cetak: ${new Date().toLocaleString("id-ID")}`, 14, 20);

    const columns = [
      { title: "Waktu Lokal", dataKey: "waktu" },
      { title: "Tipe", dataKey: "weighing_type" },
      { title: "Warehouse", dataKey: "warehouse" },
      { title: "No. Polisi", dataKey: "nomor_polisi" },
      { title: "Nama Driver", dataKey: "nama_driver" },
      { title: "Unit", dataKey: "unit" },
      { title: "Cust/PT", dataKey: "cust_supl" },
      { title: "Tahap", dataKey: "jenis" },
      { title: "Berat (kg)", dataKey: "berat" },
      { title: "Potongan", dataKey: "potongan" },
      { title: "Bersih (kg)", dataKey: "netto" },
      { title: "Brg Masuk", dataKey: "masuk" },
      { title: "Brg Keluar", dataKey: "keluar" },
      { title: "Harga/kg", dataKey: "harga_kg" },
      { title: "Total (Rp)", dataKey: "total_bayar" },
      { title: "Muatan", dataKey: "muatan" },
      { title: "Tujuan", dataKey: "tujuan" },
      { title: "Operator", dataKey: "operator" }
    ];

    const rows = transactions.map((tx) => ({
      waktu: new Date(tx.created_at_local).toLocaleString("id-ID"),
      weighing_type: tx.weighing_type || "-",
      warehouse: tx.warehouse_name || "-",
      nomor_polisi: tx.nomor_polisi,
      nama_driver: tx.nama_driver,
      unit: tx.unit || "-",
      cust_supl: tx.customer_supplier ? (tx.customer_address ? `${tx.customer_supplier} (${tx.customer_address})` : tx.customer_supplier) : "-",
      jenis: (tx.jenis_timbang !== "gross" ? "Timbang 2" : tx.berat_tara_kg != null ? "Selesai" : "Timbang 1") + (tx.manual_reason ? " (manual)" : ""),
      berat: tx.berat_tara_kg != null
        ? [tx.berat_kg, tx.berat_tara_kg].map((value, i) => `${weighLabels(tx.berat_kg, tx.berat_tara_kg)[i]}: ${parseFloat(value).toLocaleString("id-ID")} kg`).join("\n")
        : `${parseFloat(tx.berat_kg).toLocaleString("id-ID")} kg`,
      potongan: tx.berat_potongan_kg ? `${parseFloat(tx.berat_potongan_kg).toLocaleString("id-ID")} kg` : "-",
      netto: tx.berat_bersih_kg ? `${parseFloat(tx.berat_bersih_kg).toLocaleString("id-ID")} kg` : "-",
      masuk: stockKg(tx, "in") != null ? `${stockKg(tx, "in").toLocaleString("id-ID")} kg` : "-",
      keluar: stockKg(tx, "out") != null ? `${stockKg(tx, "out").toLocaleString("id-ID")} kg` : "-",
      harga_kg: tx.harga_per_kg ? `Rp ${parseFloat(tx.harga_per_kg).toLocaleString("id-ID")}` : "-",
      total_bayar: tx.total_harga ? `Rp ${parseFloat(tx.total_harga).toLocaleString("id-ID")}` : "-",
      muatan: tx.jenis_muatan || "-",
      tujuan: tx.tujuan || "-",
      operator: tx.operator || "-"
    }));

    autoTable(doc, {
      columns: columns,
      body: rows,
      startY: 25,
      margin: { horizontal: 10 },
      styles: { fontSize: 7, cellPadding: 1.5 },
      headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      theme: "striped"
    });

    const today = new Date().toISOString().slice(0, 10);
    doc.save(`${filename}-${today}.pdf`);
  } catch (error) {
    console.error("Gagal mengunduh PDF:", error);
    alert("Gagal mengunduh PDF. Silakan coba lagi.");
  }
}

export async function exportCashflowToPdf({ dailySummary, customerSummary, muatanSummary, grandTotal, cashEntries = [], warehouseSummary = [], ledger = [], cashUnavailable = false, startDate, endDate }) {
  try {
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF("portrait", "mm", "a4");
    const today = new Date().toLocaleString("id-ID");
    const periode = `${startDate} s/d ${endDate}`;

    // ── Halaman 1: Ringkasan Harian ──
    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.text("Laporan Cashflow Jembatan Timbang", 14, 16);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(`Periode: ${periode}`, 14, 22);
    doc.text(`Dicetak: ${today}`, 14, 27);

    // Kartu total
    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text(`Total Transaksi: ${grandTotal.count}`, 14, 36);
    doc.text(`Total Berat Bersih: ${Number(grandTotal.netto.toFixed(2)).toLocaleString("id-ID")} kg`, 80, 36);
    doc.text(`Pembelian (Barang Masuk): Rp ${Number(grandTotal.pembelian.toFixed(0)).toLocaleString("id-ID")}`, 14, 42);
    doc.text(`Pendapatan (Barang Keluar): Rp ${Number(grandTotal.pendapatan.toFixed(0)).toLocaleString("id-ID")}`, 110, 42);

    autoTable(doc, {
      head: [["Tanggal", "Transaksi", "Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)", "Selisih (Rp)"]],
      body: [
        ...dailySummary.map((d) => [
          d.date,
          d.count,
          Number(d.netto.toFixed(2)).toLocaleString("id-ID"),
          Number(d.pembelian.toFixed(0)).toLocaleString("id-ID"),
          Number(d.pendapatan.toFixed(0)).toLocaleString("id-ID"),
          Number((d.pendapatan - d.pembelian).toFixed(0)).toLocaleString("id-ID"),
        ]),
        ["TOTAL", grandTotal.count, Number(grandTotal.netto.toFixed(2)).toLocaleString("id-ID"), Number(grandTotal.pembelian.toFixed(0)).toLocaleString("id-ID"), Number(grandTotal.pendapatan.toFixed(0)).toLocaleString("id-ID"), Number((grandTotal.pendapatan - grandTotal.pembelian).toFixed(0)).toLocaleString("id-ID")],
      ],
      startY: 48,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [22, 163, 74], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [240, 253, 244] },
      foot: [],
    });

    // ── Halaman 2: Per Customer & Per Muatan ──
    doc.addPage();
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("Uang Timbangan per Customer / Supplier", 14, 16);

    autoTable(doc, {
      head: [["#", "Customer / Supplier", "Transaksi", "Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)"]],
      body: customerSummary.map((c, i) => [
        i + 1, c.customer, c.count,
        Number(c.netto.toFixed(2)).toLocaleString("id-ID"),
        Number(c.pembelian.toFixed(0)).toLocaleString("id-ID"),
        Number(c.pendapatan.toFixed(0)).toLocaleString("id-ID"),
      ]),
      startY: 22,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [22, 163, 74], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [240, 253, 244] },
    });

    const afterCustomer = doc.lastAutoTable.finalY + 10;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("Uang Timbangan per Jenis Muatan", 14, afterCustomer);

    autoTable(doc, {
      head: [["#", "Jenis Muatan", "Transaksi", "Berat Bersih (kg)", "Pembelian (Rp)", "Pendapatan (Rp)"]],
      body: muatanSummary.map((m, i) => [
        i + 1, m.muatan, m.count,
        Number(m.netto.toFixed(2)).toLocaleString("id-ID"),
        Number(m.pembelian.toFixed(0)).toLocaleString("id-ID"),
        Number(m.pendapatan.toFixed(0)).toLocaleString("id-ID"),
      ]),
      startY: afterCustomer + 6,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    const rupiah = (n) => `Rp ${Number(n).toLocaleString("id-ID")}`;
    const types = { in: "Pemasukan", out: "Pengeluaran", transfer: "Transfer" };
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [["Tanggal", "Jenis", "Kategori", "Gudang", "Keterangan", "Jumlah"]],
      body: cashEntries.map((e) => [
        e.date,
        types[e.entry_type],
        e.category,
        // Font bawaan PDF tidak punya karakter panah.
        e.entry_type === "transfer" ? `${e.warehouse_name} ke ${e.to_warehouse_name}` : e.warehouse_name || "-",
        e.description || "-",
        rupiah(e.amount),
      ]),
    });
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 10,
      head: [["Gudang", "Pembelian", "Pendapatan", "Kas Masuk", "Keluar", "Trf Masuk", "Trf Keluar", "Saldo"]],
      body: warehouseSummary.map((w) => [
        w.name, rupiah(w.pembelian), rupiah(w.pendapatan), rupiah(w.masuk), rupiah(w.keluar),
        rupiah(w.transferMasuk), rupiah(w.transferKeluar), rupiah(w.saldo),
      ]),
      styles: { fontSize: 7 },
    });

    // Riwayat uang masuk dan keluar
    const total = sumLedger(ledger);
    doc.addPage();
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("Riwayat Uang Masuk & Keluar", 14, 16);
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(cashUnavailable ? "Catatan kas belum termuat, saldo tidak dihitung." : "Saldo dihitung dari 0 pada awal periode.", 14, 21);
    autoTable(doc, {
      startY: 25,
      head: [["Tanggal", "Sumber", "Keterangan", "Gudang", "Masuk (Rp)", "Keluar (Rp)", "Saldo (Rp)"]],
      body: ledger.map((r) => [
        `${r.tanggal.split("-").reverse().join("/")} ${r.jam}`.trim(),
        r.sumber,
        r.keterangan || "-",
        r.gudang,
        r.masuk ? formatNumber(r.masuk) : "-",
        r.keluar ? formatNumber(r.keluar) : "-",
        cashUnavailable ? "-" : formatNumber(r.saldo),
      ]),
      foot: [["TOTAL", "", "", "", formatNumber(total.masuk), formatNumber(total.keluar), cashUnavailable ? "-" : formatNumber(total.masuk - total.keluar)]],
      showFoot: "lastPage",
      styles: { fontSize: 7 },
      didParseCell: ({ cell, column }) => {
        if (column.index > 3) cell.styles.halign = "right";
      },
    });

    doc.save(`cashflow-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (error) {
    console.error("Gagal mengunduh PDF cashflow:", error);
    alert("Gagal mengunduh PDF. Silakan coba lagi.");
  }
}

export async function exportWarehouseToPdf({ rows, cargoRows, stockRows = [], showCash, startDate, endDate }) {
  try {
    const { jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");
    const doc = new jsPDF({ orientation: "landscape" });
    const rupiah = (n) => `Rp ${Number(n).toLocaleString("id-ID")}`;
    const kg = (n) => `${Number(n).toLocaleString("id-ID")} kg`;
    const cash = (values) => (showCash ? values : []);

    doc.setFontSize(14);
    doc.text("Laporan per Gudang", 14, 14);
    doc.setFontSize(10);
    doc.text(`Periode: ${startDate} s/d ${endDate}`, 14, 20);

    autoTable(doc, {
      startY: 25,
      head: [["Gudang", "Timbangan", "Selesai", "Berat Bersih", "Pembelian", "Pendapatan",
        ...cash(["Kas Masuk", "Keluar", "Trf Masuk", "Trf Keluar", "Saldo"])]],
      body: rows.map((r) => [
        r.name, r.timbangan, r.selesai, kg(r.netto), rupiah(r.pembelian), rupiah(r.pendapatan),
        ...cash([r.masuk, r.keluar, r.transferMasuk, r.transferKeluar, r.saldo].map(rupiah)),
      ]),
      styles: { fontSize: 8 },
    });
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 8,
      head: [["Gudang", "Jenis Muatan", "Transaksi Selesai", "Berat Bersih", "Pembelian", "Pendapatan"]],
      body: cargoRows.map((r) => [r.gudang, r.muatan, r.count, kg(r.netto), rupiah(r.pembelian), rupiah(r.pendapatan)]),
      styles: { fontSize: 8 },
    });

    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 8,
      head: [["Gudang", "Jenis Muatan", "Stok Awal", "Barang Masuk", "Barang Keluar", "Stok Akhir"]],
      body: stockRows.map((r) => [r.gudang, r.muatan, kg(r.stok_awal), kg(r.masuk), kg(r.keluar), kg(r.stok_akhir)]),
      styles: { fontSize: 8 },
    });

    doc.save(`laporan-gudang-${startDate}_${endDate}.pdf`);
  } catch (err) {
    console.error("Gagal membuat PDF laporan gudang:", err);
    alert("Gagal membuat file PDF.");
  }
}
