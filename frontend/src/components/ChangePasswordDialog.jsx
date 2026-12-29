"use client";

import { useState } from "react";
import { API_BASE_URL } from "../config/env";

const MIN_LENGTH = 6;
const EMPTY = { old: "", next: "", repeat: "" };

export default function ChangePasswordDialog({ onClose }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  const field = (key) => ({
    type: show ? "text" : "password",
    value: form[key],
    onChange: (e) => setForm({ ...form, [key]: e.target.value }),
    required: true,
  });

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.next.length < MIN_LENGTH) return setError(`Password baru minimal ${MIN_LENGTH} karakter.`);
    if (form.next !== form.repeat) return setError("Ulangi password baru tidak sama.");
    if (!navigator.onLine) return setError("Password hanya bisa diubah saat online.");
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/change-password/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${localStorage.getItem("user_token")}`,
        },
        body: JSON.stringify({ old_password: form.old, new_password: form.next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Gagal mengubah password (HTTP ${res.status}).`);
      // Server membuat token baru; muat ulang supaya semua bagian memakainya.
      localStorage.setItem("user_token", data.token);
      setForm(EMPTY);
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const close = () => (done ? window.location.reload() : onClose());

  return (
    <div className="modal-overlay" style={{ zIndex: 1200 }} onKeyDown={(e) => e.key === "Escape" && close()}>
      <div className="modal-content password-dialog" role="dialog" aria-modal="true" aria-label="Ubah Password">
        <h3>Ubah Password</h3>
        {done ? (
          <>
            <p role="status">Password sudah diganti. Perangkat lain yang memakai akun ini harus masuk lagi.</p>
            <div className="modal-actions">
              <button type="button" className="btn-primary" autoFocus onClick={close}>Tutup</button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} className="modal-form">
            <label>
              Password lama
              <input autoFocus autoComplete="current-password" {...field("old")} />
            </label>
            <label>
              Password baru
              <input autoComplete="new-password" {...field("next")} />
            </label>
            <label>
              Ulangi password baru
              <input autoComplete="new-password" {...field("repeat")} />
            </label>
            <label className="password-dialog__show">
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
              Tampilkan password
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={close}>Batal</button>
              <button type="submit" className="btn-primary" disabled={busy}>{busy ? "Menyimpan..." : "Simpan"}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
