"use client";

import { useState } from "react";
import { API_BASE_URL } from "../config/env";
import { formatNumber, formatRupiah } from "../utils/format";

export const ENTRY_TYPES = { in: "Pemasukan", out: "Pengeluaran", transfer: "Transfer" };
const TYPE_BADGES = { in: "badge--success", out: "badge--danger", transfer: "badge--info" };
export const warehouseLabel = (entry) =>
  entry.entry_type === "transfer"
    ? `${entry.warehouse_name || "-"} → ${entry.to_warehouse_name || "-"}`
    : entry.warehouse_name || "-";
const CATEGORY_SUGGESTIONS = ["Solar", "Upah Bongkar Muat", "Uang Makan", "Perbaikan", "ATK", "Listrik", "Kas Masuk"];

export const localDate = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const emptyForm = (warehouse) => ({
  id: null,
  date: localDate(),
  entry_type: "out",
  category: "",
  description: "",
  amount: "",
  warehouse: warehouse || "",
  to_warehouse: "",
});


/** Daftar kas manual. canManage: boleh tambah, ubah, hapus; scope: terbatas pada gudang ini. */
export default function CashEntries({ entries, warehouses, defaultWarehouse, canManage, scope, token, loading, unavailable, onChanged }) {
  const [form, setForm] = useState(null); // null = modal tertutup
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const columns = canManage ? 7 : 6;
  // Transfer masuk milik gudang pengirim, jadi hanya bisa diubah dari sana.
  const isOwn = (entry) => !scope || String(entry.warehouse) === scope;
  const sourceWarehouses = scope ? warehouses.filter((w) => String(w.id) === scope) : warehouses;

  const setField = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const setType = (e) => {
    const entry_type = e.target.value;
    const category = form.category === "Transfer antar gudang" ? "" : form.category;
    setForm({ ...form, entry_type, category });
  };

  const openForm = (entry) => {
    setError("");
    setForm(
      entry
        ? { ...entry, amount: String(Math.round(Number(entry.amount))), warehouse: entry.warehouse || "", to_warehouse: entry.to_warehouse || "" }
        : emptyForm(defaultWarehouse)
    );
  };

  const send = async (url, method, body) => {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Token ${token}` },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.detail || Object.values(data).flat().join(" ") || `Gagal (HTTP ${res.status}).`);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { id, warehouse_name, to_warehouse_name, created_by, ...data } = form;
      const isTransfer = data.entry_type === "transfer";
      const url = id ? `${API_BASE_URL}/cash-entries/${id}/` : `${API_BASE_URL}/cash-entries/`;
      await send(url, id ? "PATCH" : "POST", {
        ...data,
        category: isTransfer ? "Transfer antar gudang" : data.category,
        warehouse: data.warehouse || null,
        to_warehouse: isTransfer ? data.to_warehouse || null : null,
      });
      setForm(null);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (entry) => {
    if (!confirm(`Hapus ${ENTRY_TYPES[entry.entry_type].toLowerCase()} "${entry.category}" ${formatRupiah(entry.amount)}?`)) return;
    try {
      await send(`${API_BASE_URL}/cash-entries/${entry.id}/`, "DELETE");
      onChanged();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <section className="history-dashboard__table-container">
      <div className="cash-entries__header">
        <h3>Kas Masuk &amp; Keluar</h3>
        {canManage && (
          <button type="button" onClick={() => openForm(null)} disabled={unavailable}>
            + Tambah Catatan
          </button>
        )}
      </div>

      {unavailable ? (
        <p className="cash-entries__empty">Catatan kas butuh koneksi ke server. Sambungkan internet lalu klik Muat Ulang.</p>
      ) : loading ? (
        <p className="cash-entries__empty">Memuat data...</p>
      ) : (
        <table className="history-table">
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Jenis</th>
              <th>Kategori</th>
              <th>Catatan</th>
              <th>Gudang</th>
              <th>Jumlah</th>
              {canManage && <th>Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={columns} className="text-center text-muted">Belum ada catatan kas pada periode ini.</td>
              </tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.date.split("-").reverse().join("/")}</td>
                  <td>
                    <span className={`badge ${TYPE_BADGES[entry.entry_type]}`}>
                      {ENTRY_TYPES[entry.entry_type]}
                    </span>
                  </td>
                  <td className="font-semibold">{entry.category}</td>
                  <td>{entry.description || "-"}</td>
                  <td>{warehouseLabel(entry)}</td>
                  <td className="font-semibold">{formatRupiah(entry.amount)}</td>
                  {canManage && (
                    <td>
                      {isOwn(entry) ? (
                        <div className="table-actions">
                          <button type="button" className="btn-table-edit" onClick={() => openForm(entry)}>Ubah</button>
                          <button type="button" className="btn-table-delete" onClick={() => handleDelete(entry)}>Hapus</button>
                        </div>
                      ) : "-"}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      )}

      {form && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>{form.id ? "Ubah Catatan Kas" : "Tambah Catatan Kas"}</h3>
            <form onSubmit={handleSubmit} className="modal-form">
              {error && <div className="serial-alert" role="alert">{error}</div>}
              <label>
                Tanggal
                <input type="date" value={form.date} onChange={setField("date")} required />
              </label>
              <fieldset className="segmented">
                <legend>Jenis</legend>
                {[["in", "Masuk"], ["out", "Keluar"], ["transfer", "Transfer"]].map(([value, label]) => (
                  <label key={value} className={`segmented__item segmented__item--${value}`}>
                    <input type="radio" name="entry_type" value={value} checked={form.entry_type === value} onChange={setType} />
                    {label}
                  </label>
                ))}
              </fieldset>
              <label>
                {form.entry_type === "transfer" ? "Dari Gudang" : "Gudang"}
                <select value={form.warehouse} onChange={setField("warehouse")} required>
                  <option value="">-- Pilih Gudang --</option>
                  {sourceWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              {form.entry_type === "transfer" && (
                <label>
                  Ke Gudang
                  <select value={form.to_warehouse} onChange={setField("to_warehouse")} required>
                    <option value="">-- Pilih Gudang Tujuan --</option>
                    {warehouses
                      .filter((w) => String(w.id) !== String(form.warehouse))
                      .map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </label>
              )}
              {form.entry_type !== "transfer" && (
                <label>
                  Kategori
                  <input list="cash-categories" value={form.category} onChange={setField("category")} maxLength={100} required />
                  <datalist id="cash-categories">
                    {CATEGORY_SUGGESTIONS.map((name) => <option key={name} value={name} />)}
                  </datalist>
                </label>
              )}
              <label>
                Jumlah (Rp)
                <input
                  inputMode="numeric"
                  value={form.amount ? formatNumber(form.amount) : ""}
                  onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/\D/g, "") })}
                  required
                />
              </label>
              <label className="cash-note">
                Catatan
                <textarea rows={3} value={form.description} onChange={setField("description")} maxLength={255} />
              </label>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setForm(null)}>Batal</button>
                <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
