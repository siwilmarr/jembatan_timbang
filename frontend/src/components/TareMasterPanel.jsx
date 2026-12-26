"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "../config/env";
import { formatKg } from "../utils/format";

const EMPTY = { id: null, nomor_polisi: "", tara_kg: "", unit: "" };

export default function TareMasterPanel() {
  const [rows, setRows] = useState([]);
  const [units, setUnits] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState({ type: "", text: "Memuat data..." });

  const request = async (path, options = {}) => {
    const res = await fetch(`${API_BASE_URL}/${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Token ${localStorage.getItem("user_token")}`,
      },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.nomor_polisi?.[0] || data.tara_kg?.[0] || data.detail || "Permintaan gagal.");
    }
    return res.status === 204 ? null : res.json();
  };

  const load = async () => {
    try {
      const [tares, unitList] = await Promise.all([request("tare-masters/"), request("units/")]);
      setRows(tares);
      setUnits(unitList);
      setMessage({ type: "", text: "" });
    } catch (err) {
      setMessage({ type: "error", text: `Gagal memuat master tara: ${err.message}` });
    }
  };

  useEffect(() => {
    load();
  }, []);

  const run = async (action, done) => {
    try {
      await action();
      await load();
      setMessage({ type: "success", text: done });
    } catch (err) {
      setMessage({ type: "error", text: err.message });
    }
  };

  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      await request(form.id ? `tare-masters/${form.id}/` : "tare-masters/", {
        method: form.id ? "PUT" : "POST",
        body: JSON.stringify(form),
      });
      setForm(EMPTY);
    }, "Master tara disimpan.");
  };

  const remove = (row) => {
    if (!confirm(`Hapus tara ${row.nomor_polisi}?`)) return;
    run(() => request(`tare-masters/${row.id}/`, { method: "DELETE" }), "Master tara dihapus.");
  };

  const shown = rows.filter((r) => r.nomor_polisi.includes(search.trim().toUpperCase()));

  return (
    <div className="admin-split">
      <form onSubmit={submit} className="weighing-form admin-card">
        <h3>{form.id ? "Edit Tara" : "Tambah Tara Kendaraan"}</h3>
        <label>
          Nomor Polisi
          <input value={form.nomor_polisi} onChange={(e) => setForm({ ...form, nomor_polisi: e.target.value.toUpperCase() })} required maxLength={20} />
        </label>
        <label>
          Berat Kosong (kg)
          <input type="number" min="1" step="any" value={form.tara_kg} onChange={(e) => setForm({ ...form, tara_kg: e.target.value })} required />
        </label>
        <label>
          Unit Kendaraan
          <select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            <option value="">-- Tanpa unit --</option>
            {units.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
          </select>
        </label>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
          <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
          {form.id && <button type="button" className="btn-secondary" onClick={() => setForm(EMPTY)}>Batal</button>}
        </div>
        {message.text && <p className={message.type === "error" ? "error" : "text-muted"} role="status">{message.text}</p>}
      </form>

      <div className="history-dashboard__table-container">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nomor polisi" aria-label="Cari nomor polisi" />
        <table className="history-table">
          <thead>
            <tr>
              <th>Nomor Polisi</th>
              <th>Tara</th>
              <th>Unit</th>
              <th>Diubah</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={5} className="text-center text-muted" style={{ padding: "2rem" }}>Belum ada data tara.</td></tr>
            ) : (
              shown.map((row) => (
                <tr key={row.id}>
                  <td className="font-semibold">{row.nomor_polisi}</td>
                  <td>{formatKg(row.tara_kg)}</td>
                  <td>{row.unit || "-"}</td>
                  <td className="text-muted">{new Date(row.updated_at).toLocaleDateString("id-ID")} {row.updated_by}</td>
                  <td>
                    <div className="table-actions">
                      <button type="button" className="btn-table-edit" onClick={() => setForm({ id: row.id, nomor_polisi: row.nomor_polisi, tara_kg: Number(row.tara_kg), unit: row.unit })}>Edit</button>
                      <button type="button" className="btn-table-delete" onClick={() => remove(row)}>Hapus</button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
