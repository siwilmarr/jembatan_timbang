"use client";

import { useEffect, useRef, useState } from "react";
import { shouldAutoConnect, useSerial } from "../hooks/useSerial";
import { cacheSyncedTransactionLocally, db, discardLocalTransaction, getPendingTransactions } from "../db/db";
import { syncPendingTransactions } from "../services/syncService";
import CancelPendingDialog from "./CancelPendingDialog";
import { APP_MODE, API_BASE_URL } from "../config/env";
import WeighingForm from "./WeighingForm";
import SyncStatus from "./SyncStatus";
import SettingsPanel, { loadSerialConfig } from "./Settingspanel";
import DebugPanel from "./DebugPanel";
import TesRs from "./TesRs";
import { formatKg } from "../utils/format";
import { canWeighManual, inScope, warehouseScope } from "../utils/access";
import { loadUiPrefs, onUiPrefsChange } from "../utils/uiPrefs";

// Alat timbang pilihan terakhir, supaya tidak hilang saat halaman dimuat ulang.
const SELECTED_SCALE_KEY = "jembatan_timbang_alat_dipilih";

const isOpenCycle = (tx) =>
  tx.jenis_timbang === "gross" &&
  tx.berat_tara_kg == null &&
  tx.berat_bersih_kg == null &&
  tx.pasangan == null;

export default function Dashboard({ userRole, operatorUsername, userWarehouse, assignedScale }) {
  const {
    connect,
    connectSimulated,
    disconnect,
    testConnection,
    isConnected,
    weight,
    isStable,
    error,
    portBusy,
    zero,
    tare,
    clearTare,
    tareWeight,
    netWeight,
    debugLog,
    clearDebugLog,
  } = useSerial();

  const [uiPrefs, setUiPrefs] = useState(loadUiPrefs);
  useEffect(() => onUiPrefsChange(() => setUiPrefs(loadUiPrefs())), []);
  const [showTesRs, setShowTesRs] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [rejected, setRejected] = useState([]);
  const [serialConfig, setSerialConfig] = useState(loadSerialConfig());
  const [lockedWeight, setLockedWeight] = useState(null);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [lastSaved, setLastSaved] = useState(null);
  const [pendingSecondWeigh, setPendingSecondWeigh] = useState([]);
  const [pendingSecondWeighError, setPendingSecondWeighError] = useState("");
  const [selectedPendingTransaction, setSelectedPendingTransaction] = useState(null);
  const [isTestingMode, setIsTestingMode] = useState(false);
  const [cancelTx, setCancelTx] = useState(null);
  const pendingSecondWeighRequestRef = useRef(false);
  const pendingSecondWeighRetryAfterRef = useRef(0);

  // Master Alat Timbangan
  const [scales, setScales] = useState([]);
  const [chosenScaleId, setChosenScaleId] = useState(() => localStorage.getItem(SELECTED_SCALE_KEY) || "");
  const [scalesReady, setScalesReady] = useState(false);
  const [scaleStatus, setScaleStatus] = useState(""); // "" | "loading" | "error"

  const chooseScale = (id) => {
    setChosenScaleId(id);
    localStorage.setItem(SELECTED_SCALE_KEY, id);
  };

  const userToken = typeof window !== "undefined" ? localStorage.getItem("user_token") : "";
  const headers = { "Content-Type": "application/json", Authorization: `Token ${userToken}` };

  const refreshPendingSecondWeigh = async (forceServerRefresh = false) => {
    if (pendingSecondWeighRequestRef.current) return;

    try {
      if (
        navigator.onLine &&
        userToken &&
        (forceServerRefresh || Date.now() >= pendingSecondWeighRetryAfterRef.current)
      ) {
        pendingSecondWeighRequestRef.current = true;
        // Dicatat SEBELUM request, supaya baris yang baru tersinkron saat request
        // berjalan tidak ikut dianggap sudah selesai.
        const openBefore = (await db.weighing_transactions.toArray()).filter(
          (tx) => isOpenCycle(tx) && tx.sync_status === "synced"
        );
        const response = await fetch(`${API_BASE_URL}/weighing/pending-second-weigh/`, {
          headers: { Authorization: `Token ${userToken}` },
        });
        if (!response.ok) {
          pendingSecondWeighRetryAfterRef.current = Date.now() + 60000;
          setPendingSecondWeighError(`Server gagal memuat daftar timbang kedua (HTTP ${response.status}). Data lokal tetap tersedia.`);
        } else {
          const payload = await response.json();
          const serverRows = Array.isArray(payload) ? payload : (payload.results || []);
          await Promise.all(serverRows.map((transaction) => cacheSyncedTransactionLocally(transaction)));
          // Yang tidak lagi ada di daftar server sudah diselesaikan/dihapus di
          // tempat lain. Operator hanya menerima daftar warehouse-nya sendiri.
          const serverIds = new Set(serverRows.map((transaction) => transaction.id));
          const stale = openBefore.filter(
            (tx) =>
              !serverIds.has(tx.id) &&
              (userRole?.includes("Admin") || (tx.warehouse ?? tx.warehouse_id) == userWarehouse?.id)
          );
          await Promise.all(stale.map((tx) => discardLocalTransaction(tx.localId)));
          pendingSecondWeighRetryAfterRef.current = 0;
          setPendingSecondWeighError("");
        }
      }

      const localRows = await db.weighing_transactions.toArray();
      // Komputer yang sama bisa dipakai akun lain, jadi data lokal disaring per gudang
      // dan akses jenis timbangan supaya operator tidak memilih kendaraan yang salah.
      const scope = warehouseScope(userRole, userWarehouse);
      const pendingRows = localRows.filter(
        (tx) => isOpenCycle(tx) && inScope(tx, scope) && (!scope || tx.can_process !== false)
      );
      pendingRows.sort((a, b) => new Date(a.created_at_local) - new Date(b.created_at_local));
      setPendingSecondWeigh(pendingRows);
    } catch (error) {
      pendingSecondWeighRetryAfterRef.current = Date.now() + 60000;
      setPendingSecondWeighError("Gagal menghubungi server untuk daftar timbang kedua. Data lokal tetap tersedia.");
      console.error("Gagal memuat kendaraan yang menunggu timbang kedua:", error);
    } finally {
      pendingSecondWeighRequestRef.current = false;
    }
  };

  // Ambil daftar alat timbangan aktif dari backend (juga dipakai tombol muat ulang).
  const reloadScales = async () => {
    setScaleStatus("loading");
    try {
      const res = await fetch(`${API_BASE_URL}/scales/?active_only=1`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data) ? data : (data.results || []);
      setScales(list);
      setScaleStatus("");
      await db.scales.clear();
      await db.scales.bulkPut(list);
    } catch (e) {
      console.warn("Gagal memuat daftar alat timbangan:", e);
      setScaleStatus("error");
    } finally {
      setScalesReady(true);
    }
  };

  useEffect(() => {
    if (APP_MODE === "demo") return undefined;
    const loadScales = async () => {
      // Salinan lokal dulu, supaya alat bisa dipilih saat offline.
      const cached = await db.scales.toArray().catch(() => []);
      if (cached.length > 0) {
        setScales(cached);
        setScalesReady(true);
      }
      await reloadScales();
    };
    loadScales();
    window.addEventListener("online", reloadScales);
    return () => window.removeEventListener("online", reloadScales);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Config serial & protokol yang efektif berdasarkan alat timbangan yang dipilih
  // Dihitung tiap render: data akun baru tersedia setelah halaman tampil.
  // Operator selalu memakai alat yang ditugaskan; admin memakai pilihannya.
  const isAdmin = userRole?.includes("Admin");
  const assignedId = assignedScale?.id ? String(assignedScale.id) : "";
  const preferredIds = isAdmin ? [chosenScaleId, assignedId] : [assignedId, chosenScaleId];
  const selectedScaleId =
    preferredIds.find((id) => id && scales.some((s) => String(s.id) === id)) ||
    (scales.length === 1 ? String(scales[0].id) : "");
  const selectedScale = scales.find(s => String(s.id) === selectedScaleId) || null;
  const effectiveScale = selectedScale || assignedScale || null;
  const effectiveSerialConfig = effectiveScale
    ? {
        baudRate: effectiveScale.baud_rate,
        dataBits: effectiveScale.data_bits,
        stopBits: effectiveScale.stop_bits,
        parity: effectiveScale.parity,
        indicator_type: effectiveScale.indicator_type,
      }
    : { ...serialConfig, indicator_type: "CAS" };

  useEffect(() => {
    const refreshPending = () => getPendingTransactions().then((rows) => {
      setPendingCount(rows.length);
      setRejected(rows.filter((tx) => tx.sync_error));
    });
    refreshPending();
    refreshPendingSecondWeigh();
    const interval = setInterval(() => {
      refreshPending();
      refreshPendingSecondWeigh();
    }, 5000);
    const handleOnline = () => {
      setIsOnline(true);
      refreshPendingSecondWeigh(true);
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Sambung otomatis kalau operator sebelumnya terhubung dan tidak menekan
  // "Putuskan". Gagal membuka akan dicoba ulang oleh useSerial.
  const autoConnectTriedRef = useRef(false);
  useEffect(() => {
    // Tunggu daftar alat supaya tidak tersambung dengan konfigurasi yang salah.
    if (APP_MODE === "demo" || autoConnectTriedRef.current || !scalesReady || !effectiveScale) return;
    autoConnectTriedRef.current = true;
    if (shouldAutoConnect()) connect(effectiveSerialConfig, false, { auto: true });
  }, [effectiveScale, scalesReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDiscard = async (tx) => {
    if (!confirm(`Buang data ${tx.nomor_polisi} dari perangkat ini? Data yang belum masuk server tidak bisa dikembalikan.`)) return;
    await discardLocalTransaction(tx.localId);
    setRejected((rows) => rows.filter((row) => row.localId !== tx.localId));
    refreshPendingSecondWeigh(true);
  };

  const handleLock = () => {
    if (isStable) setLockedWeight(tareWeight !== 0 ? netWeight : weight);
  };

  return (
    <>
      <div id="dashboard-root" className="dashboard dashboard--compact">
        <div className="dashboard__toolbar">
          <h1>Penimbangan</h1>
        {APP_MODE !== "demo" && (
          <div className="scale-bar">
            <span className="scale-bar__label">
              {isAdmin ? "Alat Timbangan:" : "Timbangan Operator:"}
            </span>
            {isAdmin ? (
              <select
                value={selectedScaleId}
                onChange={e => chooseScale(e.target.value)}
                disabled={isConnected}
              >
                <option value="">-- Pilih Alat Timbangan --</option>
                {scales.map(sc => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name} ({{ CAS: "CAS - Detail", GSC: "GSC - Sederhana", UMUM: "Umum" }[sc.indicator_type] || sc.indicator_type})
                  </option>
                ))}
              </select>
            ) : (
              <strong>{effectiveScale?.name || "Belum ditugaskan"}</strong>
            )}
            <button
              type="button"
              className={`scale-bar__refresh ${scaleStatus === "loading" ? "scale-bar__refresh--busy" : ""}`}
              onClick={reloadScales}
              disabled={scaleStatus === "loading"}
              title="Muat ulang daftar alat timbang"
              aria-label="Muat ulang daftar alat timbang"
            >
              <span aria-hidden="true">↻</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={async () => {
                await disconnect();
                setShowTesRs(true);
              }}
            >
              Tes RS
            </button>
            {scaleStatus === "error" && (
              <span className="scale-bar__error" role="status">Gagal memuat, memakai data tersimpan</span>
            )}
            {effectiveScale && (
              <span className="scale-bar__serial">
                {effectiveScale.baud_rate} baud, {effectiveScale.data_bits}{(effectiveScale.parity?.[0] || "n").toUpperCase()}{effectiveScale.stop_bits}
              </span>
            )}
          </div>
        )}

        {showTesRs && <TesRs onClose={() => setShowTesRs(false)} />}

        {isAdmin && uiPrefs.technical && (
          <SettingsPanel
            masterScale={effectiveScale}
            config={serialConfig}
            onChange={setSerialConfig}
            isConnected={isConnected}
            onTestConnection={() => testConnection(effectiveSerialConfig)}
          />
        )}

        {isAdmin && uiPrefs.technical && (
          <DebugPanel
            isTestingMode={isTestingMode}
            onToggleTestingMode={setIsTestingMode}
            debugLog={debugLog}
            clearDebugLog={clearDebugLog}
            isConnected={isConnected}
          />
        )}

          <SyncStatus pendingCount={pendingCount} />
        </div>

        {pendingSecondWeighError && (
          <div className="pending-second-weigh-error" role="status">
            <span>{pendingSecondWeighError}</span>
            <button type="button" className="btn-secondary" onClick={() => refreshPendingSecondWeigh(true)}>
              Coba lagi
            </button>
          </div>
        )}

        {rejected.length > 0 && (
          <details className="pending-second-weigh pending-second-weigh--rejected" open>
            <summary>Ditolak server <strong>{rejected.length}</strong></summary>
            <ul className="rejected-list">
              {rejected.map((tx) => (
                <li key={tx.localId}>
                  <span><strong>{tx.nomor_polisi}</strong>: {tx.sync_error}</span>
                  <button type="button" className="btn-secondary" onClick={() => handleDiscard(tx)}>
                    Buang data lokal
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}

        {pendingSecondWeigh.length > 0 && (
          <details className="pending-second-weigh" open>
            <summary>Menunggu Timbang 2 <strong>{pendingSecondWeigh.length}</strong></summary>
            <div className="pending-second-weigh__list">
              {pendingSecondWeigh.map((transaction) => (
                <div key={transaction.id} className="pending-second-weigh__item">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setSelectedPendingTransaction(transaction)}
                  >
                    <strong>{transaction.nomor_polisi}</strong>
                    <span>{formatKg(transaction.berat_kg)}</span>
                    {transaction.jenis_muatan && <span>{transaction.jenis_muatan}</span>}
                    {isAdmin && transaction.warehouse_name && <span>{transaction.warehouse_name}</span>}
                    <span>Timbang 2</span>
                  </button>
                  {isAdmin && (
                    <button type="button" className="btn-table-delete" onClick={() => setCancelTx(transaction)} aria-label={`Hapus Timbang 1 ${transaction.nomor_polisi}`}>
                      Hapus
                    </button>
                  )}
                </div>
              ))}
            </div>
          </details>
        )}

        {cancelTx && (
          <CancelPendingDialog
            transaction={cancelTx}
            onClose={() => setCancelTx(null)}
            onCancelled={() => {
              if (selectedPendingTransaction?.id === cancelTx.id) setSelectedPendingTransaction(null);
              setCancelTx(null);
              refreshPendingSecondWeigh(true);
            }}
          />
        )}

        <WeighingForm
          lockedWeight={lockedWeight}
          operatorUsername={operatorUsername}
          userWarehouse={userWarehouse}
          warehouseScope={warehouseScope(userRole, userWarehouse)}
          selectedPendingTransaction={selectedPendingTransaction}
          allowManual={canWeighManual(userRole)}
          scalePanelFirst={uiPrefs.panel === "atas"}
          scalePanel={(
            <section className="dashboard__scale-panel">
              <div className="scale-panel__connection">
                {!isConnected ? (
                  <>
                    <button type="button"
                      onClick={() => {
                        if (isTestingMode || APP_MODE === "demo") {
                          // Kalau ada kendaraan pending tare dipilih → pakai skenario tare (1.000 kg)
                          // Kalau tidak ada (gross baru) → pakai skenario gross (3.500 kg)
                          const scenario = selectedPendingTransaction ? "engkel_tara" : "engkel";
                          connectSimulated(scenario);
                        } else {
                          connect(effectiveSerialConfig, false);
                        }
                      }}
                      disabled={!isTestingMode && APP_MODE !== "demo" && !effectiveScale}
                      title={!effectiveScale ? "Admin perlu menetapkan alat timbang untuk akun ini" : ""}
                    >
                      Hubungkan Timbangan
                    </button>
                    {!isTestingMode && (isAdmin || APP_MODE !== "demo") && (
                      <button type="button"
                        className="btn-secondary"
                        onClick={() => connect(effectiveSerialConfig, true)}
                        title="Pilih port baru secara manual"
                        disabled={APP_MODE !== "demo" && !effectiveScale}
                      >
                        Pilih Port Baru
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button type="button" className="btn-disconnect" onClick={disconnect}>Putuskan Koneksi</button>
                    {isAdmin && !isTestingMode && (
                      <button type="button"
                        className="btn-secondary"
                        onClick={() => connect(effectiveSerialConfig, true)}
                        title="Sambungkan ulang ke port lain"
                      >
                        Ganti Port / Reconnect
                      </button>
                    )}
                  </>
                )}
                <div className="scale-panel__status">
                  <span className={`badge ${isStable ? "badge--success" : "badge--warning"}`}>
                    {isStable ? "Stabil" : "Mengukur..."}
                  </span>
                  {APP_MODE === "demo" && <span className="badge badge--danger">Mode Demo</span>}
                  <span className={`badge ${isOnline ? "badge--success" : "badge--danger"}`}>
                    {isOnline ? "Online" : "Offline"}
                  </span>
                </div>
              </div>

              {error && (
                <div className="serial-alert" role="alert">
                  <strong>{error}</strong>
                  {portBusy && (
                    <ol>
                      <li>Tutup program timbangan lain dan browser lain di komputer ini.</li>
                      <li>Cabut kabel USB timbangan, tunggu 5 detik, lalu pasang lagi.</li>
                      <li>Masih gagal? Klik <b>Pilih Port Baru</b> dan pilih port COM timbangan.</li>
                      <li>Terakhir, restart komputer.</li>
                    </ol>
                  )}
                </div>
              )}

              <div className="scale-panel__readouts">
                <div className={`locked-display ${lockedWeight !== null ? "locked-display--on" : ""}`}>
                  <span className="locked-display__label">Berat Terkunci</span>
                  <span className="locked-display__val">
                    {lockedWeight !== null ? formatKg(lockedWeight) : "Belum dikunci"}
                  </span>
                  {lockedWeight !== null && (
                    <button type="button" className="btn-secondary" onClick={() => setLockedWeight(null)}>
                      Buka kunci
                    </button>
                  )}
                </div>
                <div className={`weight-display ${isStable ? "weight-display--stable" : ""}`}>
                  <span className="weight-display__label">Berat di timbangan</span>
                  <span className="weight-display__val">{formatKg(weight)}</span>
                  {tareWeight !== 0 && (
                    <span className="weight-display__label">
                      Setelah tare {formatKg(netWeight)} · Tare {formatKg(tareWeight)}
                    </span>
                  )}
                </div>
              </div>

              <div className="scale-panel__actions">
                <button type="button" className="btn-lock" disabled={!isStable} onClick={handleLock}>
                  Kunci Berat
                </button>
                <button type="button" className="btn-secondary" disabled={!isConnected || !isStable} onClick={zero} title="Reset titik nol (mis. platform belum benar-benar kosong)">
                  Zero
                </button>
                {tareWeight === 0 ? (
                  <button type="button" className="btn-secondary" disabled={!isConnected || !isStable} onClick={tare} title="Simpan berat saat ini sebagai tara (mis. berat kendaraan kosong)">
                    Tare
                  </button>
                ) : (
                  <button type="button" onClick={clearTare} className="btn-danger">
                    Hapus Tare
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={() => syncPendingTransactions().catch(console.error)}>
                  Sinkronkan
                </button>
              </div>
            </section>
          )}
          onSaved={(savedTx) => {
            setLockedWeight(null);
            setLastSaved(savedTx);
            setSelectedPendingTransaction(null);
            refreshPendingSecondWeigh();
          }}
        />

        <div className="dashboard__actions" style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {lastSaved && (
            <>
              <button
                type="button"
                className="btn-print-ticket"
                onClick={() => window.printTransaction?.(lastSaved)}
              >
                Cetak Tiket Timbang
              </button>
              <button
                type="button"
                className="btn-print-kwitansi"
                onClick={() => window.printKwitansi?.(lastSaved)}
              >
                Cetak Kuitansi
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}