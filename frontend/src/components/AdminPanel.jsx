"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL } from "../config/env";
import TareMasterPanel from "./TareMasterPanel";
import { cargoNameIn, currentPrice, localToday } from "../utils/priceList";
import { ROLE_CASH_MANAGE, ROLE_CASH_VIEW, ROLE_MANUAL, ROLE_VIEWER } from "../utils/access";

// Peran menentukan halaman yang dipakai; akses tambahan bisa digabung dengan Operator atau Pemantau.
const MAIN_ROLES = [
  ["Operator", "Operator (menimbang)"],
  [ROLE_CASH_MANAGE, "Kelola Cashflow (catat kas dan lihat laporan)"],
  [ROLE_VIEWER, "Pemantau (hanya melihat laporan)"],
  ["Admin", "Admin (semua akses)"],
];
const EXTRA_ROLES = [
  [ROLE_CASH_VIEW, "Lihat cashflow"],
  [ROLE_CASH_MANAGE, "Kelola cashflow (tambah, ubah, hapus)"],
  [ROLE_MANUAL, "Timbang manual (ketik berat saat listrik mati)"],
];
const emptyPrice = () => ({ id: null, warehouse: "", cargo_name: "", price_per_kg: "", effective_date: localToday(), note: "" });

// Pengelola kas tersimpan sebagai Pemantau + Kelola Cashflow, jadi tidak bisa menimbang.
const mainRoleOf = (roles = []) => {
  if (roles.includes(ROLE_VIEWER) && roles.includes(ROLE_CASH_MANAGE) && !roles.includes("Operator") && !roles.includes("Admin")) {
    return ROLE_CASH_MANAGE;
  }
  return ["Admin", "Operator", ROLE_VIEWER].find((role) => roles.includes(role)) || "Operator";
};
const extraRolesOf = (roles = []) => EXTRA_ROLES.map(([role]) => role).filter((role) => roles.includes(role));
const buildRoles = (main, extras = []) => {
  if (main === "Admin") return [main];
  if (main === ROLE_CASH_MANAGE) return [ROLE_VIEWER, ROLE_CASH_MANAGE];
  return [main, ...extras];
};

export default function AdminPanel({ userRole = [] }) {
  const isAdmin = userRole.includes("Admin");
  const operatorTabs = ["cargos", "units", "customers"];
  const [activeSubTab, setActiveSubTab] = useState(() => {
    if (typeof window !== "undefined") {
      const savedTab = localStorage.getItem("admin_active_subtab");
      return isAdmin ? (savedTab || "users") : (operatorTabs.includes(savedTab) ? savedTab : "cargos");
    }
    return isAdmin ? "users" : "cargos";
  });

  useEffect(() => {
    const handleStorageChange = () => {
      const val = localStorage.getItem("admin_active_subtab");
      if (val && val !== activeSubTab && (isAdmin || operatorTabs.includes(val))) {
        setActiveSubTab(val);
      }
    };
    window.addEventListener("storage", handleStorageChange);
    window.addEventListener("admin_subtab_changed", handleStorageChange);
    return () => {
      window.removeEventListener("storage", handleStorageChange);
      window.removeEventListener("admin_subtab_changed", handleStorageChange);
    };
  }, [activeSubTab, isAdmin]);

  useEffect(() => {
    localStorage.setItem("admin_active_subtab", activeSubTab);
  }, [activeSubTab]);

  useEffect(() => {
    if (!isAdmin && !operatorTabs.includes(activeSubTab)) setActiveSubTab("cargos");
  }, [activeSubTab, isAdmin]);
  const [users, setUsers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [cargos, setCargos] = useState([]);
  const [units, setUnits] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [weighingTypes, setWeighingTypes] = useState([]);
  const [scales, setScales] = useState([]);

  // Database Config State
  const [dbForm, setDbForm] = useState({
    ENGINE: "django.db.backends.postgresql",
    NAME: "",
    USER: "",
    PASSWORD: "",
    HOST: "",
    PORT: "",
  });
  const [showDbPassword, setShowDbPassword] = useState(false);

  // Loading & Error States
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Toast notification state
  const [toast, setToast] = useState(null); // { message, type: 'info' | 'warning' | 'error' | 'success' }

  const showToast = (message, type = "info") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const [showUserPassword, setShowUserPassword] = useState(false);

  // CRUD Forms State
  const [userForm, setUserForm] = useState({
    id: null,
    username: "",
    password: "",
    email: "",
    roles_write: ["Operator"],
    warehouse: "",
    weighing_scale: "",
  });

  const [warehouseForm, setWarehouseForm] = useState({
    id: null,
    name: "",
    code: "",
    address: "",
    checker_title: "",
    checker_name: "",
  });

  const [destinationForm, setDestinationForm] = useState({
    id: null,
    name: "",
  });

  const [cargoForm, setCargoForm] = useState({
    id: null,
    name: "",
  });

  const [unitForm, setUnitForm] = useState({ id: null, name: "", description: "", tarif_siang: "", tarif_malam: "", tarif_minggu: "" });
  const [customerForm, setCustomerForm] = useState({ id: null, name: "", type: "customer", contact: "", address: "" });
  const [weighingTypeForm, setWeighingTypeForm] = useState({
    id: null, name: "", description: "",
    deduction_percent: 0, require_driver: true, require_destination: true,
    require_cargo: true, require_customer: false, require_unit: false,
    max_weight_kg: 0, is_active: true,
  });

  const [scaleForm, setScaleForm] = useState({
    id: null, name: "", indicator_type: "CAS", baud_rate: 9600,
    data_bits: 8, stop_bits: 1, parity: "none", description: "", is_active: true
  });

  const [profilesList, setProfilesList] = useState([]);
  const [profileForm, setProfileForm] = useState({
    id: null,
    company_name: "",
    address: "",
    phone: "",
    email: "",
    website: "",
    npwp: "",
  });

  const [priceLists, setPriceLists] = useState([]);
  const [priceListForm, setPriceListForm] = useState(emptyPrice);


  const API_BASE = API_BASE_URL;
  const getHeaders = () => {
    const token = typeof window !== "undefined" ? (localStorage.getItem("user_token") || "") : "";
    return {
      "Content-Type": "application/json",
      Authorization: `Token ${token}`,
    };
  };
  const headers = getHeaders();

  // Fetch Data
  const fetchData = async () => {
    if (!isAdmin && !operatorTabs.includes(activeSubTab)) return;
    if (!navigator.onLine) {
      setError("Anda sedang offline. Tidak dapat memuat data master.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      if (activeSubTab === "users") {
        const [uRes, wRes, sRes, tRes] = await Promise.all([
          fetch(`${API_BASE}/users/`, { headers }),
          fetch(`${API_BASE}/warehouses/`, { headers }),
          fetch(`${API_BASE}/scales/`, { headers }),
          fetch(`${API_BASE}/weighing-types/`, { headers }),
        ]);
        if (tRes.ok) setWeighingTypes(await tRes.json());
        if (uRes.ok) setUsers(await uRes.json());
        if (wRes.ok) setWarehouses(await wRes.json());
        if (sRes.ok) setScales(await sRes.json());
      } else if (activeSubTab === "warehouses") {
        const res = await fetch(`${API_BASE}/warehouses/`, { headers });
        if (res.ok) setWarehouses(await res.json());
      } else if (activeSubTab === "destinations") {
        const res = await fetch(`${API_BASE}/destinations/`, { headers });
        if (res.ok) setDestinations(await res.json());
      } else if (activeSubTab === "cargos") {
        const res = await fetch(`${API_BASE}/cargos/`, { headers });
        if (res.ok) setCargos(await res.json());
      } else if (activeSubTab === "units") {
        const res = await fetch(`${API_BASE}/units/`, { headers });
        if (res.ok) setUnits(await res.json());
      } else if (activeSubTab === "customers") {
        const res = await fetch(`${API_BASE}/customers/`, { headers });
        if (res.ok) setCustomers(await res.json());
      } else if (activeSubTab === "weighing-types") {
        const res = await fetch(`${API_BASE}/weighing-types/`, { headers });
        if (res.ok) setWeighingTypes(await res.json());
      } else if (activeSubTab === "scales") {
        const res = await fetch(`${API_BASE}/scales/`, { headers });
        if (res.ok) setScales(await res.json());
      } else if (activeSubTab === "database") {
        const res = await fetch(`${API_BASE}/db-config/`, { headers });
        if (res.ok) setDbForm(await res.json());
      } else if (activeSubTab === "profile") {
        const res = await fetch(`${API_BASE}/site-profiles/`, { headers });
        if (res.ok) {
          const data = await res.json();
          setProfilesList(Array.isArray(data) ? data : (data.results || []));
        }
      } else if (activeSubTab === "price-list") {
        const [plRes, cRes, wRes] = await Promise.all([
          fetch(`${API_BASE}/price-lists/`, { headers }),
          fetch(`${API_BASE}/cargos/`, { headers }),
          fetch(`${API_BASE}/warehouses/`, { headers }),
        ]);
        if (wRes.ok) setWarehouses(await wRes.json());
        if (plRes.ok) {
          const data = await plRes.json();
          setPriceLists(Array.isArray(data) ? data : (data.results || []));
        }
        if (cRes.ok) setCargos(await cRes.json());
      }


    } catch (err) {
      setError("Gagal memuat data master.");
    } finally {
      setLoading(false);
    }
  };

  const handleDatabaseSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/db-config/`, {
        method: "POST",
        headers,
        body: JSON.stringify(dbForm),
      });

      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData.detail || "Gagal menyimpan konfigurasi database.");
      }

      setSuccess(resData.detail || "Konfigurasi database berhasil disimpan dan diterapkan.");
      
      // Reload database config
      const getRes = await fetch(`${API_BASE}/db-config/`, { headers });
      if (getRes.ok) setDbForm(await getRes.json());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [activeSubTab, isAdmin]);

  // Handle CRUD untuk User
  const mainRole = mainRoleOf(userForm.roles_write);
  const handleUserSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    try {
      const isEdit = !!userForm.id;
      const url = isEdit ? `${API_BASE}/users/${userForm.id}/` : `${API_BASE}/users/`;
      const method = isEdit ? "PATCH" : "POST";

      const payload = {
        username: userForm.username,
        email: userForm.email,
        roles_write: userForm.roles_write,
        profile: {
          warehouse: userForm.warehouse ? Number(userForm.warehouse) : null,
          weighing_scale: userForm.weighing_scale && mainRole !== ROLE_VIEWER ? Number(userForm.weighing_scale) : null,
          // Admin tidak dibatasi.
          weighing_types: userForm.roles_write.includes("Operator") ? userForm.weighing_types || [] : [],
        },
      };
      if (userForm.password) {
        payload.password = userForm.password;
      }

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || errData.profile?.[0] || errData.username?.[0] || errData.roles_write?.[0] || "Gagal menyimpan user.");
      }

      setSuccess(isEdit ? "User berhasil diperbarui." : "User berhasil ditambahkan.");
      setUserForm({ id: null, username: "", password: "", email: "", roles_write: ["Operator"], warehouse: "", weighing_scale: "" });
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUserDelete = async (id) => {
    if (!confirm("Apakah Anda yakin ingin menghapus user ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/users/${id}/`, { method: "DELETE", headers });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.detail || "Gagal menghapus user.");
      }
      setSuccess("User berhasil dihapus.");
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Handle CRUD untuk Warehouse
  const handleWarehouseSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    try {
      const isEdit = !!warehouseForm.id;
      const url = isEdit ? `${API_BASE}/warehouses/${warehouseForm.id}/` : `${API_BASE}/warehouses/`;
      const method = isEdit ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify({
          name: warehouseForm.name,
          code: warehouseForm.code,
          address: warehouseForm.address,
          checker_title: warehouseForm.checker_title,
          checker_name: warehouseForm.checker_name,
        }),
      });

      if (!res.ok) throw new Error("Gagal menyimpan data warehouse.");

      setSuccess(isEdit ? "Warehouse berhasil diperbarui." : "Warehouse berhasil ditambahkan.");
      setWarehouseForm({ id: null, name: "", code: "", address: "", checker_title: "", checker_name: "" });
      window.dispatchEvent(new Event("warehouses_updated"));
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleWarehouseDelete = async (id) => {
    if (!confirm("Apakah Anda yakin ingin menghapus warehouse ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/warehouses/${id}/`, { method: "DELETE", headers });
      if (!res.ok) throw new Error("Gagal menghapus warehouse.");
      setSuccess("Warehouse berhasil dihapus.");
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Handle CRUD untuk Destination
  const handleDestinationSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    try {
      const isEdit = !!destinationForm.id;
      const url = isEdit ? `${API_BASE}/destinations/${destinationForm.id}/` : `${API_BASE}/destinations/`;
      const method = isEdit ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify({ name: destinationForm.name }),
      });

      if (!res.ok) throw new Error("Gagal menyimpan tujuan.");

      setSuccess(isEdit ? "Tujuan berhasil diperbarui." : "Tujuan berhasil ditambahkan.");
      setDestinationForm({ id: null, name: "" });
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDestinationDelete = async (id) => {
    if (!confirm("Apakah Anda yakin ingin menghapus tujuan ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/destinations/${id}/`, { method: "DELETE", headers });
      if (!res.ok) throw new Error("Gagal menghapus tujuan.");
      setSuccess("Tujuan berhasil dihapus.");
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Handle CRUD untuk Cargo
  const handleCargoSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    try {
      const isEdit = !!cargoForm.id;
      const url = isEdit ? `${API_BASE}/cargos/${cargoForm.id}/` : `${API_BASE}/cargos/`;
      const method = isEdit ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers,
        body: JSON.stringify({ name: cargoForm.name }),
      });

      if (!res.ok) throw new Error("Gagal menyimpan muatan.");

      setSuccess(isEdit ? "Muatan berhasil diperbarui." : "Muatan berhasil ditambahkan.");
      setCargoForm({ id: null, name: "" });
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCargoDelete = async (id) => {
    if (!confirm("Apakah Anda yakin ingin menghapus muatan ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/cargos/${id}/`, { method: "DELETE", headers });
      if (!res.ok) throw new Error("Gagal menghapus muatan.");
      setSuccess("Muatan berhasil dihapus.");
      fetchData();
    } catch (err) {
      setError(err.message);
    }
  };

  // Handle CRUD untuk Unit
  const handleUnitSubmit = async (e) => {
    e.preventDefault(); setError(""); setSuccess("");
    try {
      const isEdit = !!unitForm.id;
      const url = isEdit ? `${API_BASE}/units/${unitForm.id}/` : `${API_BASE}/units/`;
      const res = await fetch(url, { method: isEdit ? "PUT" : "POST", headers, body: JSON.stringify({
        name: unitForm.name, description: unitForm.description,
        tarif_siang: unitForm.tarif_siang || 0, tarif_malam: unitForm.tarif_malam || 0, tarif_minggu: unitForm.tarif_minggu || 0,
      }) });
      if (!res.ok) throw new Error("Gagal menyimpan unit.");
      setSuccess(isEdit ? "Unit diperbarui." : "Unit ditambahkan.");
      setUnitForm({ id: null, name: "", description: "", tarif_siang: "", tarif_malam: "", tarif_minggu: "" });
      fetchData();
    } catch (err) { setError(err.message); }
  };

  const handleUnitDelete = async (id) => {
    if (!confirm("Hapus unit ini?")) return;
    setError(""); setSuccess("");
    try {
      await fetch(`${API_BASE}/units/${id}/`, { method: "DELETE", headers });
      setSuccess("Unit dihapus."); fetchData();
    } catch (err) { setError(err.message); }
  };

  // Handle CRUD untuk Customer/Supplier
  const handleCustomerSubmit = async (e) => {
    e.preventDefault(); setError(""); setSuccess("");
    try {
      const isEdit = !!customerForm.id;
      const url = isEdit ? `${API_BASE}/customers/${customerForm.id}/` : `${API_BASE}/customers/`;
      const res = await fetch(url, { method: isEdit ? "PUT" : "POST", headers, body: JSON.stringify(customerForm) });
      if (!res.ok) throw new Error("Gagal menyimpan customer/supplier.");
      setSuccess(isEdit ? "Customer/Supplier diperbarui." : "Customer/Supplier ditambahkan.");
      setCustomerForm({ id: null, name: "", type: "customer", contact: "", address: "" });
      fetchData();
    } catch (err) { setError(err.message); }
  };

  const handleCustomerDelete = async (id) => {
    if (!confirm("Hapus customer/supplier ini?")) return;
    setError(""); setSuccess("");
    try {
      await fetch(`${API_BASE}/customers/${id}/`, { method: "DELETE", headers });
      setSuccess("Customer/Supplier dihapus."); fetchData();
    } catch (err) { setError(err.message); }
  };

  // Handle CRUD untuk Jenis Timbangan
  const handleWeighingTypeSubmit = async (e) => {
    e.preventDefault(); setError(""); setSuccess("");
    try {
      const isEdit = !!weighingTypeForm.id;
      const url = isEdit ? `${API_BASE}/weighing-types/${weighingTypeForm.id}/` : `${API_BASE}/weighing-types/`;
      const payload = { ...weighingTypeForm };
      delete payload.id;
      const res = await fetch(url, { method: isEdit ? "PUT" : "POST", headers, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error("Gagal menyimpan jenis timbangan.");
      setSuccess(isEdit ? "Jenis Timbangan diperbarui." : "Jenis Timbangan ditambahkan.");
      setWeighingTypeForm({ id: null, name: "", description: "", deduction_percent: 0, require_driver: true, require_destination: true, require_cargo: true, require_customer: false, require_unit: false, max_weight_kg: 0, is_active: true });
      fetchData();
    } catch (err) { setError(err.message); }
  };

  const handleWeighingTypeDelete = async (id) => {
    if (!confirm("Hapus jenis timbangan ini?")) return;
    setError(""); setSuccess("");
    try {
      await fetch(`${API_BASE}/weighing-types/${id}/`, { method: "DELETE", headers });
      setSuccess("Jenis Timbangan dihapus."); fetchData();
    } catch (err) { setError(err.message); }
  };

  // Handle CRUD untuk Alat Timbangan
  const handleScaleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    try {
      const isEdit = !!scaleForm.id;
      const url = isEdit ? `${API_BASE}/scales/${scaleForm.id}/` : `${API_BASE}/scales/`;
      const payload = { ...scaleForm };
      delete payload.id;

      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers,
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error("Gagal menyimpan data alat timbangan.");

      showToast(isEdit ? "Alat Timbangan diperbarui." : "Alat Timbangan ditambahkan.", "success");
      setSuccess(isEdit ? "Alat Timbangan diperbarui." : "Alat Timbangan ditambahkan.");
      setScaleForm({
        id: null, name: "", indicator_type: "CAS", baud_rate: 9600,
        data_bits: 8, stop_bits: 1, parity: "none", description: "", is_active: true
      });
      fetchData();
    } catch (err) {
      setError(err.message);
      showToast(err.message, "error");
    }
  };

  const handleScaleDelete = async (id) => {
    if (!confirm("Hapus alat timbangan ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/scales/${id}/`, { method: "DELETE", headers });
      if (!res.ok) throw new Error("Gagal menghapus alat timbangan.");
      showToast("Alat Timbangan berhasil dihapus.", "success");
      setSuccess("Alat Timbangan dihapus.");
      fetchData();
    } catch (err) {
      setError(err.message);
      showToast(err.message, "error");
    }
  };

  // Handle Submit Profil Perusahaan (Pemilik Timbangan)
  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setLoading(true);
    try {
      const isEdit = !!profileForm.id;
      const url = isEdit ? `${API_BASE}/site-profiles/${profileForm.id}/` : `${API_BASE}/site-profiles/`;
      const payload = { ...profileForm };
      if (!isEdit) delete payload.id;
      const res = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: getHeaders(),
        body: JSON.stringify(payload),
      });

      let data = null;
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try {
          data = await res.json();
        } catch (_) {}
      }

      if (!res.ok) {
        let errMessage = "Gagal menyimpan profil perusahaan.";
        if (data && typeof data === "object") {
          if (data.detail) {
            errMessage = data.detail;
          } else {
            const fieldErrors = Object.entries(data)
              .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
              .join(" | ");
            if (fieldErrors) errMessage = fieldErrors;
          }
        } else {
          errMessage = `Server mengembalikan status ${res.status} (${res.statusText || "Error"})`;
        }
        throw new Error(errMessage);
      }

      setProfileForm({ id: null, company_name: "", address: "", phone: "", email: "", website: "", npwp: "" });
      const msg = isEdit ? "Profil perusahaan berhasil diperbarui." : "Profil perusahaan berhasil ditambahkan.";
      setSuccess(msg);
      showToast(msg, "success");
      fetchData();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("site_profile_updated"));
      }
    } catch (err) {
      setError(err.message);
      showToast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const handleProfileDelete = async (id) => {
    if (!confirm("Hapus profil perusahaan ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/site-profiles/${id}/`, {
        method: "DELETE",
        headers: getHeaders(),
      });
      if (!res.ok) {
        let errMsg = "Gagal menghapus profil perusahaan.";
        try {
          const d = await res.json();
          if (d?.detail) errMsg = d.detail;
        } catch (_) {}
        throw new Error(errMsg);
      }
      showToast("Profil perusahaan berhasil dihapus.", "success");
      setSuccess("Profil perusahaan dihapus.");
      fetchData();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("site_profile_updated"));
      }
    } catch (err) {
      setError(err.message);
      showToast(err.message, "error");
    }
  };

  const handlePriceListSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    try {
      if (!priceListForm.cargo_name.trim()) throw new Error("Jenis muatan wajib dipilih atau diisi.");
      if (!priceListForm.price_per_kg || Number(priceListForm.price_per_kg) <= 0) {
        throw new Error("Harga per kg harus lebih besar dari 0.");
      }
      if (!priceListForm.effective_date) throw new Error("Tanggal berlaku efektif wajib diisi.");

      const isEdit = !!priceListForm.id;
      const url = isEdit ? `${API_BASE}/price-lists/${priceListForm.id}/` : `${API_BASE}/price-lists/`;
      const method = isEdit ? "PUT" : "POST";
      const payload = {
        warehouse: priceListForm.warehouse || null,
        cargo_name: priceListForm.cargo_name.trim(),
        price_per_kg: parseFloat(priceListForm.price_per_kg),
        effective_date: priceListForm.effective_date,
        note: priceListForm.note ? priceListForm.note.trim() : "",
      };

      const res = await fetch(url, {
        method,
        headers: getHeaders(),
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let errMsg = "Gagal menyimpan master harga.";
        try {
          const d = await res.json();
          if (d?.detail) errMsg = d.detail;
          else if (typeof d === "object") errMsg = Object.entries(d).map(([k, v]) => `${k}: ${v}`).join(", ");
        } catch (_) {}
        throw new Error(errMsg);
      }

      showToast(isEdit ? "Master harga berhasil diperbarui." : "Master harga berhasil ditambahkan.", "success");
      setSuccess(isEdit ? "Master harga diperbarui." : "Master harga ditambahkan.");
      setPriceListForm(emptyPrice());
      fetchData();
    } catch (err) {
      setError(err.message);
      showToast(err.message, "error");
    }
  };

  const handlePriceListDelete = async (id) => {
    if (!confirm("Apakah Anda yakin ingin menghapus data master harga ini?")) return;
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API_BASE}/price-lists/${id}/`, {
        method: "DELETE",
        headers: getHeaders(),
      });
      if (!res.ok) throw new Error("Gagal menghapus data harga.");
      showToast("Master harga berhasil dihapus.", "success");
      setSuccess("Master harga dihapus.");
      fetchData();
    } catch (err) {
      setError(err.message);
      showToast(err.message, "error");
    }
  };


  return (

    <div className="admin-panel">
      <header className="history-dashboard__header">
        <h2>{isAdmin ? "Panel Administrasi Master Data" : "Kelola Data Operasional"}</h2>
        <p>{isAdmin ? "Kelola user, konfigurasi, dan data master jembatan timbang" : "Kelola customer, muatan, dan unit kendaraan"}</p>
      </header>

      {/* Sub Tab Menu */}
      <div className="navbar__tabs">
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "users" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("users")}
        >
          Kelola User
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "warehouses" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("warehouses")}
        >
          Kelola Gudang (Warehouse)
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "destinations" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("destinations")}
        >
          Kelola Tujuan
        </button>
        <button
          type="button"
          className={`navbar__tab ${activeSubTab === "cargos" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("cargos")}
        >
          Kelola Muatan
        </button>
        {isAdmin && (
          <button type="button" className={`navbar__tab ${activeSubTab === "tare" ? "navbar__tab--active" : ""}`} onClick={() => setActiveSubTab("tare")}>
            Master Tara
          </button>
        )}
        <button
          type="button"
          className={`navbar__tab ${activeSubTab === "units" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("units")}
        >
          Kelola Unit
        </button>
        <button
          type="button"
          className={`navbar__tab ${activeSubTab === "customers" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("customers")}
        >
          Kelola Customer/Supplier
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "weighing-types" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("weighing-types")}
        >
          Jenis Timbangan
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "scales" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("scales")}
        >
          Alat Timbangan
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "profile" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("profile")}
        >
          Profil Perusahaan
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "price-list" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("price-list")}
        >
          Master Harga
        </button>
        <button
          hidden={!isAdmin}
          type="button"
          className={`navbar__tab ${activeSubTab === "database" ? "navbar__tab--active" : ""}`}
          onClick={() => setActiveSubTab("database")}
        >
          Konfigurasi Database
        </button>
      </div>


      {error && <div className="alert alert--error" style={{ marginBottom: "1rem" }}>{error}</div>}
      {success && <div className="alert alert--success" style={{ marginBottom: "1rem" }}>{success}</div>}

      {loading && <p className="text-muted">Sedang memproses data...</p>}

      {/* SECTION KELOLA USER */}
      {isAdmin && !loading && activeSubTab === "users" && (
        <div className="admin-split">
          {/* Form Create/Edit User */}
          <form onSubmit={handleUserSubmit} className="weighing-form admin-card">
            <h3>{userForm.id ? "Edit User" : "Tambah User Baru"}</h3>
            
            <label>
              Username
              <input
                type="text"
                value={userForm.username}
                onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                required
              />
            </label>

            <label>
              Password {userForm.id && <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(kosongkan jika tidak ingin diubah)</span>}
              <div style={{ position: "relative" }}>
                <input
                  type={showUserPassword ? "text" : "password"}
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  required={!userForm.id}
                  style={{ paddingRight: "45px" }}
                />
                <button
                  type="button"
                  onClick={() => setShowUserPassword(!showUserPassword)}
                  className="btn-toggle-password"
                >
                  {showUserPassword ? (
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

            <label>
              Email
              <input
                type="email"
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              />
            </label>

            <label>
              Role / Peran
              <select
                value={mainRole}
                onChange={(e) => setUserForm({ ...userForm, roles_write: buildRoles(e.target.value) })}
              >
                {MAIN_ROLES.map(([role, label]) => <option key={role} value={role}>{label}</option>)}
              </select>
            </label>

            {(mainRole === "Operator" || mainRole === ROLE_VIEWER) && (
              <fieldset className="admin-access">
                <legend>Akses Tambahan</legend>
                {EXTRA_ROLES.filter(([role]) => mainRole === "Operator" || role === ROLE_CASH_VIEW).map(([role, label]) => {
                  const extras = extraRolesOf(userForm.roles_write);
                  return (
                    <label key={role}>
                      <input
                        type="checkbox"
                        checked={extras.includes(role)}
                        onChange={(e) => setUserForm({
                          ...userForm,
                          roles_write: buildRoles(mainRole, e.target.checked ? [...extras, role] : extras.filter((item) => item !== role)),
                        })}
                      />
                      {label}
                    </label>
                  );
                })}
                <small>Perubahan akses tampil setelah user keluar lalu masuk lagi.</small>
              </fieldset>
            )}

            <label>
              Gudang
              <select
                value={userForm.warehouse}
                onChange={(e) => setUserForm({ ...userForm, warehouse: e.target.value })}
                required={userForm.roles_write.includes("Operator")}
              >
                <option value="">{userForm.roles_write.includes(ROLE_VIEWER) ? "Semua gudang" : "-- Tanpa Gudang --"}</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
            </label>

            {!userForm.roles_write.includes(ROLE_VIEWER) && <label>
              Alat Timbang Operator
              <select
                value={userForm.weighing_scale}
                onChange={(e) => setUserForm({ ...userForm, weighing_scale: e.target.value })}
                required={userForm.roles_write.includes("Operator")}
              >
                <option value="">-- Pilih satu alat timbang --</option>
                {scales.map((scale) => (
                  <option key={scale.id} value={scale.id} disabled={!scale.is_active}>
                    {scale.name}{scale.is_active ? "" : " (Nonaktif, aktifkan di Alat Timbangan)"}
                  </option>
                ))}
              </select>
            </label>}

            {userForm.roles_write.includes("Operator") && (
              <fieldset className="admin-access">
                <legend>Akses Jenis Timbangan</legend>
                {weighingTypes.map((type) => (
                  <label key={type.id}>
                    <input
                      type="checkbox"
                      checked={(userForm.weighing_types || []).includes(type.id)}
                      onChange={(e) => {
                        const current = userForm.weighing_types || [];
                        setUserForm({
                          ...userForm,
                          weighing_types: e.target.checked ? [...current, type.id] : current.filter((id) => id !== type.id),
                        });
                      }}
                    />
                    {type.name}
                  </label>
                ))}
                <small>
                  {(userForm.weighing_types || []).length === 0
                    ? "Tidak ada yang dicentang: operator boleh memakai semua jenis."
                    : "Operator hanya bisa memakai yang dicentang."}
                </small>
              </fieldset>
            )}

            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {userForm.id && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setUserForm({ id: null, username: "", password: "", email: "", roles_write: ["Operator"], warehouse: "", weighing_scale: "" })}
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* List User */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Warehouse</th>
                  <th>Alat Timbang</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="font-semibold">{u.username}</td>
                    <td>{u.email || "-"}</td>
                    <td>
                      <span className={`badge-type badge-type--${u.roles?.includes("Admin") ? "gross" : "tare"}`}>
                        {u.roles?.join(", ")}
                      </span>
                    </td>
                    <td>{u.profile?.warehouse_name || "-"}</td>
                    <td>{u.profile?.weighing_scale_name || "-"}</td>
                    <td>
                      <div className="table-actions">
                        <button
                          type="button"
                          className="btn-table-edit"
                          onClick={() => setUserForm({
                            id: u.id,
                            username: u.username,
                            password: "",
                            email: u.email || "",
                            roles_write: buildRoles(mainRoleOf(u.roles), extraRolesOf(u.roles)),
                            warehouse: u.profile?.warehouse || "",
                            weighing_scale: u.profile?.weighing_scale || "",
                            weighing_types: u.profile?.weighing_types || [],
                          })}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-table-delete"
                          onClick={() => handleUserDelete(u.id)}
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION KELOLA WAREHOUSE */}
      {isAdmin && !loading && activeSubTab === "warehouses" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleWarehouseSubmit} className="weighing-form admin-card">
            <h3>{warehouseForm.id ? "Edit Gudang" : "Tambah Gudang baru"}</h3>
            <label>
              Nama Gudang
              <input
                type="text"
                value={warehouseForm.name}
                onChange={(e) => setWarehouseForm({ ...warehouseForm, name: e.target.value })}
                required
              />
            </label>
            <label>
              Kode Gudang
              <input
                type="text"
                value={warehouseForm.code}
                onChange={(e) => setWarehouseForm({ ...warehouseForm, code: e.target.value })}
                placeholder="misal: WH-UTARA"
              />
            </label>
            <label>
              Alamat Gudang (tercetak di bukti timbang dan kuitansi)
              <textarea
                rows={2}
                maxLength={120}
                value={warehouseForm.address}
                onChange={(e) => setWarehouseForm({ ...warehouseForm, address: e.target.value })}
                placeholder="Kosong: ikut alamat perusahaan"
              />
            </label>
            <label>
              Nama tanda tangan ketiga
              <input
                type="text"
                maxLength={100}
                value={warehouseForm.checker_name}
                onChange={(e) => setWarehouseForm({ ...warehouseForm, checker_name: e.target.value })}
                placeholder="Kosong: ikut pengaturan cetakan"
              />
            </label>
            <label>
              Jabatan tanda tangan ketiga
              <input
                type="text"
                maxLength={50}
                value={warehouseForm.checker_title}
                onChange={(e) => setWarehouseForm({ ...warehouseForm, checker_title: e.target.value })}
                placeholder="misal: Checker"
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {warehouseForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setWarehouseForm({ id: null, name: "", code: "", address: "", checker_title: "", checker_name: "" })}>
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* List */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Gudang</th>
                  <th>Kode Gudang</th>
                  <th>Alamat</th>
                  <th>Tanda Tangan Ketiga</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => (
                  <tr key={w.id}>
                    <td className="font-semibold">{w.name}</td>
                    <td>{w.code || "-"}</td>
                    <td>{w.address || "-"}</td>
                    <td>{w.checker_name ? `${w.checker_name}${w.checker_title ? ` (${w.checker_title})` : ""}` : "-"}</td>
                    <td>
                      <div className="table-actions">
                        <button
                          type="button"
                          className="btn-table-edit"
                          onClick={() => setWarehouseForm({
                            id: w.id,
                            name: w.name,
                            code: w.code || "",
                            address: w.address || "",
                            checker_title: w.checker_title || "",
                            checker_name: w.checker_name || "",
                          })}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-table-delete"
                          onClick={() => handleWarehouseDelete(w.id)}
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION KELOLA TUJUAN */}
      {isAdmin && !loading && activeSubTab === "destinations" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleDestinationSubmit} className="weighing-form admin-card">
            <h3>{destinationForm.id ? "Edit Tujuan" : "Tambah Tujuan Baru"}</h3>
            <label>
              Nama Lokasi Tujuan
              <input
                type="text"
                value={destinationForm.name}
                onChange={(e) => setDestinationForm({ ...destinationForm, name: e.target.value })}
                required
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {destinationForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setDestinationForm({ id: null, name: "" })}>
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* List */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Lokasi Tujuan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {destinations.map((d) => (
                  <tr key={d.id}>
                    <td className="font-semibold">{d.name}</td>
                    <td>
                      <div className="table-actions">
                        <button
                          type="button"
                          className="btn-table-edit"
                          onClick={() => setDestinationForm({ id: d.id, name: d.name })}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-table-delete"
                          onClick={() => handleDestinationDelete(d.id)}
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION KELOLA MUATAN */}
      {!loading && activeSubTab === "cargos" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleCargoSubmit} className="weighing-form admin-card">
            <h3>{cargoForm.id ? "Edit Muatan" : "Tambah Muatan Baru"}</h3>
            <label>
              Nama Jenis Muatan
              <input
                type="text"
                value={cargoForm.name}
                onChange={(e) => setCargoForm({ ...cargoForm, name: e.target.value })}
                required
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {cargoForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setCargoForm({ id: null, name: "" })}>
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* List */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Jenis Muatan</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {cargos.map((c) => (
                  <tr key={c.id}>
                    <td className="font-semibold">{c.name}</td>
                    <td>
                      <div className="table-actions">
                        <button
                          type="button"
                          className="btn-table-edit"
                          onClick={() => setCargoForm({ id: c.id, name: c.name })}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn-table-delete"
                          onClick={() => handleCargoDelete(c.id)}
                        >
                          Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TOAST NOTIFICATION */}
      {toast && (
        <div style={{
          position: "fixed",
          top: "1.5rem",
          right: "1.5rem",
          zIndex: 9999,
          minWidth: "320px",
          maxWidth: "460px",
          background: toast.type === "error" ? "#fef2f2" : toast.type === "warning" ? "#fff7ed" : toast.type === "success" ? "#f0fdf4" : "#eff6ff",
          border: `1.5px solid ${toast.type === "error" ? "#fca5a5" : toast.type === "warning" ? "#fdba74" : toast.type === "success" ? "#86efac" : "#93c5fd"}`,
          borderRadius: "12px",
          padding: "1rem 1.2rem",
          boxShadow: "0 8px 32px rgba(37,99,235,0.13)",
          display: "flex",
          alignItems: "flex-start",
          gap: "0.75rem",
          animation: "slideInRight 0.3s ease",
        }}>
          <div style={{ flex: 1 }}>
            <p style={{
              margin: 0,
              fontWeight: 600,
              fontSize: "0.9rem",
              color: toast.type === "error" ? "#991b1b" : toast.type === "warning" ? "#9a3412" : toast.type === "success" ? "#166534" : "#1e40af",
            }}>
              {toast.type === "error" ? "Terjadi Kesalahan" : toast.type === "warning" ? "Validasi Gagal" : toast.type === "success" ? "Berhasil" : "Informasi"}
            </p>
            <p style={{ margin: "0.2rem 0 0 0", fontSize: "0.85rem", color: "#475569", lineHeight: 1.4 }}>{toast.message}</p>
          </div>
          <button onClick={() => setToast(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", fontSize: "1rem", padding: 0, lineHeight: 1 }}>✕</button>
        </div>
      )}

      {isAdmin && activeSubTab === "tare" && <TareMasterPanel />}

      {/* SECTION UNIT */}
      {!loading && activeSubTab === "units" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleUnitSubmit} className="weighing-form admin-card">
            <h3>{unitForm.id ? "Edit Unit" : "Tambah Unit Kendaraan"}</h3>
            <label>
              Nama Unit
              <input value={unitForm.name} onChange={e => setUnitForm({ ...unitForm, name: e.target.value })} required placeholder="misal: Fuso, Tronton" />
            </label>
            <label>
              Keterangan <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(opsional)</span>
              <input value={unitForm.description} onChange={e => setUnitForm({ ...unitForm, description: e.target.value })} placeholder="Deskripsi singkat" />
            </label>
            {[["tarif_siang", "Tarif 06.00-16.00 (Rp)"], ["tarif_malam", "Tarif 16.00-06.00 (Rp)"], ["tarif_minggu", "Tarif Minggu (Rp)"]].map(([key, label]) => (
              <label key={key}>
                {label}
                <input type="number" min="0" step="500" value={unitForm[key]} onChange={e => setUnitForm({ ...unitForm, [key]: e.target.value })} placeholder="0 = tanpa tarif" />
              </label>
            ))}
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {unitForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setUnitForm({ id: null, name: "", description: "", tarif_siang: "", tarif_malam: "", tarif_minggu: "" })}>Batal</button>
              )}
            </div>
          </form>

          {/* Table */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Unit</th>
                  <th>Keterangan</th>
                  <th>Tarif siang / malam / Minggu</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {units.length === 0 ? (
                  <tr><td colSpan={4} className="text-center text-muted" style={{ padding: "2rem" }}>Belum ada data unit. Tambahkan unit kendaraan baru di form sebelah.</td></tr>
                ) : (
                  units.map(u => (
                    <tr key={u.id}>
                      <td className="font-semibold">{u.name}</td>
                      <td><span className="text-muted">{u.description || "-"}</span></td>
                      <td>{[u.tarif_siang, u.tarif_malam, u.tarif_minggu].map((v) => Number(v || 0).toLocaleString("id-ID")).join(" / ")}</td>
                      <td>
                        <div className="table-actions">
                          <button type="button" className="btn-table-edit" onClick={() => setUnitForm({ id: u.id, name: u.name, description: u.description || "", tarif_siang: Number(u.tarif_siang) || "", tarif_malam: Number(u.tarif_malam) || "", tarif_minggu: Number(u.tarif_minggu) || "" })}>Edit</button>
                          <button type="button" className="btn-table-delete" onClick={() => handleUnitDelete(u.id)}>Hapus</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION CUSTOMER/SUPPLIER */}
      {!loading && activeSubTab === "customers" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleCustomerSubmit} className="weighing-form admin-card">
            <h3>{customerForm.id ? "Edit Customer/Supplier" : "Tambah Customer/Supplier"}</h3>
            <p style={{ fontSize: "0.82rem", color: "#64748b", marginBottom: "1rem", lineHeight: 1.5, background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "8px", padding: "0.6rem 0.8rem" }}>
              Data yang diisi di sini akan muncul sebagai pilihan <strong>dropdown</strong> di halaman <strong>Penimbangan</strong>, lengkap dengan alamat yang terisi otomatis.
            </p>
            <label>
              Nama PT / Customer <span style={{ color: "red" }}>*</span>
              <input value={customerForm.name} onChange={e => setCustomerForm({ ...customerForm, name: e.target.value })} required placeholder="Nama perusahaan / perorangan" />
            </label>
            <label>
              Tipe
              <select value={customerForm.type} onChange={e => setCustomerForm({ ...customerForm, type: e.target.value })}>
                <option value="customer">Customer</option>
                <option value="supplier">Supplier</option>
                <option value="both">Customer &amp; Supplier</option>
              </select>
            </label>
            <label>
              Kontak <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(opsional)</span>
              <input value={customerForm.contact} onChange={e => setCustomerForm({ ...customerForm, contact: e.target.value })} placeholder="No. telp / email" />
            </label>
            <label>
              Alamat Lengkap <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(akan auto-fill di form timbang)</span>
              <textarea
                value={customerForm.address}
                onChange={e => setCustomerForm({ ...customerForm, address: e.target.value })}
                placeholder="Jl. Contoh No. 1, Kota, Provinsi"
                rows={3}
                style={{ width: "100%", padding: "0.5rem 0.75rem", border: "1px solid #cbd5e1", borderRadius: "8px", fontSize: "0.9rem", resize: "vertical", fontFamily: "inherit", boxSizing: "border-box" }}
              />
            </label>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {customerForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setCustomerForm({ id: null, name: "", type: "customer", contact: "", address: "" })}>Batal</button>
              )}
            </div>
          </form>

          {/* Table */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Tipe</th>
                  <th>Kontak</th>
                  <th>Alamat</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {customers.length === 0 ? (
                  <tr><td colSpan={5} className="text-center text-muted" style={{ padding: "2rem" }}>Belum ada data. Tambahkan customer/supplier baru di form sebelah.</td></tr>
                ) : (
                  customers.map(c => (
                    <tr key={c.id}>
                      <td className="font-semibold">{c.name}</td>
                      <td>
                        <span className={`badge-type badge-type--${c.type === "customer" ? "tare" : c.type === "supplier" ? "gross" : "tare"}`} style={{
                          background: c.type === "customer" ? "#dbeafe" : c.type === "supplier" ? "#dcfce7" : "#fef9c3",
                          color: c.type === "customer" ? "#1e40af" : c.type === "supplier" ? "#166534" : "#854d0e",
                        }}>
                          {c.type === "customer" ? "Customer" : c.type === "supplier" ? "Supplier" : "Keduanya"}
                        </span>
                      </td>
                      <td><span className="text-muted">{c.contact || "-"}</span></td>
                      <td><span className="text-muted">{c.address || "-"}</span></td>
                      <td>
                        <div className="table-actions">
                          <button type="button" className="btn-table-edit" onClick={() => setCustomerForm({ id: c.id, name: c.name, type: c.type, contact: c.contact || "", address: c.address || "" })}>Edit</button>
                          <button type="button" className="btn-table-delete" onClick={() => handleCustomerDelete(c.id)}>Hapus</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION JENIS TIMBANGAN */}
      {isAdmin && !loading && activeSubTab === "weighing-types" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleWeighingTypeSubmit} className="weighing-form admin-card">
            <h3>{weighingTypeForm.id ? "Edit Jenis Timbangan" : "Tambah Jenis Timbangan"}</h3>
            <label>
              Nama Jenis Timbangan
              <input value={weighingTypeForm.name} onChange={e => setWeighingTypeForm({ ...weighingTypeForm, name: e.target.value })} required placeholder="misal: Kelapa Sawit, Pupuk" />
            </label>
            <label>
              Deskripsi <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(opsional)</span>
              <input value={weighingTypeForm.description} onChange={e => setWeighingTypeForm({ ...weighingTypeForm, description: e.target.value })} placeholder="Keterangan singkat" />
            </label>
            <label>
              Potongan Berat Otomatis (%)
              <input type="number" min="0" max="100" step="0.01" value={weighingTypeForm.deduction_percent} onChange={e => setWeighingTypeForm({ ...weighingTypeForm, deduction_percent: e.target.value })} placeholder="0 = tidak ada potongan" />
              <small style={{ color: "#64748b", fontSize: "0.78rem" }}>Berat Bersih = (Berat Isi − Berat Kosong) × (1 - %/100)</small>
            </label>
            <label>
              Batas Berat Maks (kg)
              <input type="number" min="0" step="1" value={weighingTypeForm.max_weight_kg} onChange={e => setWeighingTypeForm({ ...weighingTypeForm, max_weight_kg: e.target.value })} placeholder="0 = tidak dibatasi" />
            </label>

            <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "8px", padding: "1rem", marginTop: "0.5rem" }}>
              <p style={{ fontWeight: 600, marginBottom: "0.6rem", fontSize: "0.88rem", color: "#1e40af" }}>Field Wajib Diisi Operator</p>
              {[
                ["require_driver", "Nama Driver"],
                ["require_destination", "Tujuan"],
                ["require_cargo", "Jenis Muatan"],
                ["require_customer", "Customer/Supplier"],
                ["require_unit", "Jenis Unit Kendaraan"],
              ].map(([key, label]) => (
                <label key={key} style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "0.5rem", fontWeight: 400, marginBottom: "0.35rem", fontSize: "0.88rem" }}>
                  <input type="checkbox" checked={weighingTypeForm[key]} onChange={e => setWeighingTypeForm({ ...weighingTypeForm, [key]: e.target.checked })} style={{ width: "auto", accentColor: "#2563eb" }} />
                  {label}
                </label>
              ))}
            </div>

            <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "0.5rem", fontWeight: 400, marginTop: "0.75rem", fontSize: "0.88rem" }}>
              <input type="checkbox" checked={weighingTypeForm.is_active} onChange={e => setWeighingTypeForm({ ...weighingTypeForm, is_active: e.target.checked })} style={{ width: "auto", accentColor: "#2563eb" }} />
              <span>Aktif <span style={{ color: "#64748b", fontWeight: 400 }}>(tampil di form timbang operator)</span></span>
            </label>

            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {weighingTypeForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setWeighingTypeForm({ id: null, name: "", description: "", deduction_percent: 0, require_driver: true, require_destination: true, require_cargo: true, require_customer: false, require_unit: false, max_weight_kg: 0, is_active: true })}>Batal</button>
              )}
            </div>
          </form>

          {/* Table */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Jenis Timbangan</th>
                  <th>Potongan</th>
                  <th>Maks (kg)</th>
                  <th>Field Wajib</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {weighingTypes.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-muted" style={{ padding: "2rem" }}>Belum ada jenis timbangan. Tambahkan di form sebelah.</td></tr>
                ) : (
                  weighingTypes.map(wt => (
                    <tr key={wt.id}>
                      <td>
                        <span className="font-semibold">{wt.name}</span>
                        {wt.description && <div className="text-muted" style={{ fontSize: "0.78rem", marginTop: "2px" }}>{wt.description}</div>}
                      </td>
                      <td>
                        {Number(wt.deduction_percent) > 0
                          ? <span style={{ background: "#fff7ed", color: "#b45309", padding: "2px 8px", borderRadius: "99px", fontSize: "0.78rem", fontWeight: 700 }}>{wt.deduction_percent}%</span>
                          : <span className="text-muted">-</span>}
                      </td>
                      <td className="text-muted">
                        {Number(wt.max_weight_kg) > 0 ? `${Number(wt.max_weight_kg).toLocaleString("id-ID")} kg` : "-"}
                      </td>
                      <td>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "3px" }}>
                          {wt.require_driver && <span style={{ background: "#eff6ff", color: "#1d4ed8", padding: "1px 6px", borderRadius: "99px", fontSize: "0.72rem", fontWeight: 600 }}>Driver</span>}
                          {wt.require_destination && <span style={{ background: "#eff6ff", color: "#1d4ed8", padding: "1px 6px", borderRadius: "99px", fontSize: "0.72rem", fontWeight: 600 }}>Tujuan</span>}
                          {wt.require_cargo && <span style={{ background: "#eff6ff", color: "#1d4ed8", padding: "1px 6px", borderRadius: "99px", fontSize: "0.72rem", fontWeight: 600 }}>Muatan</span>}
                          {wt.require_customer && <span style={{ background: "#eff6ff", color: "#1d4ed8", padding: "1px 6px", borderRadius: "99px", fontSize: "0.72rem", fontWeight: 600 }}>Customer</span>}
                          {wt.require_unit && <span style={{ background: "#eff6ff", color: "#1d4ed8", padding: "1px 6px", borderRadius: "99px", fontSize: "0.72rem", fontWeight: 600 }}>Unit</span>}
                          {!wt.require_driver && !wt.require_destination && !wt.require_cargo && !wt.require_customer && !wt.require_unit && <span className="text-muted">-</span>}
                        </div>
                      </td>
                      <td>
                        <span style={{
                          background: wt.is_active ? "#dcfce7" : "#f1f5f9",
                          color: wt.is_active ? "#166534" : "#64748b",
                          padding: "2px 10px", borderRadius: "99px", fontSize: "0.78rem", fontWeight: 700
                        }}>
                          {wt.is_active ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button type="button" className="btn-table-edit" onClick={() => setWeighingTypeForm({ id: wt.id, name: wt.name, description: wt.description || "", deduction_percent: wt.deduction_percent, require_driver: wt.require_driver, require_destination: wt.require_destination, require_cargo: wt.require_cargo, require_customer: wt.require_customer, require_unit: wt.require_unit, max_weight_kg: wt.max_weight_kg, is_active: wt.is_active })}>Edit</button>
                          <button type="button" className="btn-table-delete" onClick={() => handleWeighingTypeDelete(wt.id)}>Hapus</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION ALAT TIMBANGAN */}
      {isAdmin && !loading && activeSubTab === "scales" && (
        <div className="admin-split">
          {/* Form */}
          <form onSubmit={handleScaleSubmit} className="weighing-form admin-card">
            <h3>{scaleForm.id ? "Edit Alat Timbangan" : "Tambah Alat Timbangan"}</h3>
            <label>
              Nama Alat Timbangan
              <input value={scaleForm.name} onChange={e => setScaleForm({ ...scaleForm, name: e.target.value })} required placeholder="misal: Jembatan Timbang 01" />
            </label>
            <label>
              Tipe Indikator (Protokol Serial)
              <select value={scaleForm.indicator_type} onChange={e => setScaleForm({ ...scaleForm, indicator_type: e.target.value })}>
                <option value="CAS">CAS (Format Detail)</option>
                <option value="GSC">GSC (Format Sederhana)</option>
                <option value="UMUM">Umum (merek lain, uji dulu di lapangan)</option>
              </select>
            </label>
            <label>
              Baud Rate
              <select value={scaleForm.baud_rate} onChange={e => setScaleForm({ ...scaleForm, baud_rate: Number(e.target.value) })}>
                {[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map(rate => (
                  <option key={rate} value={rate}>{rate}</option>
                ))}
              </select>
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
              <label>
                Data Bits
                <select value={scaleForm.data_bits} onChange={e => setScaleForm({ ...scaleForm, data_bits: Number(e.target.value) })}>
                  <option value={7}>7</option>
                  <option value={8}>8</option>
                </select>
              </label>
              <label>
                Stop Bits
                <select value={scaleForm.stop_bits} onChange={e => setScaleForm({ ...scaleForm, stop_bits: Number(e.target.value) })}>
                  <option value={1}>1</option>
                  <option value={2}>2</option>
                </select>
              </label>
            </div>
            <label>
              Parity
              <select value={scaleForm.parity} onChange={e => setScaleForm({ ...scaleForm, parity: e.target.value })}>
                <option value="none">None</option>
                <option value="even">Even</option>
                <option value="odd">Odd</option>
              </select>
            </label>
            <label>
              Keterangan <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(opsional)</span>
              <input value={scaleForm.description} onChange={e => setScaleForm({ ...scaleForm, description: e.target.value })} placeholder="Keterangan singkat" />
            </label>
            <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "0.5rem", fontWeight: 400, marginTop: "0.5rem", fontSize: "0.88rem" }}>
              <input type="checkbox" checked={scaleForm.is_active} onChange={e => setScaleForm({ ...scaleForm, is_active: e.target.checked })} style={{ width: "auto", accentColor: "#2563eb" }} />
              <span>Aktif <span style={{ color: "#64748b", fontWeight: 400 }}>(bisa digunakan operator)</span></span>
            </label>

            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>Simpan</button>
              {scaleForm.id && (
                <button type="button" className="btn-secondary" onClick={() => setScaleForm({ id: null, name: "", indicator_type: "CAS", baud_rate: 9600, data_bits: 8, stop_bits: 1, parity: "none", description: "", is_active: true })}>Batal</button>
              )}
            </div>
          </form>

          {/* Table */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Alat Timbangan</th>
                  <th>Protokol</th>
                  <th>Spesifikasi Serial</th>
                  <th>Keterangan</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {scales.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-muted" style={{ padding: "2rem" }}>Belum ada alat timbangan. Daftarkan di form sebelah.</td></tr>
                ) : (
                  scales.map(sc => (
                    <tr key={sc.id}>
                      <td className="font-semibold">{sc.name}</td>
                      <td>
                        <span className={`badge-type badge-type--${sc.indicator_type === "CAS" ? "gross" : "tare"}`} style={{
                          background: sc.indicator_type === "CAS" ? "#eff6ff" : "#fef3c7",
                          color: sc.indicator_type === "CAS" ? "#1e40af" : "#d97706"
                        }}>
                          {{ CAS: "CAS (Detail)", GSC: "GSC (Sederhana)", UMUM: "Umum" }[sc.indicator_type] || sc.indicator_type}
                        </span>
                      </td>
                      <td>
                        <code style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: "4px", fontSize: "0.82rem" }}>
                          {sc.baud_rate} baud, {sc.data_bits}N{sc.stop_bits}, parity={sc.parity}
                        </code>
                      </td>
                      <td><span className="text-muted" style={{ fontSize: "0.85rem" }}>{sc.description || "-"}</span></td>
                      <td>
                        <span style={{
                          background: sc.is_active ? "#dcfce7" : "#f1f5f9",
                          color: sc.is_active ? "#166534" : "#64748b",
                          padding: "2px 10px", borderRadius: "99px", fontSize: "0.78rem", fontWeight: 700
                        }}>
                          {sc.is_active ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button type="button" className="btn-table-edit" onClick={() => setScaleForm({ id: sc.id, name: sc.name, indicator_type: sc.indicator_type, baud_rate: sc.baud_rate, data_bits: sc.data_bits, stop_bits: sc.stop_bits, parity: sc.parity, description: sc.description || "", is_active: sc.is_active })}>Edit</button>
                          <button type="button" className="btn-table-delete" onClick={() => handleScaleDelete(sc.id)}>Hapus</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION KONFIGURASI DATABASE */}
      {isAdmin && !loading && activeSubTab === "database" && (
        <div className="admin-card admin-card--narrow">
          <h3>Konfigurasi Database Utama</h3>
          
          <form onSubmit={handleDatabaseSubmit} className="weighing-form">
            <label>
              Engine Database
              <select
                value={dbForm.ENGINE}
                onChange={(e) => setDbForm({ ...dbForm, ENGINE: e.target.value })}
                required
              >
                <option value="django.db.backends.postgresql">PostgreSQL (Recomended)</option>
                <option value="django.db.backends.sqlite3">SQLite (Development)</option>
                <option value="django.db.backends.mysql">MySQL</option>
                <option value="django.db.backends.oracle">Oracle</option>
              </select>
            </label>

            <label>
              Nama Database / Path File (SQLite)
              <input
                type="text"
                value={dbForm.NAME}
                onChange={(e) => setDbForm({ ...dbForm, NAME: e.target.value })}
                placeholder="misal: jembatan_timbang / db.sqlite3"
                required
              />
            </label>

            {dbForm.ENGINE !== "django.db.backends.sqlite3" && (
              <>
                <label>
                  Username Database
                  <input
                    type="text"
                    value={dbForm.USER}
                    onChange={(e) => setDbForm({ ...dbForm, USER: e.target.value })}
                    placeholder="misal: postgres"
                  />
                </label>

                <label>
                  Password Database
                  <div style={{ position: "relative" }}>
                    <input
                      type={showDbPassword ? "text" : "password"}
                      value={dbForm.PASSWORD}
                      onChange={(e) => setDbForm({ ...dbForm, PASSWORD: e.target.value })}
                      placeholder="Masukkan password database"
                      style={{ paddingRight: "45px" }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowDbPassword(!showDbPassword)}
                      className="btn-toggle-password"
                    >
                      {showDbPassword ? (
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

                <label>
                  Host Database
                  <input
                    type="text"
                    value={dbForm.HOST}
                    onChange={(e) => setDbForm({ ...dbForm, HOST: e.target.value })}
                    placeholder="misal: localhost / 127.0.0.1"
                  />
                </label>

                <label>
                  Port Database
                  <input
                    type="text"
                    value={dbForm.PORT}
                    onChange={(e) => setDbForm({ ...dbForm, PORT: e.target.value })}
                    placeholder="misal: 5432"
                  />
                </label>
              </>
            )}

            <div style={{ marginTop: "1.5rem" }}>
              <button type="submit" className="btn-primary" style={{ width: "100%", height: "46px" }}>
                Tes Koneksi & Simpan Konfigurasi
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SECTION PROFIL PERUSAHAAN (PEMILIK TIMBANGAN) */}
      {isAdmin && !loading && activeSubTab === "profile" && (
        <div className="admin-split">
          {/* Form Create / Edit */}
          <form onSubmit={handleProfileSubmit} className="weighing-form admin-card">
            <h3>{profileForm.id ? "Edit Profil Perusahaan" : "Tambah Profil Perusahaan"}</h3>
            <p style={{ fontSize: "0.82rem", color: "#64748b", marginBottom: "1rem", lineHeight: 1.5, background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "8px", padding: "0.6rem 0.8rem" }}>
              Data profil PT ini akan muncul sebagai pilihan <strong>dropdown Nama PT</strong> di form timbang, dan alamatnya otomatis terisi pada transaksi serta kop kwitansi.
            </p>

            <label>
              Nama Perusahaan / PT <span style={{ color: "red" }}>*</span>
              <input
                type="text"
                required
                value={profileForm.company_name}
                onChange={(e) => setProfileForm({ ...profileForm, company_name: e.target.value })}
                placeholder="Contoh: PT. SAWIT MAKMUR ABADI"
              />
            </label>

            <label>
              Alamat Lengkap PT
              <textarea
                rows={3}
                value={profileForm.address}
                onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                placeholder="Jl. Industri Raya No. 45, Sentul, Bogor"
                style={{
                  width: "100%",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  fontFamily: "inherit",
                  fontSize: "0.95rem",
                  resize: "vertical",
                  boxSizing: "border-box"
                }}
              />
            </label>

            <label>
              Nomor Telepon / WhatsApp
              <input
                type="text"
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                placeholder="Contoh: (021) 8765432"
              />
            </label>

            <label>
              Email Resmi <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(opsional)</span>
              <input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                placeholder="Contoh: info@perusahaan.co.id"
              />
            </label>

            <label>
              NPWP Perusahaan <span style={{ fontSize: "0.8rem", color: "#64748b" }}>(opsional)</span>
              <input
                type="text"
                value={profileForm.npwp}
                onChange={(e) => setProfileForm({ ...profileForm, npwp: e.target.value })}
                placeholder="Contoh: 01.234.567.8-901.000"
              />
            </label>

            <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
              <button type="submit" className="btn-primary" style={{ flex: 1 }}>
                Simpan
              </button>
              {profileForm.id && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setProfileForm({ id: null, company_name: "", address: "", phone: "", email: "", website: "", npwp: "" })}
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          {/* Table Daftar PT */}
          <div className="history-dashboard__table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Nama Perusahaan / PT</th>
                  <th>Alamat</th>
                  <th>Kontak / Telepon</th>
                  <th>Email</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {profilesList.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center text-muted" style={{ padding: "2rem" }}>
                      Belum ada data profil perusahaan. Silakan tambahkan melalui form di samping.
                    </td>
                  </tr>
                ) : (
                  profilesList.map((p) => (
                    <tr key={p.id}>
                      <td className="font-semibold">{p.company_name}</td>
                      <td>
                        <span style={{ fontSize: "0.85rem", color: "#475569", whiteSpace: "pre-line" }}>
                          {p.address || "-"}
                        </span>
                      </td>
                      <td>{p.phone || "-"}</td>
                      <td>{p.email || "-"}</td>
                      <td>
                        <div className="table-actions">
                          <button
                            type="button"
                            className="btn-table-edit"
                            onClick={() => setProfileForm({
                              id: p.id,
                              company_name: p.company_name,
                              address: p.address || "",
                              phone: p.phone || "",
                              email: p.email || "",
                              website: p.website || "",
                              npwp: p.npwp || "",
                            })}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn-table-delete"
                            onClick={() => handleProfileDelete(p.id)}
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION MASTER HARGA */}
      {isAdmin && !loading && activeSubTab === "price-list" && (() => {
        const todayStr = localToday();

        return (
          <div className="admin-split">
            {/* Form Master Harga */}
            <form onSubmit={handlePriceListSubmit} className="weighing-form admin-card">
              <h3>{priceListForm.id ? "Edit Master Harga" : "Tambah Master Harga"}</h3>
              <p style={{ fontSize: "0.85rem", color: "#64748b", marginTop: "-0.5rem", marginBottom: "1rem" }}>
                Harga khusus gudang dipakai lebih dulu. Gudang tanpa harga sendiri memakai harga Semua gudang.
              </p>

              <label>
                Gudang
                <select
                  value={priceListForm.warehouse}
                  onChange={(e) => setPriceListForm({ ...priceListForm, warehouse: e.target.value })}
                >
                  <option value="">Semua gudang</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              </label>

              <label>
                Jenis Muatan <span style={{ color: "red" }}>*</span>
                {cargos.length > 0 || priceListForm.cargo_name ? (
                  <select
                    value={priceListForm.cargo_name}
                    onChange={(e) => setPriceListForm({ ...priceListForm, cargo_name: e.target.value })}
                    required
                  >
                    <option value="">-- Pilih Jenis Muatan --</option>
                    {priceListForm.cargo_name && !cargos.some((c) => c.name === priceListForm.cargo_name) && (
                      <option value={priceListForm.cargo_name}>{priceListForm.cargo_name} (tidak ada di Kelola Muatan)</option>
                    )}
                    {cargos.map((c) => (
                      <option key={c.id} value={c.name}>{c.name}</option>
                    ))}
                  </select>
                ) : (
                  <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.84rem", color: "#ef4444", fontStyle: "italic" }}>
                    Belum ada jenis muatan. Tambahkan terlebih dahulu di bagian <strong>Kelola Muatan</strong>.
                  </p>
                )}
              </label>

              <label>
                Harga per Kg (Rp) <span style={{ color: "red" }}>*</span>
                <input
                  type="number"
                  placeholder="misal: 2800"
                  value={priceListForm.price_per_kg}
                  onChange={(e) => setPriceListForm({ ...priceListForm, price_per_kg: e.target.value })}
                  min="0"
                  step="any"
                  required
                />
              </label>

              <label>
                Tanggal Mulai Berlaku <span style={{ color: "red" }}>*</span>
                <input
                  type="date"
                  value={priceListForm.effective_date}
                  onChange={(e) => setPriceListForm({ ...priceListForm, effective_date: e.target.value })}
                  required
                />
                <span style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "0.2rem" }}>
                  Harga otomatis berlaku untuk transaksi pada atau setelah tanggal ini.
                </span>
              </label>

              <label>
                Catatan / Keterangan (Opsional)
                <input
                  type="text"
                  placeholder="misal: Harga penetapan Disbun Okt 2026"
                  value={priceListForm.note}
                  onChange={(e) => setPriceListForm({ ...priceListForm, note: e.target.value })}
                />
              </label>

              <div style={{ display: "flex", gap: "0.5rem", marginTop: "1rem" }}>
                <button type="submit" className="btn-primary" style={{ flex: 1 }}>
                  {priceListForm.id ? "Perbarui Harga" : "Simpan Harga"}
                </button>
                {priceListForm.id && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setPriceListForm(emptyPrice())}
                  >
                    Batal
                  </button>
                )}
              </div>
            </form>

            {/* Table Daftar Master Harga */}
            <div className="history-dashboard__table-container">
              <table className="history-table">
                <thead>
                  <tr>
                    <th>Gudang</th>
                    <th>Jenis Muatan</th>
                    <th>Harga / kg</th>
                    <th>Berlaku Mulai</th>
                    <th>Status</th>
                    <th>Catatan</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {priceLists.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="text-center text-muted" style={{ padding: "2rem" }}>
                        Belum ada data master harga. Silakan tambahkan harga per jenis muatan melalui form di samping.
                      </td>
                    </tr>
                  ) : (
                    priceLists.map((p) => {
                      const isFuture = p.effective_date > todayStr;
                      const isActive = !isFuture && currentPrice(priceLists, p.cargo_name, p.warehouse)?.id === p.id;

                      return (
                        <tr key={p.id}>
                          <td>{p.warehouse_name || "Semua gudang"}</td>
                          <td className="font-semibold">{p.cargo_name}</td>
                          <td style={{ fontWeight: "700", color: "#0f172a" }}>
                            Rp {Number(p.price_per_kg).toLocaleString("id-ID")}
                          </td>
                          <td>{p.effective_date.split("-").reverse().join("/")}</td>
                          <td>
                            {isFuture ? (
                              <span style={{ background: "#fef3c7", color: "#92400e", padding: "0.25rem 0.6rem", borderRadius: "9999px", fontSize: "0.75rem", fontWeight: "600" }}>
                                Akan Datang
                              </span>
                            ) : isActive ? (
                              <span style={{ background: "#dcfce7", color: "#166534", padding: "0.25rem 0.6rem", borderRadius: "9999px", fontSize: "0.75rem", fontWeight: "600" }}>
                                Aktif
                              </span>
                            ) : (
                              <span style={{ background: "#f1f5f9", color: "#64748b", padding: "0.25rem 0.6rem", borderRadius: "9999px", fontSize: "0.75rem" }}>
                                Riwayat
                              </span>
                            )}
                          </td>
                          <td>
                            <span style={{ fontSize: "0.85rem", color: "#475569" }}>
                              {p.note || "-"}
                            </span>
                          </td>
                          <td>
                            <div className="table-actions">
                              <button
                                type="button"
                                className="btn-table-edit"
                                onClick={() => setPriceListForm({
                                  id: p.id,
                                  warehouse: p.warehouse ?? "",
                                  cargo_name: cargoNameIn(cargos, p.cargo_name),
                                  price_per_kg: Number(p.price_per_kg),
                                  effective_date: p.effective_date,
                                  note: p.note || "",
                                })}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn-table-delete"
                                onClick={() => handlePriceListDelete(p.id)}
                              >
                                Hapus
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

    </div>
  );

}
