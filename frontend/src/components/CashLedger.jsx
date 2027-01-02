"use client";

import { useState } from "react";
import { sumLedger } from "../utils/cashLedger";
import { formatRupiah } from "../utils/format";

const FIRST_ROWS = 50;
const money = (value) => (value ? formatRupiah(value) : "-");

/** Riwayat tiap uang masuk dan keluar, terbaru di atas. rows: hasil buildCashLedger. */
export default function CashLedger({ rows, loading, cashUnavailable }) {
  const [filter, setFilter] = useState("");
  const [showAll, setShowAll] = useState(false);

  const matching = rows.filter((row) => !filter || row[filter] > 0).reverse();
  const visible = showAll ? matching : matching.slice(0, FIRST_ROWS);
  const total = sumLedger(matching);

  return (
    <section className="history-dashboard__table-container cash-ledger">
      <div className="cash-entries__header">
        <h3>Riwayat Uang Masuk &amp; Keluar</h3>
        <select aria-label="Saring riwayat uang" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">Semua</option>
          <option value="masuk">Uang masuk</option>
          <option value="keluar">Uang keluar</option>
        </select>
      </div>
      <p className="cash-ledger__note">
        {cashUnavailable
          ? "Catatan kas belum termuat, jadi hanya uang timbangan yang tampil dan saldo tidak dihitung."
          : "Saldo dihitung dari 0 pada awal periode. Catatan kas tidak punya jam, jadi dihitung di awal harinya."}
      </p>

      {loading ? (
        <p className="cash-entries__empty">Memuat data...</p>
      ) : (
        <table className="history-table">
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Sumber</th>
              <th>Keterangan</th>
              <th>Gudang</th>
              <th>Uang Masuk</th>
              <th>Uang Keluar</th>
              <th>Saldo</th>
            </tr>
          </thead>
          <tbody>
            {matching.length === 0 ? (
              <tr>
                <td colSpan={7} className="text-center text-muted">Belum ada uang masuk atau keluar pada periode ini.</td>
              </tr>
            ) : (
              <>
                <tr className="cash-ledger__total">
                  <td colSpan={4}>TOTAL ({matching.length} catatan)</td>
                  <td className="cash-ledger__in">{formatRupiah(total.masuk)}</td>
                  <td className="cash-ledger__out">{formatRupiah(total.keluar)}</td>
                  <td>{cashUnavailable || filter ? "-" : formatRupiah(total.masuk - total.keluar)}</td>
                </tr>
                {visible.map((row) => (
                  <tr key={row.key}>
                    <td>{row.tanggal.split("-").reverse().join("/")} {row.jam}</td>
                    <td>
                      <span className={`badge ${row.masuk ? "badge--success" : "badge--danger"}`}>{row.sumber}</span>
                    </td>
                    <td className="cash-ledger__detail">{row.keterangan || "-"}</td>
                    <td>{row.gudang}</td>
                    <td className="cash-ledger__in">{money(row.masuk)}</td>
                    <td className="cash-ledger__out">{money(row.keluar)}</td>
                    <td className="font-semibold">{cashUnavailable ? "-" : formatRupiah(row.saldo)}</td>
                  </tr>
                ))}
              </>
            )}
          </tbody>
        </table>
      )}

      {!loading && matching.length > FIRST_ROWS && (
        <div className="cash-ledger__more">
          <button type="button" className="btn-export" onClick={() => setShowAll(!showAll)}>
            {showAll ? `Tampilkan ${FIRST_ROWS} terbaru` : `Tampilkan semua (${matching.length})`}
          </button>
        </div>
      )}
    </section>
  );
}
