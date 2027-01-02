"use client";

import { useEffect, useState } from "react";
import { db } from "../db/db";
import { fetchAllRows } from "../services/api";
import WarehouseReport from "./WarehouseReport";
import RecapReport from "./RecapReport";
import CancelPendingDialog from "./CancelPendingDialog";
import { exportTransactionsToExcel } from "../utils/exportExcel";
import { exportTransactionsToPdf } from "../utils/exportPdf";
import { API_BASE_URL } from "../config/env";
import { canViewCash, warehouseScope } from "../utils/access";
import { formatKg, formatNumber, formatRupiah } from "../utils/format";
import { localToday, priceFor } from "../utils/priceList";
import { STOCK_LABELS, stockKg, weighLabels } from "../utils/stock";

// Data master untuk pilihan di form edit: nama di form -> [tabel lokal, endpoint].
const MASTERS = {
  cargos: ["cargos", "cargos"],
  destinations: ["destinations", "destinations"],
  units: ["units", "units"],
  customers: ["customers", "customers"],
  weighingTypes: ["weighing_types", "weighing-types"],
  prices: ["price_lists", "price-lists"],
};

/** Pilihan dari data master. Nilai lama yang tidak ada di master tetap tampil supaya tidak hilang. */
function MasterField({ label, value, names, onChange }) {
  const options = [...new Set(names.filter(Boolean))];
  return (
    <label>
      {label}
      {options.length > 0 ? (
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">-- Pilih {label} --</option>
          {value && !options.includes(value) && <option value={value}>{value} (tidak ada di data master)</option>}
          {options.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      ) : (
        <input type="text" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

export default function HistoryDashboard({ userRole, userWarehouse }) {
  const [history, setHistory] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [editingTx, setEditingTx] = useState(null);
  const [editForm, setEditForm] = useState({
    nomor_polisi: "",
    nama_driver: "",
    jenis_muatan: "",
    tujuan: "",
    unit: "",
    customer_supplier: "",
    customer_address: "",
    harga_per_kg: "",
    weighing_type: "",
    arah: "",
  });
  const [masters, setMasters] = useState({ cargos: [], destinations: [], units: [], customers: [], weighingTypes: [], prices: [] });
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [cancelTx, setCancelTx] = useState(null);

  // Filter states
  const [warehouses, setWarehouses] = useState([]);
  const [startDate, setStartDate] = useState(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  });
  const [endDate, setEndDate] = useState(() => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  });
  const [selectedWarehouse, setSelectedWarehouse] = useState(() => warehouseScope(userRole, userWarehouse));
  const [activeTabType, setActiveTabType] = useState("detail"); // "detail" atau "summary"
  const [groupByField, setGroupByField] = useState("warehouse_name"); // "warehouse_name", "jenis_muatan", "tujuan", "operator"

  // Reset states
  const [showResetModal, setShowResetModal] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetFilters, setResetFilters] = useState({
    startDate: "",
    endDate: "",
    warehouseId: "",
  });

  const isAdmin = userRole?.includes("Admin");
  const scope = warehouseScope(userRole, userWarehouse);
  const API_BASE = API_BASE_URL;
  const userToken = typeof window !== "undefined" ? localStorage.getItem("user_token") : "";

  // Load warehouses list
  useEffect(() => {
    const fetchWarehouses = async () => {
      try {
        if (navigator.onLine && userToken) {
          const res = await fetch(`${API_BASE}/warehouses/`, {
            headers: {
              Authorization: `Token ${userToken}`,
            },
          });
          if (res.ok) {
            const data = await res.json();
            setWarehouses(data);
          }
        }
      } catch (err) {
        console.error("Gagal mengambil data gudang:", err);
      }
    };
    fetchWarehouses();
  }, []);

  const loadHistory = async () => {
    try {
      // Helper: parse date safely to avoid Safari Date parser bugs
      const parseDateSafely = (dateStr, isEnd) => {
        if (!dateStr) return new Date();
        const parts = dateStr.split("-");
        if (parts.length !== 3) return new Date();
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        if (isEnd) {
          return new Date(year, month, day, 23, 59, 59, 999);
        }
        return new Date(year, month, day, 0, 0, 0, 0);
      };

      const startOfDay = parseDateSafely(startDate, false);
      const endOfDay = parseDateSafely(endDate, true);
      const startMs = startOfDay.getTime();
      const endMs = endOfDay.getTime();

      // Helper untuk format ISO ISO lokal jika diperlukan oleh API
      const padZ = (n, len = 2) => String(n).padStart(len, "0");
      const getLocalISO = (date) => {
        const off = -date.getTimezoneOffset();
        const sign = off >= 0 ? "+" : "-";
        const hh = padZ(Math.floor(Math.abs(off) / 60));
        const mm = padZ(Math.abs(off) % 60);
        return (
          date.getFullYear() +
          "-" + padZ(date.getMonth() + 1) +
          "-" + padZ(date.getDate()) +
          "T" + padZ(date.getHours()) +
          ":" + padZ(date.getMinutes()) +
          ":" + padZ(date.getSeconds()) +
          "." + padZ(date.getMilliseconds(), 3) +
          sign + hh + ":" + mm
        );
      };

      const startIso = getLocalISO(startOfDay);
      const endIso = getLocalISO(endOfDay);

      // 1. Ambil data lokal dari IndexedDB (offline-first) dan filter di memori secara aman
      const allLocalRows = await db.weighing_transactions.toArray();
      let localRows = allLocalRows.filter((tx) => {
        const txDate = new Date(tx.created_at_local);
        const txMs = txDate.getTime();
        return txMs >= startMs && txMs <= endMs;
      });

      if (selectedWarehouse) {
        localRows = localRows.filter(
          (tx) => tx.warehouse_id == selectedWarehouse || tx.warehouse == selectedWarehouse
        );
      }

      localRows.sort((a, b) => new Date(b.created_at_local) - new Date(a.created_at_local));
      setHistory(localRows);

      // 2. Jika online, lakukan sinkronisasi dua arah dengan server
      if (navigator.onLine && userToken) {
        let url = `${API_BASE}/weighing/?created_at_local_gte=${encodeURIComponent(startIso)}&created_at_local_lte=${encodeURIComponent(endIso)}`;
        if (selectedWarehouse) {
          url += `&warehouse_id=${selectedWarehouse}`;
        }

        const serverTxs = await fetchAllRows(url, userToken);

        if (serverTxs) {
          const serverIds = new Set(serverTxs.map((tx) => tx.id));
          const serverMap = new Map(serverTxs.map((tx) => [tx.id, tx]));

          // Ambil ulang data lokal yang paling baru di range & filter yang sama
          const allCurrentLocals = await db.weighing_transactions.toArray();
          let currentLocals = allCurrentLocals.filter((tx) => {
            const txDate = new Date(tx.created_at_local);
            const txMs = txDate.getTime();
            return txMs >= startMs && txMs <= endMs;
          });

          if (selectedWarehouse) {
            currentLocals = currentLocals.filter(
              (tx) => tx.warehouse_id == selectedWarehouse || tx.warehouse == selectedWarehouse
            );
          }

          // A. Proses transaksi lokal
          for (const localTx of currentLocals) {
            // Data yang belum terkirim jangan ditimpa versi server.
            if (localTx.sync_status === "pending") continue;
            // Jika sudah tersinkron ke server, tetapi ID-nya tidak ada di server,
            // berarti data tersebut telah dihapus secara manual dari database server
            if (localTx.sync_status === "synced" && !serverIds.has(localTx.id)) {
              await db.weighing_transactions.delete(localTx.localId);
            }
            // Jika ID-nya ada di server, perbarui data lokal dengan data server terbaru
            else if (serverIds.has(localTx.id)) {
              const serverTx = serverMap.get(localTx.id);
              await db.weighing_transactions.update(localTx.localId, {
                nomor_polisi: serverTx.nomor_polisi,
                nama_driver: serverTx.nama_driver,
                jenis_muatan: serverTx.jenis_muatan,
                tujuan: serverTx.tujuan,
                jenis_timbang: serverTx.jenis_timbang,
                berat_kg: Number(serverTx.berat_kg),
                berat_tara_kg: serverTx.berat_tara_kg != null ? Number(serverTx.berat_tara_kg) : null,
                berat_bersih_kg: serverTx.berat_bersih_kg ? Number(serverTx.berat_bersih_kg) : null,
                berat_potongan_kg: serverTx.berat_potongan_kg ? Number(serverTx.berat_potongan_kg) : null,
                unit: serverTx.unit || "",
                customer_supplier: serverTx.customer_supplier || "",
                customer_address: serverTx.customer_address || "",
                harga_per_kg: serverTx.harga_per_kg ? Number(serverTx.harga_per_kg) : 0,
                total_harga: serverTx.total_harga ? Number(serverTx.total_harga) : 0,
                weighing_type: serverTx.weighing_type || "",
                deduction_percent: serverTx.deduction_percent ? Number(serverTx.deduction_percent) : 0,
                pasangan: serverTx.pasangan || null,
                operator: serverTx.operator || "",
                warehouse_id: serverTx.warehouse,
                warehouse_name: serverTx.warehouse_name || "",
                site_profile_name: serverTx.site_profile_name || "",
                site_profile_address: serverTx.site_profile_address || "",
                site_profile_phone: serverTx.site_profile_phone || "",
                site_profile_npwp: serverTx.site_profile_npwp || "",
                tarif: Number(serverTx.tarif) || 0,
                arah: serverTx.arah || "",
                manual_reason: serverTx.manual_reason || "",
                tare_from_master: serverTx.tare_from_master || false,
                second_weigh_at: serverTx.second_weigh_at || null,
                sync_status: "synced",
              });
            }
          }

          // B. Proses transaksi dari server yang belum ada di lokal
          const localIds = new Set(currentLocals.map((tx) => tx.id));
          for (const serverTx of serverTxs) {
            if (!localIds.has(serverTx.id)) {
              await db.weighing_transactions.put({
                id: serverTx.id,
                nomor_polisi: serverTx.nomor_polisi,
                nama_driver: serverTx.nama_driver,
                jenis_muatan: serverTx.jenis_muatan,
                tujuan: serverTx.tujuan,
                jenis_timbang: serverTx.jenis_timbang,
                berat_kg: Number(serverTx.berat_kg),
                berat_tara_kg: serverTx.berat_tara_kg != null ? Number(serverTx.berat_tara_kg) : null,
                berat_bersih_kg: serverTx.berat_bersih_kg ? Number(serverTx.berat_bersih_kg) : null,
                berat_potongan_kg: serverTx.berat_potongan_kg ? Number(serverTx.berat_potongan_kg) : null,
                unit: serverTx.unit || "",
                customer_supplier: serverTx.customer_supplier || "",
                customer_address: serverTx.customer_address || "",
                harga_per_kg: serverTx.harga_per_kg ? Number(serverTx.harga_per_kg) : 0,
                total_harga: serverTx.total_harga ? Number(serverTx.total_harga) : 0,
                weighing_type: serverTx.weighing_type || "",
                deduction_percent: serverTx.deduction_percent ? Number(serverTx.deduction_percent) : 0,
                pasangan: serverTx.pasangan || null,
                operator: serverTx.operator || "",
                warehouse_id: serverTx.warehouse,
                warehouse_name: serverTx.warehouse_name || "",
                created_at_local: serverTx.created_at_local,
                site_profile_name: serverTx.site_profile_name || "",
                site_profile_address: serverTx.site_profile_address || "",
                site_profile_phone: serverTx.site_profile_phone || "",
                site_profile_npwp: serverTx.site_profile_npwp || "",
                tarif: Number(serverTx.tarif) || 0,
                arah: serverTx.arah || "",
                manual_reason: serverTx.manual_reason || "",
                tare_from_master: serverTx.tare_from_master || false,
                second_weigh_at: serverTx.second_weigh_at || null,
                sync_status: "synced",
              });
            }
          }

          // C. Muat ulang data terbaru dari IndexedDB setelah sinkronisasi selesai
          const allUpdatedRows = await db.weighing_transactions.toArray();
          let updatedRows = allUpdatedRows.filter((tx) => {
            const txDate = new Date(tx.created_at_local);
            const txMs = txDate.getTime();
            return txMs >= startMs && txMs <= endMs;
          });

          if (selectedWarehouse) {
            updatedRows = updatedRows.filter(
              (tx) => tx.warehouse_id == selectedWarehouse || tx.warehouse == selectedWarehouse
            );
          }

          updatedRows.sort((a, b) => new Date(b.created_at_local) - new Date(a.created_at_local));
          setHistory(updatedRows);
        }
      }
    } catch (err) {
      console.error("Gagal melakukan sinkronisasi dua arah riwayat:", err);
    }
  };

  useEffect(() => {
    loadHistory();
  }, [startDate, endDate, selectedWarehouse]);

  // Hitung statistik berdasarkan data terpilih.
  // Desain baru: satu record Gross bisa memiliki berat_tara_kg (timbang ke-2 selesai).
  // Transaksi "selesai" = jenis_timbang "gross" dengan berat_tara_kg terisi, atau jenis_timbang "tare" (desain lama).
  const totalCount = history.length;
  const totalMasuk = history.reduce((sum, tx) => sum + (stockKg(tx, "in") || 0), 0);
  const totalKeluar = history.reduce((sum, tx) => sum + (stockKg(tx, "out") || 0), 0);
  const totalNetto = history
    .filter((tx) => tx.berat_bersih_kg != null)
    .reduce((sum, tx) => sum + parseFloat(tx.berat_bersih_kg || 0), 0);

  const filteredHistory = history.filter((tx) => {
    const term = searchTerm.toLowerCase();
    return (
      tx.nomor_polisi.toLowerCase().includes(term) ||
      tx.nama_driver.toLowerCase().includes(term) ||
      (tx.customer_supplier && tx.customer_supplier.toLowerCase().includes(term)) ||
      (tx.customer_address && tx.customer_address.toLowerCase().includes(term)) ||
      (tx.jenis_muatan && tx.jenis_muatan.toLowerCase().includes(term)) ||
      (tx.tujuan && tx.tujuan.toLowerCase().includes(term)) ||
      (tx.warehouse_name && tx.warehouse_name.toLowerCase().includes(term))
    );
  });

  const handleExport = () => {
    exportTransactionsToExcel(history);
  };

  const handleExportPdf = () => {
    exportTransactionsToPdf(history);
  };

  const handleDelete = (tx) => {
    // Timbang 1 yang belum selesai wajib disertai alasan.
    if (tx.jenis_timbang === "gross" && tx.berat_tara_kg == null && tx.pasangan == null) {
      setCancelTx(tx);
      return;
    }
    setConfirmDialog({
      type: "delete",
      title: "Konfirmasi Hapus Data",
      message: `Apakah Anda yakin ingin menghapus data timbangan untuk kendaraan ${tx.nomor_polisi}? Tindakan ini akan menghapus data secara permanen di database lokal maupun server pusat.`,
      onConfirm: () => executeDelete(tx),
    });
  };

  const executeDelete = async (tx) => {
    setConfirmDialog(null);
    if (!navigator.onLine) {
      setError("Hapus transaksi hanya dapat dilakukan saat online.");
      return;
    }

    setError("");
    setSuccess("");

    try {
      const res = await fetch(`${API_BASE}/weighing/${tx.id}/`, {
        method: "DELETE",
        headers: {
          Authorization: `Token ${userToken}`,
        },
      });

      // 204 No Content = berhasil dihapus
      // 404 Not Found  = data sudah tidak ada di server (tetap anggap sukses)
      if (!res.ok && res.status !== 404) {
        throw new Error(`Gagal menghapus data di server: ${res.status}`);
      }

      await db.weighing_transactions.delete(tx.localId);
      setSuccess("Transaksi berhasil dihapus.");
      loadHistory();
    } catch (err) {
      setError(err.message);
    }
  };

  // Tampilkan data master tersimpan dulu, lalu perbarui dari server.
  const loadMasters = () =>
    Promise.all(Object.entries(MASTERS).map(async ([key, [table, endpoint]]) => {
      const show = (rows) => setMasters((prev) => ({ ...prev, [key]: rows }));
      try {
        show(await db[table].toArray());
        const res = await fetch(`${API_BASE}/${endpoint}/`, { headers: { Authorization: `Token ${userToken}` } });
        if (res.ok) {
          const data = await res.json();
          show(Array.isArray(data) ? data : data.results || []);
        }
      } catch (err) {
        console.error(`Gagal memuat data master ${endpoint}:`, err);
      }
    }));

  // Harga master menurut gudang dan tanggal transaksi yang diedit.
  const masterPrice = (cargo) =>
    priceFor(masters.prices, cargo, editingTx.warehouse_id ?? editingTx.warehouse, localToday(new Date(editingTx.created_at_local)));

  const handleEditCargo = (jenis_muatan) => {
    const price = masterPrice(jenis_muatan);
    setEditForm({ ...editForm, jenis_muatan, harga_per_kg: price ? Number(price.price_per_kg) : editForm.harga_per_kg });
  };

  const handleEditCustomer = (customer_supplier) => {
    const match = masters.customers.find((c) => c.name === customer_supplier);
    setEditForm({ ...editForm, customer_supplier, customer_address: match ? match.address || "" : editForm.customer_address });
  };

  const handleEditClick = (tx) => {
    loadMasters();
    setEditingTx(tx);
    setEditForm({
      nomor_polisi: tx.nomor_polisi,
      nama_driver: tx.nama_driver,
      jenis_muatan: tx.jenis_muatan || "",
      tujuan: tx.tujuan || "",
      unit: tx.unit || "",
      customer_supplier: tx.customer_supplier || "",
      customer_address: tx.customer_address || "",
      harga_per_kg: tx.harga_per_kg != null ? tx.harga_per_kg : "",
      weighing_type: tx.weighing_type || "",
      arah: tx.arah || "",
    });
  };

  const handleEditSubmitClick = (e) => {
    e.preventDefault();
    setConfirmDialog({
      type: "edit",
      title: "Konfirmasi Simpan Perubahan",
      message: `Apakah Anda yakin ingin menyimpan perubahan data untuk kendaraan ${editForm.nomor_polisi}?`,
      onConfirm: () => executeEdit(),
    });
  };

  const executeEdit = async () => {
    setConfirmDialog(null);
    if (!navigator.onLine) {
      setError("Edit transaksi hanya dapat dilakukan saat online.");
      return;
    }

    setError("");
    setSuccess("");

    try {
      const payload = {
        ...editForm,
        harga_per_kg: editForm.harga_per_kg ? parseFloat(editForm.harga_per_kg) : null,
      };
      if (editingTx.berat_bersih_kg && payload.harga_per_kg) {
        payload.total_harga = Math.round(parseFloat(editingTx.berat_bersih_kg) * payload.harga_per_kg);
      } else if (!payload.harga_per_kg) {
        payload.total_harga = null;
      }

      const res = await fetch(`${API_BASE}/weighing/${editingTx.id}/`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${userToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`Gagal mengubah data di server: ${res.status}`);
      }

      const updatedData = await res.json();

      await db.weighing_transactions.update(editingTx.localId, {
        nomor_polisi: updatedData.nomor_polisi,
        nama_driver: updatedData.nama_driver,
        jenis_muatan: updatedData.jenis_muatan,
        tujuan: updatedData.tujuan,
        unit: updatedData.unit,
        customer_supplier: updatedData.customer_supplier,
        customer_address: updatedData.customer_address,
        harga_per_kg: updatedData.harga_per_kg,
        total_harga: updatedData.total_harga,
        weighing_type: updatedData.weighing_type,
        arah: updatedData.arah,
      });

      setSuccess("Transaksi berhasil diperbarui.");
      setEditingTx(null);
      loadHistory();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleResetDataClick = () => {
    setResetFilters({
      startDate: startDate,
      endDate: endDate,
      warehouseId: selectedWarehouse,
    });
    setShowResetModal(true);
  };

  const executeReset = async () => {
    if (!navigator.onLine) {
      setError("Reset data hanya dapat dilakukan saat online.");
      setShowResetModal(false);
      return;
    }

    if (!resetFilters.startDate || !resetFilters.endDate) {
      setError("Tanggal mulai dan tanggal selesai wajib diisi untuk reset.");
      return;
    }

    setError("");
    setSuccess("");
    setIsResetting(true);

    try {
      // Gunakan helper getLocalISO yang sama dengan loadHistory
      // agar format timezone konsisten dengan created_at_local di DB
      const padZ = (n, len = 2) => String(n).padStart(len, "0");
      const getLocalISO = (date) => {
        const off = -date.getTimezoneOffset();
        const sign = off >= 0 ? "+" : "-";
        const hh = padZ(Math.floor(Math.abs(off) / 60));
        const mm = padZ(Math.abs(off) % 60);
        return (
          date.getFullYear() +
          "-" + padZ(date.getMonth() + 1) +
          "-" + padZ(date.getDate()) +
          "T" + padZ(date.getHours()) +
          ":" + padZ(date.getMinutes()) +
          ":" + padZ(date.getSeconds()) +
          "." + padZ(date.getMilliseconds(), 3) +
          sign + hh + ":" + mm
        );
      };

      const start = new Date(resetFilters.startDate);
      start.setHours(0, 0, 0, 0);
      const startIso = getLocalISO(start);

      const end = new Date(resetFilters.endDate);
      end.setHours(23, 59, 59, 999);
      const endIso = getLocalISO(end);

      const res = await fetch(`${API_BASE}/weighing/reset/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Token ${userToken}`,
        },
        body: JSON.stringify({
          created_at_local_gte: startIso,
          created_at_local_lte: endIso,
          warehouse_id: resetFilters.warehouseId || null,
        }),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || `Gagal me-reset data: ${res.status}`);
      }

      const resData = await res.json();

      // Hapus di IndexedDB (gunakan format lokal yang sama)
      let localTxs = await db.weighing_transactions
        .where("created_at_local")
        .between(startIso, endIso, true, true)
        .toArray();

      if (resetFilters.warehouseId) {
        localTxs = localTxs.filter(
          (tx) => tx.warehouse_id == resetFilters.warehouseId || tx.warehouse == resetFilters.warehouseId
        );
      }

      for (const tx of localTxs) {
        await db.weighing_transactions.delete(tx.localId);
      }

      setSuccess(`Berhasil me-reset data. Total ${resData.deleted_count} transaksi dihapus.`);
      setShowResetModal(false);
      loadHistory();
    } catch (err) {
      setError(err.message);
    } finally {
      setIsResetting(false);
    }
  };

  const getSummaryData = () => {
    const summaryMap = {};
    history.forEach((tx) => {
      let key = "";
      if (groupByField === "warehouse_name") {
        key = tx.warehouse_name || "Tanpa Gudang";
      } else if (groupByField === "jenis_muatan") {
        key = tx.jenis_muatan || "Tanpa Muatan";
      } else if (groupByField === "tujuan") {
        key = tx.tujuan || "Tanpa Tujuan";
      } else if (groupByField === "operator") {
        key = tx.operator || "device";
      }

      if (!summaryMap[key]) {
        summaryMap[key] = {
          category: key,
          count: 0,
          masuk: 0,
          keluar: 0,
          netto: 0,
        };
      }

      summaryMap[key].count += 1;
      summaryMap[key].masuk += stockKg(tx, "in") || 0;
      summaryMap[key].keluar += stockKg(tx, "out") || 0;

      if (tx.berat_bersih_kg) {
        summaryMap[key].netto += parseFloat(tx.berat_bersih_kg);
      }
    });
    return Object.values(summaryMap);
  };

  return (
    <div className="history-dashboard">
      <header className="history-dashboard__header">
        <h2>Laporan & Riwayat Penimbangan</h2>
        <p>Ringkasan dan data transaksi timbang terfilter</p>
      </header>

      {/* Sub Tab Laporan */}
      <div className="navbar__tabs" style={{ marginBottom: "1.5rem", borderBottom: "1px solid #e2e8f0", paddingBottom: "0.5rem" }}>
        <button
          type="button"
          className={`navbar__tab ${activeTabType === "detail" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveTabType("detail")}
        >
          Detail Transaksi
        </button>
        <button
          type="button"
          className={`navbar__tab ${activeTabType === "summary" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveTabType("summary")}
        >
          Ringkasan (Summary)
        </button>
        <button
          type="button"
          className={`navbar__tab ${activeTabType === "warehouse" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveTabType("warehouse")}
        >
          Laporan Gudang
        </button>
        <button
          type="button"
          className={`navbar__tab ${activeTabType === "recap" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveTabType("recap")}
        >
          Rekap & Tarif
        </button>
      </div>

      {/* Filter Laporan */}
      <section className="history-dashboard__filters">
        <label>
          Dari Tanggal
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </label>
        <label>
          Sampai Tanggal
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
        {!scope && (
          <label>
            Warehouse
            <select
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value)}
            >
              <option value="">-- Semua Warehouse --</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {activeTabType === "summary" && (
          <label>
            Kelompokkan Berdasarkan
            <select
              value={groupByField}
              onChange={(e) => setGroupByField(e.target.value)}
            >
              <option value="warehouse_name">Warehouse (Gudang)</option>
              <option value="jenis_muatan">Jenis Muatan</option>
              <option value="tujuan">Tujuan</option>
              <option value="operator">Operator</option>
            </select>
          </label>
        )}
        {isAdmin && (
          <button
            type="button"
            className="btn-reset-data"
            onClick={handleResetDataClick}
            style={{ alignSelf: "flex-end", height: "46px" }}
          >
            <span></span>
            <span>Reset Data Timbangan</span>
          </button>
        )}
      </section>

      {/* Ringkasan Statistik */}
      <section className="history-dashboard__stats">
        <div className="stat-card">
          <span className="stat-card__title">Total Timbangan</span>
          <span className="stat-card__value">{totalCount}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Total Barang Masuk</span>
          <span className="stat-card__value">{formatKg(totalMasuk)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Total Barang Keluar</span>
          <span className="stat-card__value">{formatKg(totalKeluar)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-card__title">Total Berat Bersih</span>
          <span className="stat-card__value">{formatKg(totalNetto)}</span>
        </div>
      </section>

      {error && <div className="alert alert--error">{error}</div>}
      {success && <div className="alert alert--success">{success}</div>}

      {activeTabType === "recap" ? (
        <RecapReport
          transactions={history}
          isAdmin={isAdmin}
          startDate={startDate}
          endDate={endDate}
          selectedWarehouse={selectedWarehouse}
          warehouses={warehouses}
        />
      ) : activeTabType === "warehouse" ? (
        <WarehouseReport
          transactions={history}
          warehouses={warehouses}
          selectedWarehouse={selectedWarehouse}
          startDate={startDate}
          endDate={endDate}
          canViewCash={canViewCash(userRole)}
          token={userToken}
        />
      ) : activeTabType === "summary" ? (
        /* Tabel Summary (Agregasi) */
        <section className="history-dashboard__table-container">
          <table className="history-table">
            <thead>
              <tr>
                <th>Kategori ({groupByField === "warehouse_name" ? "Warehouse" : groupByField === "jenis_muatan" ? "Jenis Muatan" : groupByField === "tujuan" ? "Tujuan" : "Operator"})</th>
                <th>Jumlah Transaksi</th>
                <th>Barang Masuk</th>
                <th>Barang Keluar</th>
                <th>Total Berat Bersih</th>
                <th style={{ width: "200px" }}>Proporsi Berat Bersih</th>
              </tr>
            </thead>
            <tbody>
              {getSummaryData().length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-muted">
                    Tidak ada data ringkasan untuk filter yang dipilih.
                  </td>
                </tr>
              ) : (
                (() => {
                  const summaryList = getSummaryData();
                  const grandTotalNetto = summaryList.reduce((sum, item) => sum + item.netto, 0);

                  return summaryList.map((item, idx) => {
                    const percentage = grandTotalNetto > 0 ? Math.round((item.netto / grandTotalNetto) * 1000) / 10 : 0;
                    return (
                      <tr key={idx}>
                        <td className="font-semibold">{item.category}</td>
                        <td>{item.count} timbangan</td>
                        <td>{formatKg(item.masuk)}</td>
                        <td>{formatKg(item.keluar)}</td>
                        <td className="font-semibold">{formatKg(item.netto)}</td>
                        <td>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <div style={{ flex: 1, height: "8px", background: "#e2e8f0", borderRadius: "999px", overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${percentage}%`, background: "#2563eb", borderRadius: "999px" }}></div>
                            </div>
                            <span style={{ fontSize: "0.8rem", fontWeight: "600", color: "#475569", minWidth: "40px" }}>{formatNumber(percentage)}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  });
                })()
              )}
            </tbody>
          </table>
        </section>
      ) : (
        /* Tabel Detail (Transaksi Per Baris) */
        <>
          {/* Kontrol Pencarian & Ekspor */}
          <section className="history-dashboard__controls">
            <input
              type="text"
              placeholder="Cari berdasarkan No. Polisi, Driver, Muatan, Tujuan, atau Warehouse..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="search-input"
            />
            <button type="button" onClick={handleExport} className="btn-export">
              Ekspor ke Excel
            </button>
            <button type="button" onClick={handleExportPdf} className="btn-export-pdf">
              Ekspor ke PDF
            </button>
          </section>

          <section className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Tipe Timbangan</th>
                  <th>Warehouse</th>
                  <th>No. Polisi</th>
                  <th>Nama Driver</th>
                  <th>Unit</th>
                  <th>Customer/Supplier</th>
                  <th>Tahap</th>
                  <th>Berat (kg)</th>
                  <th>Potongan</th>
                  <th>Berat Bersih (kg)</th>
                  <th>Barang Masuk (kg)</th>
                  <th>Barang Keluar (kg)</th>
                  <th>Harga/kg</th>
                  <th>Total Bayar</th>
                  <th>Muatan</th>
                  <th>Tujuan</th>
                  <th>Operator</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td colSpan={20} className="text-center text-muted">
                      Tidak ada data penimbangan yang cocok dengan kriteria filter.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((tx) => (
                    <tr key={tx.id}>
                      <td>{new Date(tx.created_at_local).toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" })}</td>
                      <td className="font-semibold">{tx.weighing_type || "-"}</td>
                      <td className="font-semibold">{tx.warehouse_name || "-"}</td>
                      <td className="font-semibold" style={{ whiteSpace: "nowrap" }}>{tx.nomor_polisi}</td>
                      <td>{tx.nama_driver || "-"}</td>
                      <td>{tx.unit || "-"}</td>
                      <td>
                        <div className="font-semibold">{tx.customer_supplier || "-"}</div>
                        {tx.customer_address && (
                          <div style={{ fontSize: "0.75rem", color: "#64748b" }}>{tx.customer_address}</div>
                        )}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <span className={`badge-type badge-type--${tx.jenis_timbang}`}>
                          {tx.jenis_timbang === "gross"
                            ? tx.berat_tara_kg != null ? "Selesai" : "Timbang 1"
                            : "Timbang 2"}
                        </span>
                        {tx.manual_reason && <span className="badge badge--warning" style={{ marginLeft: "0.3rem" }} title={tx.manual_reason}>Manual</span>}
                      </td>
                      <td className="font-semibold" style={{ whiteSpace: "nowrap" }}>
                        {tx.berat_tara_kg != null ? (
                          <div style={{ display: "flex", flexDirection: "column", gap: "2px", lineHeight: 1.4 }}>
                            <span style={{ whiteSpace: "nowrap" }}>{weighLabels(tx.berat_kg, tx.berat_tara_kg)[0]}: {formatKg(tx.berat_kg)}</span>
                            <span style={{ whiteSpace: "nowrap" }}>{weighLabels(tx.berat_kg, tx.berat_tara_kg)[1]}: {formatKg(tx.berat_tara_kg)}</span>
                          </div>
                        ) : (
                          formatKg(tx.berat_kg)
                        )}
                      </td>
                      <td className="font-semibold" style={{ color: tx.berat_potongan_kg ? "#b45309" : "#64748b", whiteSpace: "nowrap" }}>
                        {Number(tx.berat_potongan_kg) ? formatKg(tx.berat_potongan_kg) : "-"}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{tx.berat_bersih_kg != null ? formatKg(tx.berat_bersih_kg) : "-"}</td>
                      {["in", "out"].map((direction) => (
                        <td key={direction} style={{ whiteSpace: "nowrap" }}>
                          {stockKg(tx, direction) != null ? (
                            <span className={`badge ${direction === "in" ? "badge--success" : "badge--warning"}`} title={STOCK_LABELS[direction]}>
                              {formatKg(stockKg(tx, direction))}
                            </span>
                          ) : "-"}
                        </td>
                      ))}
                      <td style={{ whiteSpace: "nowrap" }}>{tx.harga_per_kg ? formatRupiah(tx.harga_per_kg) : "-"}</td>
                      <td className="font-semibold" style={{ color: tx.total_harga ? "#059669" : "#64748b", whiteSpace: "nowrap" }}>
                        {tx.total_harga ? formatRupiah(tx.total_harga) : "-"}
                      </td>
                      <td>{tx.jenis_muatan || "-"}</td>
                      <td>{tx.tujuan || "-"}</td>
                      <td><span className="text-muted">{tx.operator || "device"}</span></td>
                      <td>
                        <span className={`sync-status-dot sync-status-dot--${tx.sync_status}`}>
                          {tx.sync_status === "synced" ? "Tersinkron" : "Lokal"}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button
                            type="button"
                            onClick={() => window.printTransaction?.(tx)}
                            className="btn-table-print"
                            title="Cetak Tiket Timbang (Thermal)"
                          >
                            Tiket
                          </button>
                          <button
                            type="button"
                            onClick={() => window.printKwitansi?.(tx)}
                            className="btn-table-kwitansi"
                            title="Cetak Kuitansi Formal"
                          >
                            Kuitansi
                          </button>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditClick(tx)}
                                className="btn-table-edit"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(tx)}
                                className="btn-table-delete"
                              >
                                Hapus
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      )}

      {cancelTx && (
        <CancelPendingDialog
          transaction={cancelTx}
          onClose={() => setCancelTx(null)}
          onCancelled={() => {
            setCancelTx(null);
            setSuccess("Timbang 1 dihapus dan alasannya dicatat.");
            loadHistory();
          }}
        />
      )}

      {/* Modal Edit */}
      {editingTx && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h3>Ubah Transaksi Timbang</h3>
            <p className="text-muted">Mengubah data untuk transaksi {editingTx.nomor_polisi}</p>
            <form onSubmit={handleEditSubmitClick} className="modal-form">
              <label>
                Nomor Polisi
                <input
                  type="text"
                  value={editForm.nomor_polisi}
                  onChange={(e) => setEditForm({ ...editForm, nomor_polisi: e.target.value })}
                  required
                />
              </label>

              <label>
                Nama Driver
                <input
                  type="text"
                  value={editForm.nama_driver}
                  onChange={(e) => setEditForm({ ...editForm, nama_driver: e.target.value })}
                />
              </label>

              <label>
                Arah Barang
                <select value={editForm.arah} onChange={(e) => setEditForm({ ...editForm, arah: e.target.value })}>
                  <option value="">Otomatis dari berat</option>
                  <option value="in">Barang Masuk (penerimaan)</option>
                  <option value="out">Barang Keluar (pengiriman)</option>
                </select>
              </label>

              <MasterField
                label="Jenis Muatan"
                value={editForm.jenis_muatan}
                names={masters.cargos.map((c) => c.name)}
                onChange={handleEditCargo}
              />

              <MasterField
                label="Tujuan"
                value={editForm.tujuan}
                names={[...masters.destinations, ...warehouses].map((d) => d.name)}
                onChange={(tujuan) => setEditForm({ ...editForm, tujuan })}
              />

              <MasterField
                label="Unit Kendaraan"
                value={editForm.unit}
                names={masters.units.map((u) => u.name)}
                onChange={(unit) => setEditForm({ ...editForm, unit })}
              />

              <MasterField
                label="Customer/Supplier"
                value={editForm.customer_supplier}
                names={masters.customers.map((c) => c.name)}
                onChange={handleEditCustomer}
              />

              <label>
                Alamat Customer / PT
                <input
                  type="text"
                  value={editForm.customer_address}
                  onChange={(e) => setEditForm({ ...editForm, customer_address: e.target.value })}
                />
              </label>

              <label>
                Harga per kg (Rp)
                <input
                  type="number"
                  step="any"
                  value={editForm.harga_per_kg}
                  onChange={(e) => setEditForm({ ...editForm, harga_per_kg: e.target.value })}
                  placeholder="Contoh: 2500"
                />
                {masterPrice(editForm.jenis_muatan) && (
                  <span className="text-muted">Harga master: {formatRupiah(masterPrice(editForm.jenis_muatan).price_per_kg)}</span>
                )}
              </label>

              <MasterField
                label="Jenis Timbangan"
                value={editForm.weighing_type}
                names={masters.weighingTypes.filter((t) => t.is_active).map((t) => t.name)}
                onChange={(weighing_type) => setEditForm({ ...editForm, weighing_type })}
              />

              <div className="modal-actions">
                <button type="button" onClick={() => setEditingTx(null)} className="btn-secondary">
                  Batal
                </button>
                <button type="submit" className="btn-primary">
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Reset Data */}
      {showResetModal && (
        <div className="modal-overlay" style={{ zIndex: 1100 }}>
          <div className="modal-content">
            <h3>Reset Data Timbangan</h3>
            <p style={{ color: "#ef4444", fontSize: "0.9rem", margin: "0.5rem 0 1.5rem 0", lineHeight: "1.4" }}>
              Tindakan ini akan menghapus semua data transaksi timbang secara permanen di database lokal (IndexedDB) dan database server untuk kriteria filter di bawah.
            </p>
            <div className="modal-form">
              <label>
                Dari Tanggal
                <input
                  type="date"
                  value={resetFilters.startDate}
                  onChange={(e) => setResetFilters({ ...resetFilters, startDate: e.target.value })}
                  required
                />
              </label>
              <label>
                Sampai Tanggal
                <input
                  type="date"
                  value={resetFilters.endDate}
                  onChange={(e) => setResetFilters({ ...resetFilters, endDate: e.target.value })}
                  required
                />
              </label>
              <label>
                Warehouse
                <select
                  value={resetFilters.warehouseId}
                  onChange={(e) => setResetFilters({ ...resetFilters, warehouseId: e.target.value })}
                >
                  <option value="">-- Semua Warehouse --</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="modal-actions" style={{ marginTop: "1rem" }}>
                <button type="button" onClick={() => setShowResetModal(false)} className="btn-secondary" disabled={isResetting}>
                  Batal
                </button>
                <button type="button" onClick={executeReset} className="btn-danger" disabled={isResetting}>
                  {isResetting ? "Mengahapus..." : "Ya, Hapus Permanen"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Kustom */}
      {confirmDialog && (
        <div className="modal-overlay" style={{ zIndex: 1200 }}>
          <div className="modal-content text-center">
            <h3>{confirmDialog.title}</h3>
            <p style={{ margin: "1rem 0", color: "#475569", lineHeight: "1.5" }}>
              {confirmDialog.message}
            </p>
            <div className="modal-actions" style={{ justifyContent: "center" }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConfirmDialog(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className={confirmDialog.type === "delete" ? "btn-danger" : "btn-primary"}
                onClick={confirmDialog.onConfirm}
              >
                {confirmDialog.type === "delete" ? "Ya, Hapus" : "Ya, Simpan"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
