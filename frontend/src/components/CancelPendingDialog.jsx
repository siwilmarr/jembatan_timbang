"use client";

import { useState } from "react";
import { API_BASE_URL } from "../config/env";
import { db } from "../db/db";
import { formatKg } from "../utils/format";

// Hapus Timbang 1 yang belum selesai. Alasan wajib dan tercatat di server.
export default function CancelPendingDialog({ transaction, onClose, onCancelled }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    const local = await db.weighing_transactions.where("id").equals(transaction.id).first();
    if (!navigator.onLine) return setError("Hapus hanya bisa dilakukan saat online.");
    if (local?.sync_status === "pending" && !local.sync_error) {
      return setError("Data ini belum terkirim ke server. Sinkronkan dulu, lalu hapus.");
    }
    setBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/weighing/${transaction.id}/cancel/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${localStorage.getItem("user_token")}`,
        },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `Gagal menghapus (HTTP ${res.status}).`);
      }
      if (local) await db.weighing_transactions.delete(local.localId);
      onCancelled();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1200 }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-label="Hapus Timbang 1">
        <h3>Hapus Timbang 1</h3>
        <p className="text-muted">{transaction.nomor_polisi}, {formatKg(transaction.berat_kg)}</p>
        <form onSubmit={submit} className="modal-form">
          <label>
            Alasan dihapus
            <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={255} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Batal</button>
            <button type="submit" className="btn-danger" disabled={busy || !reason.trim()}>{busy ? "Menghapus..." : "Hapus"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
