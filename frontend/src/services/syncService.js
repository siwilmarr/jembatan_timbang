import { getPendingTransactions, markAsSynced, setSyncError } from "../db/db";

import { API_BASE_URL, DEVICE_API_TOKEN } from "../config/env";

const API_BASE = API_BASE_URL;
const API_TOKEN = DEVICE_API_TOKEN;

// ADDED: mutex sederhana untuk cegah beberapa sync berjalan bersamaan.
// syncPendingTransactions() bisa dipicu dari banyak sumber di saat yang
// hampir bersamaan (interval polling, event 'online', tombol manual
// "Sinkronkan Sekarang"). Tanpa lock ini, dua request bisa membaca
// `pending` yang sama sebelum salah satunya sempat markAsSynced,
// menyebabkan data terkirim dobel ke server (dan boros bandwidth/kuota).
let isSyncing = false;

export async function syncPendingTransactions() {
  if (isSyncing) {
    return { synced: 0, skipped: true, reason: "already_syncing" };
  }
  isSyncing = true;

  try {
    return await runSync();
  } finally {
    isSyncing = false;
  }
}

// Ubah error DRF ({field: [pesan]}) jadi satu kalimat untuk operator.
function readableError(errors) {
  return Object.entries(errors || {})
    .map(([field, messages]) => {
      const text = [].concat(messages).join(" ");
      return field === "non_field_errors" || field === "server" ? text : `${field}: ${text}`;
    })
    .join(" ") || "Ditolak server.";
}

async function runSync() {
  if (!navigator.onLine) return { synced: 0, skipped: true };

  const userToken = localStorage.getItem("user_token");
  if (!userToken) {
    return { synced: 0, skipped: true, reason: "not_logged_in" };
  }

  const pending = await getPendingTransactions();
  if (pending.length === 0) return { synced: 0, skipped: false };

  const payload = pending.map(({ localId, sync_error, ...rest }) => rest);

  const res = await fetch(`${API_BASE}/weighing/sync/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Token ${userToken}`,
    },
    body: JSON.stringify(payload),
    // Sinyal lapangan bisa menggantung tanpa error; tanpa batas waktu,
    // kunci isSyncing tidak pernah lepas dan sinkron berhenti.
    signal: AbortSignal.timeout(60000),
  });

  if (!res.ok) throw new Error(`Sync gagal: ${res.status}`);

  const result = await res.json();

  // FIXED: sebelumnya SEMUA `pending` langsung ditandai synced setelah
  // response 200 OK, dengan asumsi all-or-nothing. Sekarang backend bisa
  // sync SEBAGIAN saja (lihat views.py) — jadi cuma tandai localId yang
  // ID-nya benar-benar muncul di `result.synced`. Yang gagal TETAP
  // berstatus "pending" di IndexedDB supaya dicoba lagi di siklus
  // berikutnya, tanpa memblokir yang lain.
  const syncedIds = new Set((result.synced || []).map((tx) => tx.id));
  const localsToMark = pending.filter((tx) => syncedIds.has(tx.id));

  await Promise.all(localsToMark.map((tx) => markAsSynced(tx)));

  // Simpan alasan penolakan supaya bisa ditampilkan di layar timbang.
  const errorsById = new Map((result.failed || []).map((item) => [item.id, item.errors]));
  await Promise.all(
    pending
      .filter((tx) => errorsById.has(tx.id))
      .map((tx) => setSyncError(tx.localId, readableError(errorsById.get(tx.id))))
  );

  if (result.failed && result.failed.length > 0) {
    // Data ini akan TERUS gagal setiap 15 detik sampai diperbaiki manual
    // (mis. field wajib kosong) — layak ditampilkan ke UI, bukan cuma console.
    console.error("Sebagian data gagal sync (butuh pengecekan manual):", result.failed);
  }

  return {
    synced: localsToMark.length,
    failed: result.failed_count || 0,
    skipped: false,
  };
}

/**
 * Dipanggil dari App.jsx: polling ringan + listener saat koneksi kembali online.
 * (Alternatif lebih canggih: background sync via Service Worker/Workbox.)
 */
export function startAutoSync(intervalMs = 15000) {
  const timer = setInterval(() => {
    syncPendingTransactions().catch(console.error);
  }, intervalMs);

  const handleOnline = () => {
    syncPendingTransactions().catch(console.error);
  };
  window.addEventListener("online", handleOnline);
  handleOnline(); // kirim sisa data begitu aplikasi dibuka

  return () => {
    clearInterval(timer);
    window.removeEventListener("online", handleOnline);
  };
}