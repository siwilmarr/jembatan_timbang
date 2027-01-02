"use client";

import { useEffect, useState } from "react";
import { db } from "../db/db";
import { fetchAllRows } from "../services/api";
import CashEntries, { localDate } from "./CashEntries";
import CashLedger from "./CashLedger";
import { buildCashLedger } from "../utils/cashLedger";
import { isDuplicateRow } from "../utils/stock";
import { addWeighMoney, summarizeByWarehouse } from "../utils/warehouseSummary";
import { API_BASE_URL } from "../config/env";
import { exportCashflowToExcel } from "../utils/exportExcel";
import { exportCashflowToPdf } from "../utils/exportPdf";
import { canManageCash, warehouseScope } from "../utils/access";
import { formatKg, formatNumber, formatRupiah } from "../utils/format";

const weighTotal = (row) => row.pembelian + row.pendapatan;
const RED = "#dc2626";
const GREEN = "#16a34a";
const shortRupiah = (value) =>
  value >= 1_000_000
    ? `${formatNumber(Math.round(value / 100_000) / 10)}jt`
    : value >= 1_000 ? `${formatNumber(Math.round(value / 1_000))}rb` : formatNumber(value);

export default function CashflowDashboard({ userRole, userWarehouse }) {
  const scope = warehouseScope(userRole, userWarehouse);
  const userToken = typeof window !== "undefined" ? localStorage.getItem("user_token") : "";

  // --- State Filter ---
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1); // awal bulan ini
    return localDate(d);
  });
  const [endDate, setEndDate] = useState(() => localDate());
  const [selectedWarehouse, setSelectedWarehouse] = useState(scope);
  const [warehouses, setWarehouses] = useState([]);

  // --- State Data ---
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [cashEntries, setCashEntries] = useState([]);
  const [cashUnavailable, setCashUnavailable] = useState(false);

  // --- Load warehouses ---
  useEffect(() => {
    if (!userToken) return;
    fetch(`${API_BASE_URL}/warehouses/`, {
      headers: { Authorization: `Token ${userToken}` },
    })
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setWarehouses(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, [userToken]);

  // Catatan kas hanya ada di server (tidak disimpan offline).
  const loadCashEntries = async () => {
    const params = new URLSearchParams({ date_gte: startDate, date_lte: endDate });
    if (selectedWarehouse) params.set("warehouse_id", selectedWarehouse);
    try {
      const res = await fetch(`${API_BASE_URL}/cash-entries/?${params}`, {
        headers: { Authorization: `Token ${userToken}` },
      });
      setCashUnavailable(!res.ok);
      setCashEntries(res.ok ? await res.json() : []);
    } catch {
      setCashUnavailable(true);
      setCashEntries([]);
    }
  };

  // --- Load data ---
  const loadData = async () => {
    setLoading(true);
    try {
      const parseDateSafely = (dateStr, isEnd) => {
        const parts = dateStr.split("-");
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        return isEnd
          ? new Date(year, month, day, 23, 59, 59, 999)
          : new Date(year, month, day, 0, 0, 0, 0);
      };

      const startMs = parseDateSafely(startDate, false).getTime();
      const endMs = parseDateSafely(endDate, true).getTime();

      // Ambil dari IndexedDB lokal
      const allLocal = await db.weighing_transactions.toArray();
      let rows = allLocal.filter((tx) => {
        const ms = new Date(tx.created_at_local).getTime();
        return ms >= startMs && ms <= endMs;
      });

      if (selectedWarehouse) {
        rows = rows.filter(
          (tx) => tx.warehouse_id == selectedWarehouse || tx.warehouse == selectedWarehouse
        );
      }

      // Jika online, sinkronkan dari server
      if (navigator.onLine && userToken) {
        const padZ = (n, len = 2) => String(n).padStart(len, "0");
        const toISO = (d) => {
          const off = -d.getTimezoneOffset();
          const sign = off >= 0 ? "+" : "-";
          const hh = padZ(Math.floor(Math.abs(off) / 60));
          const mm = padZ(Math.abs(off) % 60);
          return `${d.getFullYear()}-${padZ(d.getMonth() + 1)}-${padZ(d.getDate())}T${padZ(d.getHours())}:${padZ(d.getMinutes())}:${padZ(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}${sign}${hh}:${mm}`;
        };
        const startIso = toISO(parseDateSafely(startDate, false));
        const endIso = toISO(parseDateSafely(endDate, true));
        let url = `${API_BASE_URL}/weighing/?created_at_local_gte=${encodeURIComponent(startIso)}&created_at_local_lte=${encodeURIComponent(endIso)}`;
        if (selectedWarehouse) url += `&warehouse_id=${selectedWarehouse}`;

        const serverTxs = await fetchAllRows(url, userToken);
        if (serverTxs) {
          // Gabungkan: preferensikan data server
          const serverMap = new Map(serverTxs.map((tx) => [tx.id, tx]));
          const localIds = new Set(rows.map((tx) => tx.id));
          // Tambahkan data server yang belum ada di lokal
          for (const stx of serverTxs) {
            if (!localIds.has(stx.id)) rows.push(stx);
          }
          // Update data lokal dengan data server
          rows = rows.map((tx) => serverMap.has(tx.id) ? { ...tx, ...serverMap.get(tx.id) } : tx);
        }
      }

      // Hanya transaksi yang sudah selesai siklus (ada berat_bersih_kg)
      rows = rows.filter((tx) => tx.berat_bersih_kg != null && !isDuplicateRow(tx));

      setTransactions(rows);
      await loadCashEntries();
    } catch (e) {
      console.error("Gagal memuat data cashflow:", e);
      setCashUnavailable(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [startDate, endDate, selectedWarehouse]);

  // --- Hitung breakdown per Customer/Supplier ---
  const customerSummary = (() => {
    const map = {};
    for (const tx of transactions) {
      const key = tx.customer_supplier?.trim() || "(Tanpa Customer)";
      if (!map[key]) map[key] = { customer: key, count: 0, netto: 0, pembelian: 0, pendapatan: 0 };
      map[key].count += 1;
      map[key].netto += parseFloat(tx.berat_bersih_kg || 0);
      addWeighMoney(map[key], tx);
    }
    return Object.values(map).sort((a, b) => weighTotal(b) - weighTotal(a));
  })();

  // --- Hitung breakdown per Jenis Muatan ---
  const muatanSummary = (() => {
    const map = {};
    for (const tx of transactions) {
      const key = tx.jenis_muatan?.trim() || "(Tanpa Muatan)";
      if (!map[key]) map[key] = { muatan: key, count: 0, netto: 0, pembelian: 0, pendapatan: 0 };
      map[key].count += 1;
      map[key].netto += parseFloat(tx.berat_bersih_kg || 0);
      addWeighMoney(map[key], tx);
    }
    return Object.values(map).sort((a, b) => b.netto - a.netto);
  })();

  // --- Hitung ringkasan harian ---
  const dailySummary = (() => {
    const map = {};
    for (const tx of transactions) {
      const dateKey = new Date(tx.created_at_local).toLocaleDateString("id-ID", {
        year: "numeric", month: "2-digit", day: "2-digit",
      });
      if (!map[dateKey]) map[dateKey] = { date: dateKey, count: 0, netto: 0, pembelian: 0, pendapatan: 0, rawDate: new Date(tx.created_at_local) };
      map[dateKey].count += 1;
      map[dateKey].netto += parseFloat(tx.berat_bersih_kg || 0);
      addWeighMoney(map[dateKey], tx);
    }
    return Object.values(map).sort((a, b) => a.rawDate - b.rawDate);
  })();

  const grandTotal = {
    count: transactions.length,
    netto: transactions.reduce((s, tx) => s + parseFloat(tx.berat_bersih_kg || 0), 0),
    pembelian: dailySummary.reduce((s, d) => s + d.pembelian, 0),
    pendapatan: dailySummary.reduce((s, d) => s + d.pendapatan, 0),
    tanpaharga: transactions.filter((tx) => !tx.total_harga || Number(tx.total_harga) === 0).length,
  };

  const warehouseSummary = summarizeByWarehouse({ transactions, cashEntries, warehouses, selectedWarehouse });
  const ledger = buildCashLedger({ transactions, cashEntries, warehouses, selectedWarehouse });

  const totalOf = (field) => warehouseSummary.reduce((sum, row) => sum + row[field], 0);
  const cashIn = totalOf("masuk");
  const cashOut = totalOf("keluar");
  const transferIn = totalOf("transferMasuk");
  const transferOut = totalOf("transferKeluar");
  const balance = totalOf("saldo");

  const fmt = formatRupiah;
  const fmtKg = formatKg;

  return (
    <div className="history-dashboard history-dashboard--compact">
      {/* Header */}
      <header className="history-dashboard__header">
        <h2>Cashflow</h2>
        <p>Barang masuk dicatat sebagai pembelian (uang keluar), barang keluar sebagai pendapatan</p>
      </header>

      {/* Filter */}
      <section className="history-dashboard__filters">
        <label>
          Dari Tanggal
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label>
          Sampai Tanggal
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
        {!scope && (
          <label>
            Warehouse
            <select value={selectedWarehouse} onChange={(e) => setSelectedWarehouse(e.target.value)}>
              <option value="">-- Semua Warehouse --</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="btn-export"
          onClick={loadData}
          style={{ alignSelf: "flex-end", height: "36px" }}
        >
          Muat Ulang
        </button>
        <button
          type="button"
          className="btn-export"
          style={{ alignSelf: "flex-end", height: "36px", background: "linear-gradient(135deg,#16a34a,#15803d)", color: "#fff", border: "none" }}
          onClick={() => exportCashflowToExcel({ dailySummary, customerSummary, muatanSummary, grandTotal, cashEntries, warehouseSummary, ledger, cashUnavailable, startDate, endDate })}
        >
          Ekspor Excel
        </button>
        <button
          type="button"
          className="btn-export"
          style={{ alignSelf: "flex-end", height: "36px", background: "linear-gradient(135deg,#dc2626,#b91c1c)", color: "#fff", border: "none" }}
          onClick={() => exportCashflowToPdf({ dailySummary, customerSummary, muatanSummary, grandTotal, cashEntries, warehouseSummary, ledger, cashUnavailable, startDate, endDate })}
        >
          Ekspor PDF
        </button>
      </section>

      {/* Kartu Statistik */}
      <section className="history-dashboard__stats">
        <div className="stat-card">
          <span className="stat-card__title">Total Transaksi Selesai</span>
          <span className="stat-card__value">{grandTotal.count}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Total Berat Bersih</span>
          <span className="stat-card__value">{fmtKg(grandTotal.netto)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Pembelian (Barang Masuk)</span>
          <span className="stat-card__value" style={{ color: RED }}>{fmt(grandTotal.pembelian)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Pendapatan (Barang Keluar)</span>
          <span className="stat-card__value" style={{ color: "#16a34a" }}>{fmt(grandTotal.pendapatan)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Kas Masuk Lain</span>
          <span className="stat-card__value">{cashUnavailable ? "-" : fmt(cashIn)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Pengeluaran Lain</span>
          <span className="stat-card__value" style={{ color: "#dc2626" }}>{cashUnavailable ? "-" : fmt(cashOut)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Saldo Periode</span>
          <span className="stat-card__value" style={{ color: balance < 0 ? "#dc2626" : "#16a34a" }}>
            {cashUnavailable ? "-" : fmt(balance)}
          </span>
        </div>
        {selectedWarehouse && (
          <>
            <div className="stat-card">
              <span className="stat-card__title">Transfer Masuk</span>
              <span className="stat-card__value">{cashUnavailable ? "-" : fmt(transferIn)}</span>
            </div>
            <div className="stat-card">
              <span className="stat-card__title">Transfer Keluar</span>
              <span className="stat-card__value">{cashUnavailable ? "-" : fmt(transferOut)}</span>
            </div>
          </>
        )}
        {grandTotal.tanpaharga > 0 && (
          <div className="stat-card" style={{ background: "#fff7ed", borderColor: "#fdba74" }}>
            <span className="stat-card__title">Belum Ada Harga</span>
            <span className="stat-card__value" style={{ color: "#c2410c" }}>{grandTotal.tanpaharga} transaksi</span>
          </div>
        )}
      </section>

      {!loading && !cashUnavailable && warehouseSummary.length > 0 && (
        <section className="history-dashboard__table-container">
          <div className="cash-entries__header">
            <h3>Saldo per Gudang</h3>
          </div>
          <table className="history-table">
            <thead>
              <tr>
                <th>Gudang</th>
                <th>Pembelian</th>
                <th>Pendapatan</th>
                <th>Kas Masuk Lain</th>
                <th>Pengeluaran Lain</th>
                <th>Transfer Masuk</th>
                <th>Transfer Keluar</th>
                <th>Saldo Periode</th>
              </tr>
            </thead>
            <tbody>
              {warehouseSummary.map((row) => (
                <tr key={row.id}>
                  <td className="font-semibold">{row.name}</td>
                  <td>{fmt(row.pembelian)}</td>
                  <td>{fmt(row.pendapatan)}</td>
                  <td>{fmt(row.masuk)}</td>
                  <td>{fmt(row.keluar)}</td>
                  <td>{fmt(row.transferMasuk)}</td>
                  <td>{fmt(row.transferKeluar)}</td>
                  <td className="font-semibold" style={{ color: row.saldo < 0 ? "#dc2626" : "#16a34a" }}>{fmt(row.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <CashLedger rows={ledger} loading={loading} cashUnavailable={cashUnavailable} />

      <CashEntries
        entries={cashEntries}
        warehouses={warehouses}
        defaultWarehouse={selectedWarehouse}
        canManage={canManageCash(userRole)}
        scope={scope}
        token={userToken}
        loading={loading}
        unavailable={cashUnavailable}
        onChanged={loadCashEntries}
      />

      {/* Grafik Batang Harian */}
      {!loading && dailySummary.length > 0 && (
        <section className="history-dashboard__table-container" style={{ marginTop: "1.5rem" }}>
          <h3 style={{ padding: "1rem 1.5rem 0.5rem", margin: 0, fontSize: "1rem", fontWeight: 700, color: "#1e293b" }}>
            Grafik Uang Timbangan Per Hari
          </h3>
          <div style={{ padding: "0.4rem 0.7rem", overflowX: "auto" }}>
            {/* Label sumbu Y (opsional petunjuk) */}
            <p style={{ fontSize: "0.75rem", color: "#94a3b8", margin: "0 0 0.3rem 0" }}>
              <span style={{ color: RED, fontWeight: 600 }}>Merah: pembelian</span>, <span style={{ color: GREEN, fontWeight: 600 }}>hijau: pendapatan</span>. Arahkan kursor ke batang untuk melihat detail.
            </p>
            <div style={{ display: "flex", alignItems: "flex-end", gap: "8px", minHeight: "95px", paddingBottom: "0.5rem", borderBottom: "2px solid #e2e8f0" }}>
              {(() => {
                const highest = Math.max(...dailySummary.flatMap((d) => [d.pembelian, d.pendapatan]), 1);
                return dailySummary.map((day, idx) => {
                  return (
                    <div
                      key={idx}
                      title={`${day.date}\nPembelian: ${fmt(day.pembelian)}\nPendapatan: ${fmt(day.pendapatan)}\nTransaksi: ${day.count}\nBerat Bersih: ${fmtKg(day.netto)}`}
                      style={{
                        flex: "1 1 0",
                        minWidth: "56px",
                        maxWidth: "110px",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: "4px",
                        cursor: "default",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-end", gap: "2px", width: "100%" }}>
                        {[[day.pembelian, RED], [day.pendapatan, GREEN]].map(([value, color]) => (
                          <div key={color} style={{ flex: 1, textAlign: "center" }}>
                            <span style={{ fontSize: "0.65rem", color: "#475569", fontWeight: 600 }}>{value > 0 ? shortRupiah(value) : ""}</span>
                            {/* Tinggi paling banyak 70px, minimal 2px agar terlihat */}
                            <div style={{ height: `${Math.max((value / highest) * 70, 2)}px`, background: color, borderRadius: "3px 3px 0 0" }} />
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
            {/* Label tanggal di bawah */}
            <div style={{ display: "flex", gap: "8px", marginTop: "6px" }}>
              {dailySummary.map((day, idx) => (
                <div key={idx} style={{ flex: "1 1 0", minWidth: "56px", maxWidth: "110px", textAlign: "center" }}>
                  <span style={{ fontSize: "0.6rem", color: "#94a3b8", display: "block", lineHeight: 1.2 }}>
                    {/* tampilkan hanya dd/mm agar tidak terlalu panjang */}
                    {day.date.split("/").slice(0, 2).join("/")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Tabel Harian */}
      <section className="history-dashboard__table-container">
        <h3 style={{ padding: "1rem 1.5rem 0.5rem", margin: 0, fontSize: "1rem", fontWeight: 700, color: "#1e293b" }}>
          Rincian Per Hari
        </h3>
        {loading ? (
          <p style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>Memuat data...</p>
        ) : (
          <table className="history-table">
            <thead>
              <tr>
                <th>Tanggal</th>
                <th>Jumlah Transaksi</th>
                <th>Total Berat Bersih</th>
                <th>Pembelian</th>
                <th>Pendapatan</th>
                <th>Selisih</th>
              </tr>
            </thead>
            <tbody>
              {dailySummary.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-muted">
                    Tidak ada data transaksi selesai pada periode ini.
                  </td>
                </tr>
              ) : (
                <>
                  {dailySummary.map((day, idx) => (
                    <tr key={idx}>
                      <td className="font-semibold">{day.date}</td>
                      <td>{day.count} transaksi</td>
                      <td>{fmtKg(day.netto)}</td>
                      <td className="font-semibold" style={{ color: RED }}>{fmt(day.pembelian)}</td>
                      <td className="font-semibold" style={{ color: GREEN }}>{fmt(day.pendapatan)}</td>
                      <td>{fmt(day.pendapatan - day.pembelian)}</td>
                    </tr>
                  ))}
                  {/* Baris Total */}
                  <tr style={{ background: "#f8fafc", fontWeight: 700, borderTop: "2px solid #e2e8f0" }}>
                    <td>TOTAL PERIODE</td>
                    <td>{grandTotal.count} transaksi</td>
                    <td>{fmtKg(grandTotal.netto)}</td>
                    <td style={{ color: RED }}>{fmt(grandTotal.pembelian)}</td>
                    <td style={{ color: GREEN }}>{fmt(grandTotal.pendapatan)}</td>
                    <td>{fmt(grandTotal.pendapatan - grandTotal.pembelian)}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        )}
      </section>

      {/* Tabel Breakdown per Customer/Supplier */}
      <section className="history-dashboard__table-container" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ padding: "1rem 1.5rem 0.5rem", margin: 0, fontSize: "1rem", fontWeight: 700, color: "#1e293b" }}>
          Uang Timbangan per Customer / Supplier
        </h3>
        {loading ? (
          <p style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>Memuat data...</p>
        ) : (
          <table className="history-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Customer / Supplier</th>
                <th>Jumlah Transaksi</th>
                <th>Total Berat Bersih</th>
                <th>Pembelian</th>
                <th>Pendapatan</th>
                <th>Proporsi Nilai</th>
              </tr>
            </thead>
            <tbody>
              {customerSummary.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-muted">
                    Tidak ada data pada periode ini.
                  </td>
                </tr>
              ) : (
                customerSummary.map((item, idx) => {
                  const pct = weighTotal(grandTotal) > 0
                    ? Math.round((weighTotal(item) / weighTotal(grandTotal)) * 1000) / 10
                    : 0;
                  return (
                    <tr key={idx}>
                      <td style={{ color: "#94a3b8", fontWeight: 600 }}>{idx + 1}</td>
                      <td className="font-semibold">{item.customer}</td>
                      <td>{item.count} transaksi</td>
                      <td>{fmtKg(item.netto)}</td>
                      <td style={{ color: RED }}>{fmt(item.pembelian)}</td>
                      <td style={{ color: GREEN }}>{fmt(item.pendapatan)}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div style={{ flex: 1, height: "8px", background: "#e2e8f0", borderRadius: "999px", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${pct}%`, background: "#2563eb", borderRadius: "999px" }} />
                          </div>
                          <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#475569", minWidth: "40px" }}>{formatNumber(pct)}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </section>

      {/* Tabel Breakdown per Jenis Muatan */}
      <section className="history-dashboard__table-container" style={{ marginTop: "1.5rem" }}>
        <h3 style={{ padding: "1rem 1.5rem 0.5rem", margin: 0, fontSize: "1rem", fontWeight: 700, color: "#1e293b" }}>
          Uang Timbangan per Jenis Muatan
        </h3>
        {loading ? (
          <p style={{ padding: "2rem", textAlign: "center", color: "#64748b" }}>Memuat data...</p>
        ) : (
          <table className="history-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Jenis Muatan</th>
                <th>Jumlah Transaksi</th>
                <th>Total Berat Bersih</th>
                <th>Pembelian</th>
                <th>Pendapatan</th>
                <th>Proporsi Berat Bersih</th>
              </tr>
            </thead>
            <tbody>
              {muatanSummary.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-muted">
                    Tidak ada data pada periode ini.
                  </td>
                </tr>
              ) : (
                muatanSummary.map((item, idx) => {
                  const grandNetto = muatanSummary.reduce((s, m) => s + m.netto, 0);
                  const pct = grandNetto > 0
                    ? Math.round((item.netto / grandNetto) * 1000) / 10
                    : 0;
                  return (
                    <tr key={idx}>
                      <td style={{ color: "#94a3b8", fontWeight: 600 }}>{idx + 1}</td>
                      <td className="font-semibold">{item.muatan}</td>
                      <td>{item.count} transaksi</td>
                      <td className="font-semibold">{fmtKg(item.netto)}</td>
                      <td style={{ color: RED }}>{fmt(item.pembelian)}</td>
                      <td style={{ color: GREEN }}>{fmt(item.pendapatan)}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <div style={{ flex: 1, height: "8px", background: "#e2e8f0", borderRadius: "999px", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${pct}%`, background: "#2563eb", borderRadius: "999px" }} />
                          </div>
                          <span style={{ fontSize: "0.8rem", fontWeight: 600, color: "#475569", minWidth: "40px" }}>{formatNumber(pct)}%</span>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
