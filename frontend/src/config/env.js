/**
 * Konfigurasi environment yang aman untuk SSR dan CSR.
 * Menggantikan import.meta.env (Vite) dengan process.env (Next.js).
 */
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8000/api";

export const DEVICE_API_TOKEN =
  process.env.NEXT_PUBLIC_DEVICE_API_TOKEN || "";

// Mode demo (berat dari simulator) harus diaktifkan secara eksplisit, supaya
// env yang lupa diisi tidak pernah menyimpan berat palsu sebagai transaksi.
export const APP_MODE =
  process.env.NEXT_PUBLIC_APP_MODE || "production";
