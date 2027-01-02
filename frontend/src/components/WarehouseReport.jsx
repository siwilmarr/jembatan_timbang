"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "../config/env";
import { exportWarehouseToExcel } from "../utils/exportExcel";
import { exportWarehouseToPdf } from "../utils/exportPdf";
import { summarizeByCargo, summarizeByWarehouse } from "../utils/warehouseSummary";
import { formatKg, formatNumber, formatRupiah } from "../utils/format";

/** Laporan per gudang. Kolom kas hanya untuk yang punya akses cashflow. */
export default function WarehouseReport({ transactions, warehouses, selectedWarehouse, startDate, endDate, canViewCash, token }) {
  const [cashEntries, setCashEntries] = useState([]);
  const [cashState, setCashState] = useState(canViewCash ? "loading" : "hidden");

  useEffect(() => {
    if (!canViewCash) return;
    let active = true;
    const params = new URLSearchParams({ date_gte: startDate, date_lte: endDate });
    if (selectedWarehouse) params.set("warehouse_id", selectedWarehouse);
    setCashState("loading");
    fetch(`${API_BASE_URL}/cash-entries/?${params}`, { headers: { Authorization: `Token ${token}` } })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.status))))
      .then((data) => {
        if (!active) return;
        setCashEntries(data);
        setCashState("ready");
      })
      .catch(() => {
        if (!active) return;
        setCashEntries([]);
        setCashState("error");
      });
    return () => {
      active = false;
    };
  }, [canViewCash, startDate, endDate, selectedWarehouse, token]);

  // Stok dihitung server karena butuh seluruh riwayat untuk stok awal.
  const [stockRows, setStockRows] = useState([]);
  const [stockState, setStockState] = useState("loading");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ date_gte: startDate, date_lte: endDate });
    if (selectedWarehouse) params.set("warehouse_id", selectedWarehouse);
    setStockState("loading");
    fetch(`${API_BASE_URL}/weighing/stock/?${params}`, { headers: { Authorization: `Token ${token}` } })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(res.status))))
      .then((data) => {
        if (!active) return;
        setStockRows(data);
        setStockState("ready");
      })
      .catch(() => {
        if (!active) return;
        setStockRows([]);
        setStockState("error");
      });
    return () => {
      active = false;
    };
  }, [startDate, endDate, selectedWarehouse, token]);

  const showCash = cashState === "ready";
  const rows = summarizeByWarehouse({ transactions, cashEntries, warehouses, selectedWarehouse });
  const cargoRows = summarizeByCargo(transactions);
  const report = { rows, cargoRows, stockRows, showCash, startDate, endDate };

  const columns = [
    ["timbangan", "Timbangan", formatNumber],
    ["selesai", "Selesai", formatNumber],
    ["netto", "Berat Bersih", formatKg],
    ["pembelian", "Pembelian", formatRupiah],
    ["pendapatan", "Pendapatan", formatRupiah],
    ...(showCash
      ? [
          ["masuk", "Kas Masuk Lain", formatRupiah],
          ["keluar", "Pengeluaran Lain", formatRupiah],
          ["transferMasuk", "Transfer Masuk", formatRupiah],
          ["transferKeluar", "Transfer Keluar", formatRupiah],
          ["saldo", "Saldo Periode", formatRupiah],
        ]
      : []),
  ];

  return (
    <>
      {cashState === "error" && (
        <div className="serial-alert" role="alert">Data kas gagal dimuat, jadi laporan hanya berisi timbangan.</div>
      )}
      <section className="history-dashboard__table-container">
        <div className="cash-entries__header">
          <h3>Rekap per Gudang</h3>
          <div className="report-actions">
            <button type="button" className="btn-export" disabled={cashState === "loading" || stockState === "loading"} onClick={() => exportWarehouseToExcel(report)}>
              Excel
            </button>
            <button type="button" className="btn-export-pdf" disabled={cashState === "loading" || stockState === "loading"} onClick={() => exportWarehouseToPdf(report)}>
              PDF
            </button>
          </div>
        </div>
        <table className="history-table">
          <thead>
            <tr>
              <th>Gudang</th>
              {columns.map(([key, label]) => <th key={key}>{label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="text-center text-muted">Tidak ada data pada periode ini.</td>
              </tr>
            ) : (
              <>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-semibold">{row.name}</td>
                    {columns.map(([key, , format]) => <td key={key}>{format(row[key])}</td>)}
                  </tr>
                ))}
                <tr className="report-total">
                  <td>TOTAL</td>
                  {columns.map(([key, , format]) => (
                    <td key={key}>{format(rows.reduce((sum, row) => sum + row[key], 0))}</td>
                  ))}
                </tr>
              </>
            )}
          </tbody>
        </table>
      </section>

      <section className="history-dashboard__table-container">
        <div className="cash-entries__header">
          <h3>Barang Masuk &amp; Keluar per Gudang</h3>
        </div>
        <table className="history-table">
          <thead>
            <tr>
              <th>Gudang</th>
              <th>Jenis Muatan</th>
              <th>Transaksi</th>
              <th>Stok Awal</th>
              <th>Barang Masuk</th>
              <th>Barang Keluar</th>
              <th>Stok Akhir</th>
            </tr>
          </thead>
          <tbody>
            {stockRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center text-muted">
                  {stockState === "loading" ? "Memuat stok..." : stockState === "error" ? "Data stok butuh koneksi ke server." : "Belum ada pergerakan stok."}
                </td>
              </tr>
            ) : (
              stockRows.map((row) => (
                <tr key={`${row.warehouse_id}-${row.muatan}`}>
                  <td className="font-semibold">{row.gudang}</td>
                  <td>{row.muatan}</td>
                  <td>{formatNumber(row.transaksi)}</td>
                  <td>{formatKg(row.stok_awal)}</td>
                  <td>{formatKg(row.masuk)}</td>
                  <td>{formatKg(row.keluar)}</td>
                  <td className="font-semibold" style={{ color: Number(row.stok_akhir) < 0 ? "#dc2626" : undefined }}>{formatKg(row.stok_akhir)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      <section className="history-dashboard__table-container">
        <div className="cash-entries__header">
          <h3>Rincian Muatan per Gudang</h3>
        </div>
        <table className="history-table">
          <thead>
            <tr>
              <th>Gudang</th>
              <th>Jenis Muatan</th>
              <th>Transaksi Selesai</th>
              <th>Berat Bersih</th>
              <th>Pembelian</th>
              <th>Pendapatan</th>
            </tr>
          </thead>
          <tbody>
            {cargoRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center text-muted">Belum ada timbangan selesai pada periode ini.</td>
              </tr>
            ) : (
              cargoRows.map((row) => (
                <tr key={`${row.gudang}-${row.muatan}`}>
                  <td className="font-semibold">{row.gudang}</td>
                  <td>{row.muatan}</td>
                  <td>{row.count}</td>
                  <td>{formatKg(row.netto)}</td>
                  <td>{formatRupiah(row.pembelian)}</td>
                  <td>{formatRupiah(row.pendapatan)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </>
  );
}
