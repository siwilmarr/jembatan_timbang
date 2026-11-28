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
      { title: "Jenis", dataKey: "jenis" },
      { title: "Berat (kg)", dataKey: "berat" },
      { title: "Potongan", dataKey: "potongan" },
      { title: "Netto (kg)", dataKey: "netto" },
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
      jenis: tx.jenis_timbang === "gross" ? "Masuk (Gross)" : "Keluar (Tare)",
      berat: `${parseFloat(tx.berat_kg).toLocaleString("id-ID")} kg`,
      potongan: tx.berat_potongan_kg ? `${parseFloat(tx.berat_potongan_kg).toLocaleString("id-ID")} kg` : "-",
      netto: tx.berat_bersih_kg ? `${parseFloat(tx.berat_bersih_kg).toLocaleString("id-ID")} kg` : "-",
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

export async function exportCashflowToPdf({ dailySummary, customerSummary, muatanSummary, grandTotal, startDate, endDate }) {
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
    doc.text(`Total Netto: ${Number(grandTotal.netto.toFixed(2)).toLocaleString("id-ID")} kg`, 80, 36);
    doc.text(`Total Pendapatan: Rp ${Number(grandTotal.pendapatan.toFixed(0)).toLocaleString("id-ID")}`, 14, 42);

    autoTable(doc, {
      head: [["Tanggal", "Transaksi", "Netto (kg)", "Pendapatan (Rp)", "Rata-rata (Rp)"]],
      body: [
        ...dailySummary.map((d) => [
          d.date,
          d.count,
          Number(d.netto.toFixed(2)).toLocaleString("id-ID"),
          Number(d.pendapatan.toFixed(0)).toLocaleString("id-ID"),
          d.count > 0 ? Number((d.pendapatan / d.count).toFixed(0)).toLocaleString("id-ID") : "-",
        ]),
        ["TOTAL", grandTotal.count, Number(grandTotal.netto.toFixed(2)).toLocaleString("id-ID"), Number(grandTotal.pendapatan.toFixed(0)).toLocaleString("id-ID"), ""],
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
    doc.text("Pendapatan per Customer / Supplier", 14, 16);

    autoTable(doc, {
      head: [["#", "Customer / Supplier", "Transaksi", "Netto (kg)", "Pendapatan (Rp)"]],
      body: customerSummary.map((c, i) => [
        i + 1, c.customer, c.count,
        Number(c.netto.toFixed(2)).toLocaleString("id-ID"),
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
    doc.text("Pendapatan per Jenis Muatan", 14, afterCustomer);

    autoTable(doc, {
      head: [["#", "Jenis Muatan", "Transaksi", "Netto (kg)", "Pendapatan (Rp)"]],
      body: muatanSummary.map((m, i) => [
        i + 1, m.muatan, m.count,
        Number(m.netto.toFixed(2)).toLocaleString("id-ID"),
        Number(m.pendapatan.toFixed(0)).toLocaleString("id-ID"),
      ]),
      startY: afterCustomer + 6,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    doc.save(`cashflow-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (error) {
    console.error("Gagal mengunduh PDF cashflow:", error);
    alert("Gagal mengunduh PDF. Silakan coba lagi.");
  }
}
