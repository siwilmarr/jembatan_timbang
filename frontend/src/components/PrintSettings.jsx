"use client";

import { useState } from "react";
import { DEFAULT_PRINT, PAPERS, findPaper, loadPrintPrefs, savePrintPrefs } from "../utils/printPrefs";

const TEXTS = [
  ["title", "Judul bukti timbang"],
  ["checkerTitle", "Jabatan tanda tangan ketiga"],
  ["checkerName", "Nama tanda tangan ketiga"],
  ["note", "Catatan di bawah tiket"],
  ["receiptSigner", "Nama penerima di kuitansi"],
  ["receiptCode", "Kode pada nomor kuitansi"],
];

// Data contoh untuk menyetel posisi kertas, tidak disimpan ke mana pun.
function sampleTransaction() {
  const now = new Date().toISOString();
  return {
    id: 1,
    // Contoh memakai gudang akun ini supaya tanda tangannya ikut terlihat.
    warehouse_id: JSON.parse(localStorage.getItem("user_info") || "null")?.warehouse_id,
    nomor_polisi: "CONTOH",
    nama_driver: "Nama Sopir",
    jenis_muatan: "Material",
    customer_supplier: "Nama Relasi",
    jenis_timbang: "gross",
    berat_kg: 10000,
    berat_tara_kg: 4000,
    berat_bersih_kg: 6000,
    created_at_local: now,
    second_weigh_at: now,
    operator: "operator",
    tarif: 15000,
    total_harga: 15000,
  };
}

export default function PrintSettings() {
  const [prefs, setPrefs] = useState(loadPrintPrefs);

  const save = (next) => {
    setPrefs(next);
    savePrintPrefs(next);
  };
  const update = (key, value) => save({ ...prefs, [key]: value });

  return (
    <>
      <h2 className="appearance__heading">Cetakan</h2>

      <fieldset className="appearance__row">
        <legend>Ukuran kertas</legend>
        <p>Samakan dengan ukuran kertas yang dipilih di pengaturan printer.</p>
        <div className="appearance__options">
          {PAPERS.map(([value, text]) => (
            <label key={value} className="appearance__option">
              <input type="radio" name="paper" checked={prefs.paper === value} onChange={() => {
                // Tiap kertas punya margin bawaan sendiri.
                const [, , , , marginTop, marginSide] = findPaper(value);
                save({ ...prefs, paper: value, marginTop, marginSide });
              }} />
              <span>{text}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {prefs.paper === "custom" && (
        <fieldset className="appearance__row">
          <legend>Ukuran sendiri (mm)</legend>
          <p>Ukur kertas yang dipakai. Isi cetakan diperkecil kalau kertasnya kurang besar.</p>
          <div className="appearance__fields">
            <label>
              Lebar
              <input type="number" min="80" max="420" value={prefs.customWidth} onChange={(e) => update("customWidth", e.target.value)} />
            </label>
            <label>
              Panjang
              <input type="number" min="70" max="600" value={prefs.customHeight} onChange={(e) => update("customHeight", e.target.value)} />
            </label>
          </div>
          <label className="appearance__option">
            <input type="checkbox" checked={prefs.customCombine} onChange={(e) => update("customCombine", e.target.checked)} />
            <span>Bukti timbang dan kuitansi dalam satu lembar</span>
          </label>
        </fieldset>
      )}

      <fieldset className="appearance__row">
        <legend>Margin (mm)</legend>
        <p>Geser kalau cetakan tidak pas di kertas.</p>
        <div className="appearance__fields">
          <label>
            Atas dan bawah
            <input type="number" min="0" max="15" value={prefs.marginTop} onChange={(e) => update("marginTop", e.target.value)} />
          </label>
          <label>
            Kiri dan kanan
            <input type="number" min="0" max="30" value={prefs.marginSide} onChange={(e) => update("marginSide", e.target.value)} />
          </label>
        </div>
      </fieldset>

      <fieldset className="appearance__row">
        <legend>Isi cetakan</legend>
        <p>Nama dan alamat perusahaan diatur di Profil Perusahaan. Tanda tangan ketiga di sini hanya dipakai kalau gudangnya belum punya, di Kelola Gudang.</p>
        <div className="appearance__fields">
          {TEXTS.map(([key, text]) => (
            <label key={key}>
              {text}
              <input type="text" maxLength={80} value={prefs[key]} onChange={(e) => update(key, e.target.value)} />
            </label>
          ))}
        </div>
        <label className="appearance__option">
          <input type="checkbox" checked={prefs.showTarif} onChange={(e) => update("showTarif", e.target.checked)} />
          <span>Tampilkan tarif timbang di tiket</span>
        </label>
      </fieldset>

      <div className="appearance__options">
        <button type="button" className="btn-secondary" onClick={() => window.printTransaction?.(sampleTransaction())}>
          Cetak contoh tiket
        </button>
        <button type="button" className="btn-secondary" onClick={() => window.printKwitansi?.(sampleTransaction())}>
          Cetak contoh kuitansi
        </button>
        <button type="button" className="btn-secondary" onClick={() => save(DEFAULT_PRINT)}>
          Kembalikan cetakan ke awal
        </button>
      </div>
    </>
  );
}
