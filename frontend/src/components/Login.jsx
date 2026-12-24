"use client";

import { useState } from "react";
import { API_BASE_URL } from "../config/env";

export default function Login({ onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const API_BASE = API_BASE_URL;

  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username || !password) return;

    setError("");
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/login/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username, password }),
      });

      if (!res.ok) {
        if (res.status === 400) {
          throw new Error("Username atau password salah.");
        }
        throw new Error("Gagal terhubung ke server backend.");
      }

      const data = await res.json();
      // Simpan credentials ke localStorage
      localStorage.setItem("user_token", data.token);
      localStorage.setItem("user_info", JSON.stringify({
        username: data.username,
        roles: data.roles,
        user_id: data.user_id,
        warehouse_id: data.warehouse_id,
        warehouse_name: data.warehouse_name,
        weighing_scale_id: data.weighing_scale_id,
        weighing_scale_name: data.weighing_scale_name,
        weighing_scale: data.weighing_scale,
      }));

      // Trigger callback sukses
      onLoginSuccess(data.token, data);
    } catch (err) {
      setError(err instanceof TypeError
        ? "Tidak ada koneksi ke server. Masuk pertama kali perlu internet."
        : err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container">
      <div className="login-card">
        <div className="login-about">
          <h2>🚛 Jembatan Timbang</h2>
          <p>Aplikasi pencatatan timbangan truk dan muatan untuk pos timbang dan gudang.</p>
          <ul>
            <li>Membaca berat langsung dari alat timbang, lalu menghitung Berat Bersih dari Timbang 1 dan Timbang 2.</li>
            <li>Mencatat Barang Masuk dan Barang Keluar, lengkap dengan tiket dan kuitansi.</li>
            <li>Laporan serta arus kas per gudang.</li>
            <li>Timbangan tetap tersimpan saat internet putus dan terkirim otomatis saat tersambung lagi.</li>
          </ul>
        </div>

        <div className="login-panel">
        <div className="login-card__header">
          <h3>Masuk</h3>
          <p>Gunakan akun yang diberikan Admin</p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          {error && <div className="login-form__error">{error}</div>}

          <label className="login-form__label">
            Username
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Masukkan username"
              required
              disabled={loading}
            />
          </label>

          <label className="login-form__label">
            Password
            <div style={{ position: "relative" }}>
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                required
                disabled={loading}
                style={{ paddingRight: "45px" }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="btn-toggle-password"
              >
                {showPassword ? (
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                )}
              </button>
            </div>
          </label>

          <button type="submit" disabled={loading} className="login-form__submit">
            {loading ? "Menghubungkan..." : "Masuk"}
          </button>
        </form>
        </div>
      </div>
    </div>
  );
}
