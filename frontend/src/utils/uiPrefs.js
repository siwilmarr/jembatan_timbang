// Pengaturan tampilan disimpan per perangkat (tiap pos timbang punya layar berbeda).
const KEY = "jembatan_timbang_tampilan";
const EVENT = "ui_prefs_changed";

export const DEFAULT_PREFS = {
  density: "padat",
  weight: "normal",
  accent: "biru",
  panel: "bawah",
  technical: false,
};

export function loadUiPrefs() {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function applyUiPrefs(prefs = loadUiPrefs()) {
  const root = document.documentElement;
  root.dataset.density = prefs.density;
  root.dataset.weight = prefs.weight;
  root.dataset.accent = prefs.accent;
}

export function saveUiPrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Penyimpanan penuh atau diblokir: tetap berlaku untuk sesi ini.
  }
  applyUiPrefs(prefs);
  window.dispatchEvent(new Event(EVENT));
}

export function onUiPrefsChange(listener) {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
