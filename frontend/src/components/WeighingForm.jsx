"use client";

import { useRef, useState, useEffect } from "react";
import { v4 as uuidv4 } from "uuid";
import { saveTransactionLocally, db } from "../db/db";
import { API_BASE_URL } from "../config/env";
import { inScope } from "../utils/access";
import { formatKg, formatRupiah } from "../utils/format";
import ManualWeighPanel, { emptyManual } from "./ManualWeighPanel";
import { priceFor } from "../utils/priceList";
import { STOCK_LABELS, guessDirection } from "../utils/stock";

function getLocalISOString(date = new Date()) {
  const tzOffset = -date.getTimezoneOffset();
  const diff = tzOffset >= 0 ? '+' : '-';
  const pad = (num) => String(num).padStart(2, '0');

  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  const ms = String(date.getMilliseconds()).padStart(3, '0');

  const timezoneHour = pad(Math.floor(Math.abs(tzOffset) / 60));
  const timezoneMinute = pad(Math.abs(tzOffset) % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}.${ms}${diff}${timezoneHour}:${timezoneMinute}`;
}

// Format angka ke format ribuan bertitik Indonesia (misal: 2500 -> 2.500)
function formatNumberWithDots(val) {
  if (val === null || val === undefined || val === "") return "";
  let str = String(val).trim();
  if (typeof val === "number") {
    return val % 1 === 0
      ? val.toLocaleString("id-ID")
      : val.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  }
  if (str.endsWith(".00")) str = str.slice(0, -3);

  const hasComma = str.includes(",");
  const parts = str.split(",");
  const integerDigits = parts[0].replace(/\D/g, "");
  if (!integerDigits && !hasComma) return "";
  const formattedInteger = integerDigits ? Number(integerDigits).toLocaleString("id-ID") : "0";
  if (hasComma) {
    const decimalDigits = (parts[1] || "").replace(/\D/g, "").slice(0, 2);
    return parts[1] !== undefined ? `${formattedInteger},${decimalDigits}` : `${formattedInteger},`;
  }
  return formattedInteger;
}

// Parse string bertitik Indonesia kembali menjadi angka numeric murni
function parseNumberFromDots(val) {
  if (!val) return 0;
  const str = String(val).trim();
  const parts = str.split(",");
  const integerDigits = parts[0].replace(/\D/g, "");
  const decimalDigits = parts.length > 1 ? parts[1].replace(/\D/g, "") : "";
  const numStr = decimalDigits ? `${integerDigits || "0"}.${decimalDigits}` : (integerDigits || "0");
  const num = parseFloat(numStr);
  return isNaN(num) ? 0 : num;
}

export default function WeighingForm({ lockedWeight, operatorUsername, onSaved, userWarehouse, warehouseScope = "", selectedPendingTransaction, allowManual = false, scalePanel, scalePanelFirst }) {
  // Gudang tujuan awal = gudang milik pengguna (tetap bisa diganti).
  const defaultTujuan = userWarehouse?.name || "";
  const [form, setForm] = useState({
    nomor_polisi: "",
    nama_driver: "",
    jenis_muatan: "",
    tujuan: "",
    jenis_timbang: "gross",
    arah: "in",
    unit: "",
    customer_supplier: "",
    customer_address: "",
    harga_per_kg: "",
    weighing_type: "",
    deduction_percent: 0,
    site_profile_id: null,
    site_profile_name: "",
    site_profile_address: "",
    site_profile_phone: "",
    site_profile_npwp: "",
  });

  useEffect(() => {
    if (defaultTujuan) setForm((prev) => (prev.tujuan ? prev : { ...prev, tujuan: defaultTujuan }));
  }, [defaultTujuan]);

  // Kursor langsung di Nomor Polisi. Di layar sentuh tidak, supaya keyboard tidak muncul sendiri.
  const plateRef = useRef(null);
  const focusPlate = () => {
    if (window.matchMedia("(pointer: fine)").matches) plateRef.current?.focus({ preventScroll: true });
  };
  useEffect(focusPlate, []);

  const [destinations, setDestinations] = useState([]);
  const [cargos, setCargos] = useState([]);
  const [units, setUnits] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [siteProfiles, setSiteProfiles] = useState([]);
  const [weighingTypes, setWeighingTypes] = useState([]);
  const [selectedWeighingType, setSelectedWeighingType] = useState(null);
  const [priceLists, setPriceLists] = useState([]);
  const [activeCycle, setActiveCycle] = useState(null);
  const [tareMasters, setTareMasters] = useState([]);
  // "" = timbang dua kali; "masuk" / "keluar" = timbang satu kali dengan master tara.
  const [singleMode, setSingleMode] = useState("");
  const [masterDataError, setMasterDataError] = useState("");

  const API_BASE = API_BASE_URL;
  const userToken = typeof window !== "undefined" ? localStorage.getItem("user_token") : "";

  // Ambil semua data master (offline-first via IndexedDB, lalu sync dari server)
  useEffect(() => {
    const fetchMasterData = async () => {
      try {
        // 1. Load dari IndexedDB (offline-first)
        const localDest = await db.destinations.toArray();
        const localCargo = await db.cargos.toArray();
        const localUnits = await db.units.toArray();
        const localCustomers = await db.customers.toArray();
        const localSiteProfiles = await db.site_profiles.toArray();
        const localWeighingTypes = await db.weighing_types.toArray();
        const localPrices = await db.price_lists?.toArray?.() || [];
        setTareMasters(await db.tare_masters.toArray());

        if (localDest.length > 0) setDestinations(localDest);
        if (localCargo.length > 0) setCargos(localCargo);
        if (localUnits.length > 0) setUnits(localUnits);
        if (localCustomers.length > 0) setCustomers(localCustomers);
        if (localSiteProfiles.length > 0) setSiteProfiles(localSiteProfiles);
        if (localWeighingTypes.length > 0) setWeighingTypes(localWeighingTypes);
        if (localPrices.length > 0) setPriceLists(localPrices);

        // 2. Jika online, update dari server
        if (navigator.onLine && userToken) {
          const masterEndpoints = [
            "destinations",
            "cargos",
            "units",
            "customers",
            "weighing-types",
            "site-profiles",
            "price-lists",
            "tare-masters",
          ];
          const masterResults = await Promise.allSettled(
            masterEndpoints.map((endpoint) =>
              fetch(`${API_BASE}/${endpoint}/`, {
                headers: { Authorization: `Token ${userToken}` },
              })
            )
          );
          const [destRes, cargoRes, unitRes, custRes, wtRes, spRes, plRes, tareRes] = masterResults.map(
            (result) => result.status === "fulfilled" ? result.value : null
          );
          const failedEndpoints = masterResults.flatMap((result, index) => {
            if (result.status === "rejected") {
              console.error(`Gagal menghubungi API /${masterEndpoints[index]}/:`, result.reason);
              return [masterEndpoints[index]];
            }
            if (!result.value.ok) {
              console.error(`API /${masterEndpoints[index]}/ mengembalikan HTTP ${result.value.status}`);
              return [masterEndpoints[index]];
            }
            return [];
          });
          setMasterDataError(
            failedEndpoints.length
              ? `Sebagian data master gagal dimuat: ${failedEndpoints.join(", ")}. Data yang tersedia tetap ditampilkan.`
              : ""
          );

          if (destRes.ok) {
            const destList = await destRes.json();
            await db.destinations.clear();
            if (destList.length > 0) await db.destinations.bulkAdd(destList);
            setDestinations(destList);
          }
          if (cargoRes.ok) {
            const cargoList = await cargoRes.json();
            await db.cargos.clear();
            if (cargoList.length > 0) await db.cargos.bulkAdd(cargoList);
            setCargos(cargoList);
          }
          if (unitRes.ok) {
            const unitList = await unitRes.json();
            await db.units.clear();
            if (unitList.length > 0) await db.units.bulkAdd(unitList);
            setUnits(unitList);
          }
          if (custRes.ok) {
            const custList = await custRes.json();
            await db.customers.clear();
            if (custList.length > 0) await db.customers.bulkAdd(custList);
            setCustomers(custList);
          }
          if (spRes?.ok) {
            const rawSp = await spRes.json();
            const spList = Array.isArray(rawSp) ? rawSp : (rawSp?.results || []);
            await db.site_profiles.clear();
            if (spList.length > 0) await db.site_profiles.bulkAdd(spList);
            setSiteProfiles(spList);
          }
          if (wtRes.ok) {
            const wtList = await wtRes.json();
            await db.weighing_types.clear();
            if (wtList.length > 0) await db.weighing_types.bulkAdd(wtList);
            setWeighingTypes(wtList);
          }
          if (plRes?.ok) {
            const rawPl = await plRes.json();
            const plList = Array.isArray(rawPl) ? rawPl : (rawPl?.results || []);
            if (db.price_lists) {
              await db.price_lists.clear();
              if (plList.length > 0) await db.price_lists.bulkAdd(plList);
            }
            setPriceLists(plList);
          }
          if (tareRes?.ok) {
            const tareList = await tareRes.json();
            await db.tare_masters.clear();
            if (tareList.length > 0) await db.tare_masters.bulkAdd(tareList);
            setTareMasters(tareList);
          }
        }

      } catch (err) {
        console.error("Gagal memuat data master:", err);
      }
    };
    fetchMasterData();
    // Perbarui data master begitu koneksi kembali.
    window.addEventListener("online", fetchMasterData);
    return () => window.removeEventListener("online", fetchMasterData);
  }, []);

  // Periksa secara aktif jika kendaraan memiliki transaksi menggantung (belum in/out)
  useEffect(() => {
    let active = true;
    const checkActiveCycle = async () => {
      const cleanPlate = form.nomor_polisi.trim().toUpperCase();
      if (!cleanPlate) {
        if (active) setActiveCycle(null);
        return;
      }

      try {
        const tx = await db.weighing_transactions
          .where("nomor_polisi")
          .equals(cleanPlate)
          .filter(t => inScope(t, warehouseScope) && t.jenis_timbang === "gross" && t.berat_tara_kg == null && t.berat_bersih_kg == null && t.pasangan == null)
          .first();

        if (active) {
          if (tx) {
            setActiveCycle(tx);
            // Cari konfigurasi jenis timbangan sebelumnya
            const prevWT = weighingTypes.find(wt => wt.name === tx.weighing_type);
            if (prevWT) setSelectedWeighingType(prevWT);

            // Isi otomatis field input dari timbangan masuk sebelumnya
            setForm(prev => ({
              ...prev,
              nama_driver: prev.nama_driver || tx.nama_driver || "",
              jenis_muatan: prev.jenis_muatan || tx.jenis_muatan || "",
              tujuan: (prev.tujuan !== defaultTujuan && prev.tujuan) || tx.tujuan || defaultTujuan,
              jenis_timbang: tx.jenis_timbang === "gross" ? "tare" : "gross",
              arah: tx.arah || prev.arah,
              unit: prev.unit || tx.unit || "",
              customer_supplier: prev.customer_supplier || tx.customer_supplier || "",
              customer_address: prev.customer_address || tx.customer_address || "",
              harga_per_kg: prev.harga_per_kg || formatNumberWithDots(Number(tx.harga_per_kg) || ""),
              weighing_type: prev.weighing_type || tx.weighing_type || "",
              deduction_percent: tx.deduction_percent || 0,
              site_profile_id: prev.site_profile_id || tx.site_profile_id || null,
              site_profile_name: prev.site_profile_name || tx.site_profile_name || "",
              site_profile_address: prev.site_profile_address || tx.site_profile_address || "",
              site_profile_phone: prev.site_profile_phone || tx.site_profile_phone || "",
              site_profile_npwp: prev.site_profile_npwp || tx.site_profile_npwp || "",
            }));
          } else {
            setActiveCycle(null);
          }
        }
      } catch (err) {
        console.error("Gagal memeriksa transaksi aktif:", err);
      }
    };

    checkActiveCycle();

    return () => {
      active = false;
    };
  }, [form.nomor_polisi, weighingTypes]);

  useEffect(() => {
    if (!selectedPendingTransaction) return;
    const tx = selectedPendingTransaction;
    setActiveCycle(tx);
    const previousType = weighingTypes.find((item) => item.name === tx.weighing_type) || null;
    if (previousType) setSelectedWeighingType(previousType);
    setForm((previous) => ({
      ...previous,
      nomor_polisi: tx.nomor_polisi || "",
      nama_driver: tx.nama_driver || "",
      jenis_muatan: tx.jenis_muatan || "",
      tujuan: tx.tujuan || defaultTujuan,
      jenis_timbang: "tare",
      arah: tx.arah || "in",
      unit: tx.unit || "",
      customer_supplier: tx.customer_supplier || "",
      customer_address: tx.customer_address || "",
      harga_per_kg: formatNumberWithDots(Number(tx.harga_per_kg) || ""),
      weighing_type: tx.weighing_type || "",
      deduction_percent: Number(tx.deduction_percent) || 0,
      site_profile_id: tx.site_profile_id || null,
      site_profile_name: tx.site_profile_name || "",
      site_profile_address: tx.site_profile_address || "",
      site_profile_phone: tx.site_profile_phone || "",
      site_profile_npwp: tx.site_profile_npwp || "",
    }));
  }, [selectedPendingTransaction, weighingTypes]);

  const isSubmittingRef = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = "warning") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 5000);
  };

  const plate = form.nomor_polisi.trim().toUpperCase();
  const masterTare = activeCycle ? null : tareMasters.find((t) => t.nomor_polisi.toUpperCase() === plate);
  const single = masterTare ? singleMode : "";
  useEffect(() => setSingleMode(""), [plate]);

  // null = berat dari indikator; selain itu berat dan jam diketik dari catatan kertas.
  const [manual, setManual] = useState(null);
  const manualSecond = manual ? parseNumberFromDots(manual.second) || null : null;
  const measured = !manual ? lockedWeight : activeCycle ? manualSecond : parseNumberFromDots(manual.first) || null;

  // Berat pertama dan kedua kalau transaksi ini selesai sekarang; null selama baru Timbang 1.
  const finishing = (() => {
    if (measured === null) return null;
    if (activeCycle) return { first: Number(activeCycle.berat_kg), second: measured };
    if (!single) return manualSecond ? { first: measured, second: manualSecond } : null;
    const tare = Number(masterTare.tara_kg);
    return single === "masuk" ? { first: measured, second: tare } : { first: tare, second: measured };
  })();
  const manualFinish = manual && (single ? manual.firstAt : manual.secondAt);
  const finishDate = manualFinish ? new Date(manualFinish) : new Date();
  // Timbang 1x sudah menyebut arahnya sendiri.
  const arah = single ? { masuk: "in", keluar: "out" }[single] : form.arah;
  const deduction = Math.max(Number(form.deduction_percent) || 0, Number(activeCycle?.deduction_percent) || 0);
  const estimatedNetto = finishing ? Math.abs(finishing.second - finishing.first) * (1 - deduction / 100) : 0;

  // Sama dengan hitungan server (Unit.tarif_at): Minggu, 06.00-16.00, selain itu malam.
  const tariffFor = (unitName, date) => {
    const unit = units.find((u) => u.name === unitName);
    if (!unit) return 0;
    if (date.getDay() === 0) return Number(unit.tarif_minggu) || 0;
    const hour = date.getHours();
    return Number(hour >= 6 && hour < 16 ? unit.tarif_siang : unit.tarif_malam) || 0;
  };
  const currentTariff = finishing ? tariffFor(form.unit || masterTare?.unit, finishDate) : 0;

  const canSave = measured !== null && form.nomor_polisi.trim() !== "" && !isSubmitting;

  // Master harga gudang tempat menimbang, yang berlaku pada tanggal timbang.
  const getActivePriceForCargo = (cargoName) =>
    priceFor(priceLists, cargoName, userWarehouse?.id || activeCycle?.warehouse_id, manual?.firstAt.slice(0, 10) || undefined);

  const handlePriceChange = (e) => {
    const formatted = formatNumberWithDots(e.target.value);
    setForm((prev) => ({
      ...prev,
      harga_per_kg: formatted,
    }));
  };

  const handleCargoChange = (e) => {
    const selectedCargo = e.target.value;
    const activePrice = getActivePriceForCargo(selectedCargo);
    // Harga master muatan sebelumnya jangan terbawa ke muatan yang belum punya harga.
    const previous = getActivePriceForCargo(form.jenis_muatan);
    const carried = previous && parseNumberFromDots(form.harga_per_kg) === Number(previous.price_per_kg);
    setForm((prev) => ({
      ...prev,
      jenis_muatan: selectedCargo,
      // Auto-fill harga_per_kg jika ada di master harga, format bertitik ribuan
      harga_per_kg: activePrice ? formatNumberWithDots(Number(activePrice.price_per_kg)) : carried ? "" : prev.harga_per_kg,
    }));
  };

  const handleChange = (e) => {
    const value = e.target.name === "nomor_polisi" ? e.target.value.toUpperCase() : e.target.value;
    setForm({ ...form, [e.target.name]: value });
  };

  const handleWeighingTypeChange = (e) => {
    const typeName = e.target.value;
    const matchedType = weighingTypes.find((wt) => wt.name === typeName);
    setSelectedWeighingType(matchedType || null);
    setForm((prev) => ({
      ...prev,
      weighing_type: typeName,
      deduction_percent: matchedType ? Number(matchedType.deduction_percent) : 0,
    }));
  };

  const handleCustomerChange = (e) => {
    const selectedName = e.target.value;
    const matchedCustomer = customers.find((c) => c.name === selectedName);
    setForm((prev) => ({
      ...prev,
      customer_supplier: selectedName,
      customer_address: matchedCustomer ? (matchedCustomer.address || "") : prev.customer_address,
    }));
  };

  const handleSiteProfileChange = (e) => {
    const selectedId = e.target.value ? Number(e.target.value) : null;
    const matched = siteProfiles.find((p) => p.id === selectedId);
    setForm((prev) => ({
      ...prev,
      site_profile_id: selectedId,
      site_profile_name: matched ? matched.company_name : "",
      site_profile_address: matched ? (matched.address || "") : "",
      site_profile_phone: matched ? (matched.phone || "") : "",
      site_profile_npwp: matched ? (matched.npwp || "") : "",
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSave || isSubmittingRef.current) return;

    // Validasi Jenis Timbangan wajib dipilih
    if (!form.weighing_type) {
      showToast("Jenis Timbangan wajib dipilih.", "warning");
      return;
    }

    // Timbang 2 bisa membawa jenis dari operator lain; daftar ini sudah disaring server sesuai akses.
    if (weighingTypes.length > 0 && !weighingTypes.some((wt) => wt.name === form.weighing_type)) {
      showToast("Anda tidak punya akses ke jenis timbangan ini.", "error");
      return;
    }

    if (manual) {
      const start = activeCycle ? new Date(activeCycle.created_at_local) : new Date(manual.firstAt);
      const end = finishing ? finishDate : start;
      // Jam Timbang 1 dari timbangan punya detik, jam manual tidak.
      const startMinute = Math.floor(start.getTime() / 60000) * 60000;
      if (!manual.reason.trim()) {
        showToast("Alasan timbang manual wajib diisi.", "warning");
        return;
      }
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        showToast("Jam timbang wajib diisi.", "warning");
        return;
      }
      if (start > new Date() || end > new Date()) {
        showToast("Jam timbang tidak boleh lebih dari sekarang.", "warning");
        return;
      }
      if (end.getTime() < startMinute) {
        showToast("Jam Timbang 2 tidak boleh sebelum Timbang 1.", "warning");
        return;
      }
    }

    if (single && measured <= Number(masterTare.tara_kg)) {
      showToast(`Berat harus lebih besar dari tara master (${formatKg(masterTare.tara_kg)}).`, "error");
      return;
    }

    if (activeCycle && form.jenis_timbang === activeCycle.jenis_timbang) {
      showToast("Kendaraan ini sudah memiliki transaksi aktif dengan tipe yang sama. Harap selesaikan siklus timbangan terlebih dahulu.", "error");
      return;
    }

    // Validasi Konfigurasi Jenis Timbangan
    if (selectedWeighingType) {
      const { require_driver, require_destination, require_cargo, require_customer, require_unit, max_weight_kg } = selectedWeighingType;

      if (require_driver && !form.nama_driver.trim()) {
        showToast("Nama Driver wajib diisi untuk jenis timbangan ini.", "warning");
        return;
      }
      if (require_destination && !form.tujuan.trim()) {
        showToast("Gudang Tujuan wajib diisi untuk jenis timbangan ini.", "warning");
        return;
      }
      if (require_cargo && !form.jenis_muatan.trim()) {
        showToast("Jenis Muatan wajib diisi untuk jenis timbangan ini.", "warning");
        return;
      }
      if (require_customer && !form.customer_supplier.trim()) {
        showToast("Customer/Supplier wajib diisi untuk jenis timbangan ini.", "warning");
        return;
      }


      if (require_unit && !form.unit.trim()) {
        showToast("Unit Kendaraan wajib diisi untuk jenis timbangan ini.", "warning");
        return;
      }
      const heaviest = Math.max(measured, manualSecond || 0);
      if (Number(max_weight_kg) > 0 && heaviest > Number(max_weight_kg)) {
        showToast(`Berat kendaraan (${formatKg(heaviest)}) melebihi batas maksimal kapasitas jenis timbangan ini (${formatKg(max_weight_kg)}).`, "error");
        return;
      }
    }

    const guessed = finishing && guessDirection(finishing.first, finishing.second);
    if (guessed && guessed !== arah && !window.confirm(
      `Timbang 1 lebih ${guessed === "out" ? "ringan" : "berat"} dari Timbang 2. Biasanya itu ${STOCK_LABELS[guessed]}.\n\nTetap simpan sebagai ${STOCK_LABELS[arah]}? Pilih Batal untuk mengganti Arah Barang.`
    )) return;

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const hargaKgNum = parseNumberFromDots(form.harga_per_kg);
      const nettoKg = finishing ? estimatedNetto : null;
      const calculatedTotal = finishing ? Math.round(nettoKg * hargaKgNum * 100) / 100 : 0;
      const startedAt = getLocalISOString(manual ? new Date(manual.firstAt) : new Date());
      const finishedAt = finishing ? getLocalISOString(finishDate) : null;
      const unit = form.unit || masterTare?.unit || "";

      const newTx = {
        ...(activeCycle || {}),
        ...form,
        id: activeCycle?.id || uuidv4(),
        jenis_timbang: "gross",
        arah,
        manual_reason: manual ? manual.reason.trim() : activeCycle?.manual_reason || "",
        harga_per_kg: hargaKgNum,
        total_harga: calculatedTotal,
        unit,
        berat_kg: finishing ? finishing.first : measured,
        berat_tara_kg: finishing ? finishing.second : null,
        berat_bersih_kg: nettoKg,
        gross_berat_kg: finishing ? finishing.first : null,
        tare_from_master: Boolean(single),
        second_weigh_at: finishedAt,
        tarif: finishing ? tariffFor(unit, finishDate) : 0,
        operator: operatorUsername || "device",
        warehouse: userWarehouse?.id || activeCycle?.warehouse || null,
        warehouse_id: userWarehouse?.id || activeCycle?.warehouse_id || null,
        warehouse_name: userWarehouse?.name || activeCycle?.warehouse_name || null,
        created_at_local: activeCycle?.created_at_local || startedAt,
        tara_created_at_local: finishedAt,
      };
      await saveTransactionLocally(newTx);

      setForm({
        nomor_polisi: "", nama_driver: "", jenis_muatan: "", tujuan: defaultTujuan, jenis_timbang: "gross", arah: "in",
        unit: "", customer_supplier: "", customer_address: "", harga_per_kg: "",
        weighing_type: "", deduction_percent: 0,
        site_profile_id: null, site_profile_name: "", site_profile_address: "",
        site_profile_phone: "", site_profile_npwp: "",
      });
      // Mode dan alasannya tetap, supaya catatan kertas berikutnya bisa langsung diketik.
      setManual((prev) => prev && { ...prev, first: "", second: "" });
      setSelectedWeighingType(null);
      setActiveCycle(null);
      onSaved?.(newTx);
      focusPlate();
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const wtConfig = selectedWeighingType;
  const weighPanel = manual ? (
    <ManualWeighPanel
      value={manual}
      onChange={setManual}
      formatWeight={formatNumberWithDots}
      hasFirst={Boolean(activeCycle)}
      oneWeight={Boolean(single)}
    />
  ) : scalePanel;

  return (
    <>
      {toast && (
        <div style={{
          position: "fixed",
          top: "1.5rem",
          right: "1.5rem",
          zIndex: 9999,
          minWidth: "320px",
          maxWidth: "460px",
          background: toast.type === "error" ? "#fef2f2" : toast.type === "warning" ? "#fff7ed" : "#eff6ff",
          border: `1.5px solid ${toast.type === "error" ? "#fca5a5" : toast.type === "warning" ? "#fdba74" : "#93c5fd"}`,
          borderRadius: "12px",
          padding: "1rem 1.2rem",
          boxShadow: "0 8px 32px rgba(37,99,235,0.15)",
          display: "flex",
          alignItems: "flex-start",
          gap: "0.75rem",
          animation: "slideInRight 0.3s ease",
        }}>
          <div style={{ flex: 1 }}>
            <p style={{
              margin: 0,
              fontWeight: 700,
              fontSize: "0.88rem",
              color: toast.type === "error" ? "#991b1b" : "#9a3412",
            }}>
              {toast.type === "error" ? "Tidak Dapat Menyimpan" : "Validasi Diperlukan"}
            </p>
            <p style={{ margin: "0.25rem 0 0 0", fontSize: "0.84rem", color: "#475569", lineHeight: 1.5 }}>
              {toast.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#94a3b8", fontSize: "1rem", padding: 0, lineHeight: 1 }}
          >✕</button>
        </div>
      )}
      <form className="weighing-form weighing-form--compact" onSubmit={handleSubmit} noValidate>
        {masterDataError && <p className="error" role="status">{masterDataError}</p>}
        {userWarehouse?.name && (
          <div className="weighing-form__warehouse-badge">
            Warehouse: <strong>{userWarehouse.name}</strong>
          </div>
        )}

        {/* Grid 2 Kartu Bersebelahan */}
        {scalePanelFirst && weighPanel}

        <div className="weighing-form__grid-sections">
          {/* KARTU KIRI: Data Timbangan & Muatan */}
          <div className="weighing-form__section-card">
            <div className="weighing-form__section-title">
              Timbangan & Muatan
            </div>

            {/* 1. Jenis Timbangan */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Jenis Timbangan</span>
                {wtConfig && Number(wtConfig.deduction_percent) > 0 && (
                  <span className="weighing-form__badge weighing-form__badge--warning">
                    Potongan: {wtConfig.deduction_percent}%
                  </span>
                )}
              </div>
              <select name="weighing_type" value={form.weighing_type} onChange={handleWeighingTypeChange} required>
                <option value="">-- Pilih Jenis Timbangan --</option>
                {weighingTypes.filter(wt => wt.is_active).map((wt) => (
                  <option key={wt.id} value={wt.name}>{wt.name}</option>
                ))}
              </select>
            </div>

            {/* 2. Tahap timbang: ditentukan otomatis dari nomor polisi */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Tahap Timbang</span>
                <span className="weighing-form__badge weighing-form__badge--warning">{masterTare ? "Pilih" : "Otomatis"}</span>
              </div>
              {masterTare ? (
                <select value={singleMode} onChange={(e) => setSingleMode(e.target.value)} aria-label="Tahap Timbang">
                  <option value="">Dua kali</option>
                  <option value="masuk">1x: masuk</option>
                  <option value="keluar">1x: keluar</option>
                </select>
              ) : (
                <input type="text" value={activeCycle ? "Timbang 2" : "Timbang 1"} readOnly />
              )}
              {masterTare && (
                <span className="weighing-form__hint">Tara master: {formatKg(masterTare.tara_kg)}</span>
              )}
            </div>

            {/* Arah barang dipilih operator, tidak ditebak dari berat */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Arah Barang</span>
              </div>
              <select name="arah" value={arah} onChange={handleChange} disabled={Boolean(single)} aria-label="Arah Barang">
                <option value="in">Barang Masuk (penerimaan)</option>
                <option value="out">Barang Keluar (pengiriman)</option>
              </select>
            </div>

            {/* 3. Jenis Muatan */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Jenis Muatan {wtConfig?.require_cargo && <span style={{ color: "#dc2626" }}>*</span>}</span>
              </div>
              {cargos.length > 0 ? (
                <select name="jenis_muatan" value={form.jenis_muatan} onChange={handleCargoChange} required={wtConfig?.require_cargo}>
                  <option value="">-- Pilih Muatan --</option>
                  {cargos.map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              ) : (
                <input name="jenis_muatan" value={form.jenis_muatan} onChange={handleCargoChange} required={wtConfig?.require_cargo} placeholder="Ketik jenis muatan" />
              )}
            </div>

            {/* 4. Harga per Kg */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Harga per Kg (Rp)</span>
                {(() => {
                  const activeMasterPrice = getActivePriceForCargo(form.jenis_muatan);
                  if (activeMasterPrice) {
                    const isCustom = form.harga_per_kg && parseNumberFromDots(form.harga_per_kg) !== Number(activeMasterPrice.price_per_kg);
                    return (
                      <span className={`weighing-form__badge ${isCustom ? "weighing-form__badge--custom" : "weighing-form__badge--success"}`}>
                        {isCustom ? "Manual" : `Master: ${formatRupiah(activeMasterPrice.price_per_kg)}`}
                      </span>
                    );
                  } else if (form.jenis_muatan) {
                    return (
                      <span className="weighing-form__badge weighing-form__badge--muted">
                        Manual
                      </span>
                    );
                  }
                  return null;
                })()}
              </div>
              <input
                type="text"
                inputMode="numeric"
                name="harga_per_kg"
                value={form.harga_per_kg}
                onChange={handlePriceChange}
                placeholder="misal: 2.500"
              />
            </div>

            {/* 5. Tujuan */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Gudang Tujuan {wtConfig?.require_destination && <span style={{ color: "#dc2626" }}>*</span>}</span>
              </div>
              {destinations.length > 0 ? (
                <select name="tujuan" value={form.tujuan} onChange={handleChange} required={wtConfig?.require_destination}>
                  <option value="">-- Pilih Gudang Tujuan --</option>
                  {/* Gudang pengguna / tujuan tersimpan yang tidak ada di daftar master */}
                  {[...new Set([defaultTujuan, form.tujuan])]
                    .filter((name) => name && !destinations.some((d) => d.name === name))
                    .map((name) => <option key={name} value={name}>{name}</option>)}
                  {destinations.map((d) => (
                    <option key={d.id} value={d.name}>{d.name}</option>
                  ))}
                </select>
              ) : (
                <input name="tujuan" value={form.tujuan} onChange={handleChange} required={wtConfig?.require_destination} placeholder="Ketik gudang tujuan" />
              )}
            </div>
          </div>

          {/* KARTU KANAN: Data Armada & Pihak Terkait */}
          <div className="weighing-form__section-card">
            <div className="weighing-form__section-title">
              Armada & Relasi
            </div>

            {/* 1. Nomor Polisi */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Nomor Polisi <span style={{ color: "#dc2626" }}>*</span></span>
              </div>
              <input ref={plateRef} name="nomor_polisi" value={form.nomor_polisi} onChange={handleChange} required placeholder="Contoh: B 1234 CD" />
              {!activeCycle ? (
                <span style={{
                  fontSize: "0.76rem",
                  color: "#64748b",
                  lineHeight: 1.5,
                  display: "block",
                }}>
                  <strong>Timbang 2</strong>: isi nomor polisi yang <strong>sama</strong> dengan saat Timbang 1.
                </span>
              ) : (
                <span style={{
                  fontSize: "0.76rem",
                  color: "#15803d",
                  lineHeight: 1.5,
                  display: "block",
                  background: "#dcfce7",
                  borderRadius: "6px",
                  padding: "0.25rem 0.5rem",
                }}>
                  Timbang 1 ditemukan. Simpan untuk menyelesaikan Timbang 2.
                </span>
              )}
            </div>


            {/* 2. Unit Kendaraan */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Unit Kendaraan {wtConfig?.require_unit && <span style={{ color: "#dc2626" }}>*</span>}</span>
              </div>
              {units.length > 0 ? (
                <select name="unit" value={form.unit} onChange={handleChange} required={wtConfig?.require_unit}>
                  <option value="">-- Pilih Unit --</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.name}>{u.name}</option>
                  ))}
                </select>
              ) : (
                <input name="unit" value={form.unit} onChange={handleChange} required={wtConfig?.require_unit} placeholder="Ketik jenis unit" />
              )}
            </div>

            {/* 3. Nama Driver */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Nama Driver {wtConfig?.require_driver && <span style={{ color: "#dc2626" }}>*</span>}</span>
              </div>
              <input name="nama_driver" value={form.nama_driver} onChange={handleChange} required={wtConfig?.require_driver} placeholder="Ketik nama supir" />
            </div>

            {/* 4. Customer / Supplier */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Customer / Supplier {wtConfig?.require_customer && <span style={{ color: "#dc2626" }}>*</span>}</span>
              </div>
              {customers.length > 0 ? (
                <select name="customer_supplier" value={form.customer_supplier} onChange={handleCustomerChange} required={wtConfig?.require_customer}>
                  <option value="">-- Pilih Customer/Supplier --</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.name}>{c.name} ({c.type === "customer" ? "Customer" : c.type === "supplier" ? "Supplier" : "Keduanya"})</option>
                  ))}
                </select>
              ) : (
                <input name="customer_supplier" value={form.customer_supplier} onChange={handleChange} required={wtConfig?.require_customer} placeholder="Ketik nama customer/supplier" />
              )}
            </div>

            {/* 5. Profil Perusahaan (Kop Kwitansi) */}
            <div className="weighing-form__field">
              <div className="weighing-form__label-row">
                <span>Profil Perusahaan (Kop Kwitansi)</span>
              </div>
              {siteProfiles.length > 0 ? (
                <select
                  value={form.site_profile_id || ""}
                  onChange={handleSiteProfileChange}
                >
                  <option value="">-- Default (Profil Perusahaan) --</option>
                  {siteProfiles.map((p) => (
                    <option key={p.id} value={p.id}>{p.company_name}</option>
                  ))}
                </select>
              ) : (
                <select disabled>
                  <option>Default (Profil Perusahaan)</option>
                </select>
              )}
            </div>
          </div>
        </div>

        {!scalePanelFirst && weighPanel}

        {/* Info Siklus Aktif */}
        {activeCycle && (
          <span className="weighing-form__info-msg" style={{ display: "block", fontSize: "0.82rem", padding: "0.45rem 0.8rem", borderRadius: "8px", margin: 0 }}>
            Timbang 2 untuk kendaraan ini. Timbang 1: <strong>{formatKg(activeCycle.berat_kg)}</strong> pada {new Date(activeCycle.created_at_local).toLocaleString("id-ID")}.
          </span>
        )}

        {/* Estimasi berat bersih & total */}
        {finishing && (
          <div style={{
            background: "#ecfdf5",
            border: "1px solid #6ee7b7",
            padding: "0.5rem 0.9rem",
            borderRadius: "10px",
            color: "#065f46",
            fontSize: "0.86rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}>
            <div>
              <strong>{STOCK_LABELS[arah]}:</strong>{" "}
              {formatKg(estimatedNetto)}
            </div>
            {parseNumberFromDots(form.harga_per_kg) > 0 && (
              <div><strong>Estimasi Total:</strong> {formatRupiah(Math.round(estimatedNetto * parseNumberFromDots(form.harga_per_kg)))}</div>
            )}
            {currentTariff > 0 && (
              <div><strong>Tarif Timbang:</strong> {formatRupiah(currentTariff)}</div>
            )}
          </div>
        )}

        {/* Footer Kompak */}
        <div className="weighing-form__footer">
          <span style={{ fontSize: "0.82rem", color: "#64748b" }}>
            {measured !== null ? "" : manual ? "Ketik berat dulu untuk menyimpan." : "Kunci berat dulu untuk menyimpan."}
          </span>

          {allowManual && (
            <button type="button" className="btn-secondary" onClick={() => setManual(manual ? null : emptyManual())}>
              {manual ? "Kembali ke timbangan" : "Timbang Manual"}
            </button>
          )}

          <button type="submit" disabled={!canSave} style={{ fontWeight: 700 }}>
            {isSubmitting ? "Menyimpan..." : "Simpan Transaksi"}
          </button>
        </div>
      </form>
    </>
  );
}