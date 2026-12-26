"use client";

import { useState } from "react";
import PrintSettings from "./PrintSettings";
import { DEFAULT_PREFS, loadUiPrefs, saveUiPrefs } from "../utils/uiPrefs";

const CHOICES = [
  {
    key: "density",
    title: "Ukuran tampilan",
    hint: "Padat memuat lebih banyak di satu layar.",
    options: [["padat", "Padat"], ["normal", "Normal"], ["besar", "Besar"]],
  },
  {
    key: "weight",
    title: "Angka berat",
    hint: "Perbesar kalau layar dibaca dari jarak jauh.",
    options: [["normal", "Normal"], ["besar", "Besar"]],
  },
  {
    key: "panel",
    title: "Posisi panel timbangan",
    hint: "Di atas: berat dan tombol kunci terlihat tanpa menggulir.",
    options: [["bawah", "Di bawah data"], ["atas", "Di atas data"]],
  },
  {
    key: "accent",
    title: "Warna tombol utama",
    hint: "Warna tombol dan menu aktif.",
    options: [["biru", "Biru"], ["hijau", "Hijau"], ["grafit", "Grafit"]],
  },
];

export default function AppearanceSettings({ isAdmin }) {
  const [prefs, setPrefs] = useState(loadUiPrefs);

  const update = (key, value) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    saveUiPrefs(next);
  };

  return (
    <section className="appearance">
      <h1>Tampilan</h1>
      <p className="appearance__intro">Berlaku di perangkat ini saja dan langsung tersimpan.</p>

      {CHOICES.map((choice) => (
        <fieldset key={choice.key} className="appearance__row">
          <legend>{choice.title}</legend>
          <p>{choice.hint}</p>
          <div className="appearance__options">
            {choice.options.map(([value, text]) => (
              <label key={value} className="appearance__option">
                <input
                  type="radio"
                  name={choice.key}
                  checked={prefs[choice.key] === value}
                  onChange={() => update(choice.key, value)}
                />
                <span>{text}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      {isAdmin && (
        <fieldset className="appearance__row">
          <legend>Alat teknis</legend>
          <p>Menampilkan pengaturan port serial, log debug, dan mode simulasi di halaman Penimbangan.</p>
          <div className="appearance__options">
            <label className="appearance__option">
              <input
                type="checkbox"
                checked={prefs.technical}
                onChange={(e) => update("technical", e.target.checked)}
              />
              <span>Tampilkan alat teknis</span>
            </label>
          </div>
        </fieldset>
      )}

      <button type="button" className="btn-secondary" onClick={() => { setPrefs(DEFAULT_PREFS); saveUiPrefs(DEFAULT_PREFS); }}>
        Kembalikan ke awal
      </button>

      <PrintSettings />
    </section>
  );
}
