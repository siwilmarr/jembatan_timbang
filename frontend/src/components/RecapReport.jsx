"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "../config/env";
import { formatKg, formatRupiah } from "../utils/format";
import { stockDirection } from "../utils/stock";
import { exportRecapToExcel } from "../utils/exportExcel";

const GROUPS = {
  customer: ["Supplier / Customer", (tx) => tx.customer_supplier || "Tanpa nama"],
  material: ["Muatan", (tx) => tx.jenis_muatan || "Tanpa muatan"],
  customerMaterial: ["Supplier / Customer dan Muatan", (tx) => `${tx.customer_supplier || "Tanpa nama"} - ${tx.jenis_muatan || "Tanpa muatan"}`],
  plate: ["Nomor Polisi", (tx) => tx.nomor_polisi],
  day: ["Tanggal", (tx) => new Date(tx.created_at_local).toLocaleDateString("id-ID")],
};

// Rekap hanya dari transaksi yang sudah selesai ditimbang.
function summarize(transactions, keyOf) {
  const rows = new Map();
  for (const tx of transactions) {
    const key = keyOf(tx);
    const row = rows.get(key) || { name: key, count: 0, single: 0, gross: 0, tare: 0, netto: 0, tarif: 0 };
    const first = Number(tx.berat_kg);
    const second = Number(tx.berat_tara_kg);
    row.count += 1;
    row.single += tx.tare_from_master ? 1 : 0;
    row.gross += Math.max(first, second);
    row.tare += Math.min(first, second);
    row.netto += Number(tx.berat_bersih_kg || 0);
    row.tarif += Number(tx.tarif || 0);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, "id"));
}

export default function RecapReport({ transactions, isAdmin, startDate, endDate, selectedWarehouse, warehouses }) {
  const [groupBy, setGroupBy] = useState("customer");
  const [direction, setDirection] = useState("");
  const [cancelled, setCancelled] = useState([]);
  const [cancelledError, setCancelledError] = useState("");

  useEffect(() => {
    if (!isAdmin) return;
    fetch(`${API_BASE_URL}/weighing/cancelled/`, {
      headers: { Authorization: `Token ${localStorage.getItem("user_token")}` },
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(setCancelled)
      .catch(() => setCancelledError("Daftar yang dihapus hanya bisa dimuat saat online."));
  }, [isAdmin]);

  const finished = transactions.filter(
    (tx) => tx.berat_tara_kg != null && (!direction || stockDirection(tx) === direction)
  );
  const rows = summarize(finished, GROUPS[groupBy][1]);
  const [total] = summarize(finished, () => "TOTAL");

  const warehouseName = warehouses.find((w) => String(w.id) === String(selectedWarehouse))?.name;
  const from = new Date(`${startDate}T00:00:00`);
  const to = new Date(`${endDate}T23:59:59`);
  const shownCancelled = cancelled.filter((c) => {
    const at = new Date(c.cancelled_at);
    return at >= from && at <= to && (!warehouseName || c.warehouse_name === warehouseName);
  });

  return (
    <>
      <section className="history-dashboard__controls">
        <label>
          Rekap per
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
            {Object.entries(GROUPS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>
          Status
          <select value={direction} onChange={(e) => setDirection(e.target.value)}>
            <option value="">Semua</option>
            <option value="in">Penerimaan (barang masuk)</option>
            <option value="out">Pengiriman (barang keluar)</option>
          </select>
        </label>
        <button
          type="button"
          className="btn-export"
          disabled={rows.length === 0}
          onClick={() => exportRecapToExcel({ label: GROUPS[groupBy][0], rows: [...rows, total], startDate, endDate })}
        >
          Ekspor ke Excel
        </button>
      </section>

      <section className="history-dashboard__table-container">
        <table className="history-table">
          <thead>
            <tr>
              <th>{GROUPS[groupBy][0]}</th>
              <th>Truk</th>
              <th>Timbang 1 kali</th>
              <th>Bruto</th>
              <th>Tara</th>
              <th>Berat Bersih</th>
              <th>Tarif Timbang</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={7} className="text-center text-muted">Belum ada timbangan selesai pada filter ini.</td></tr>
            ) : (
              [...rows, total].map((row, index) => (
                <tr key={index === rows.length ? "total" : row.name} className={index === rows.length ? "font-semibold" : undefined}>
                  <td>{row.name}</td>
                  <td>{row.count}</td>
                  <td>{row.single}</td>
                  <td>{formatKg(row.gross)}</td>
                  <td>{formatKg(row.tare)}</td>
                  <td>{formatKg(row.netto)}</td>
                  <td>{formatRupiah(row.tarif)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {isAdmin && (
        <section className="history-dashboard__table-container">
          <h3>Timbang 1 yang dihapus</h3>
          {cancelledError && <p className="error" role="status">{cancelledError}</p>}
          <table className="history-table">
            <thead>
              <tr>
                <th>Dihapus</th>
                <th>Nomor Polisi</th>
                <th>Berat</th>
                <th>Customer/Supplier</th>
                <th>Operator</th>
                <th>Dihapus oleh</th>
                <th>Alasan</th>
              </tr>
            </thead>
            <tbody>
              {shownCancelled.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-muted">Tidak ada data dihapus pada periode ini.</td></tr>
              ) : (
                shownCancelled.map((c) => (
                  <tr key={c.id}>
                    <td>{new Date(c.cancelled_at).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="font-semibold">{c.nomor_polisi}</td>
                    <td>{formatKg(c.berat_kg)}</td>
                    <td>{c.customer_supplier || "-"}</td>
                    <td>{c.operator || "-"}</td>
                    <td>{c.cancelled_by}</td>
                    <td>{c.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
