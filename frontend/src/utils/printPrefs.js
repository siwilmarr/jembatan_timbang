// Pengaturan cetakan disimpan per perangkat karena printer dan kertasnya menempel di komputer itu.
const KEY = "jembatan_timbang_cetakan";

// Selain A4: kertas PRS (continuous form) selebar 9,5 inci. Margin dalam mm; margin kanan
// lebar karena printer dot matrix (LX-310) hanya mencetak selebar 8 inci.
const prs = { width: 241.3, left: 12, right: 30 };
const half = { width: 241.3, top: 6, bottom: 3, left: 18, right: 28 };
const a4 = { width: 210, height: 297, top: 12, bottom: 8, left: 8, right: 14 };

export const PAPERS = [
  { id: "a4", label: "A4 potrait: bukti timbang + kuitansi", size: "A4 portrait", ...a4 },
  { id: "penuh", label: "Continuous 9,5 x 11 inci: bukti timbang + kuitansi", size: "9.5in 11in", ...prs, height: 279.4, top: 12, bottom: 6 },
  { id: "setengah", label: "1/2 (9,5 x 5,5 inci)", size: "9.5in 5.5in", ...half, height: 139.7 },
  { id: "sepertiga", label: "1/3 (9,5 x 3,7 inci)", size: "9.5in 3.67in", ...half, height: 93.2 },
  { id: "custom", label: "Ukuran sendiri", ...a4 },
];

export const FONTS = ["Courier New", "Arial", "Tahoma", "Verdana", "Times New Roman"];

export const findPaper = (id) => PAPERS.find((paper) => paper.id === id) || PAPERS[0];

export const paperMargins = (id) => {
  const { top, bottom, left, right } = findPaper(id);
  return { marginTop: top, marginBottom: bottom, marginLeft: left, marginRight: right };
};

export const DEFAULT_PRINT = {
  paper: "a4",
  ...paperMargins("a4"),
  font: "Courier New",
  customWidth: 210,
  customHeight: 297,
  customCombine: true,
  title: "BUKTI PENIMBANGAN",
  note: "",
  checkerTitle: "Checker",
  checkerName: "DANAR",
  showTarif: true,
  receiptSigner: "",
  receiptCode: "BBP/LRB-01",
};

export function loadPrintPrefs() {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || "{}");
    // Simpanan lama belum punya empat margin: pakai bawaan kertasnya.
    const margins = stored.marginLeft === undefined ? paperMargins(stored.paper) : {};
    return { ...DEFAULT_PRINT, ...stored, ...margins };
  } catch {
    return DEFAULT_PRINT;
  }
}

export function savePrintPrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Penyimpanan penuh atau diblokir: cetakan memakai nilai bawaan.
  }
}

const clamp = (value, max) => Math.min(Math.max(Number(value) || 0, 0), max);

// Satu lembar memuat bukti timbang di atas dan kuitansi di bawah.
export const isCombined = (prefs = loadPrintPrefs()) =>
  prefs.paper === "a4" || prefs.paper === "penuh" || (prefs.paper === "custom" && prefs.customCombine);

export function printPageCss(prefs = loadPrintPrefs()) {
  const paper = findPaper(prefs.paper);
  const custom = paper.id === "custom";
  const width = custom ? Math.min(Math.max(Number(prefs.customWidth) || 210, 80), 420) : paper.width;
  const height = custom ? Math.min(Math.max(Number(prefs.customHeight) || 297, 70), 600) : paper.height;
  const size = custom ? `${width}mm ${height}mm` : paper.size;
  const top = clamp(prefs.marginTop, 40);
  const bottom = clamp(prefs.marginBottom, 40);
  const left = clamp(prefs.marginLeft, 60);
  const right = clamp(prefs.marginRight, 60);
  const usable = height - top - bottom;
  // Nama font diketik pengguna: buang karakter yang bisa merusak CSS.
  const font = String(prefs.font || "").replace(/[^\w .-]/g, "").trim() || "Courier New";
  const base = `@page { size: ${size}; margin: ${top}mm ${right}mm ${bottom}mm ${left}mm; }
  .receipt-print, .receipt-print * { font-family: "${font}", "Courier New", monospace !important; }`;
  // Isi dirancang selebar 188 mm; area yang lebih sempit diperkecil.
  const narrow = Math.min(1, (width - left - right) / 188);

  if (isCombined(prefs)) {
    const part = (usable - 2) / 2;
    const zoom = Math.min(narrow, part / 136.5).toFixed(3);
    return `@media print {
  ${base}
  .receipt-print { position: static !important; zoom: ${zoom}; height: ${(part / zoom).toFixed(1)}mm !important; overflow: hidden; break-inside: avoid; }
  .receipt-print + .receipt-print { border-top: 1px dashed #000 !important; }
  .receipt-print .ticket-border-box, .receipt-print .kuitansi-border-box { min-height: ${((part - 2) / zoom).toFixed(1)}mm; }
}`;
  }

  const preset = paper.id === "sepertiga" ? 0.64 : 1;
  const zoom = Math.min(narrow, custom ? usable / 128 : preset).toFixed(3);
  const box = (Math.min(usable / 25.4 - 0.02, 5.26) / zoom).toFixed(2);
  return `@media print {
  ${base}
  .receipt-print { zoom: ${zoom}; }
  .receipt-print .ticket-border-box, .receipt-print .kuitansi-border-box { min-height: ${box}in; }
}`;
}

// Dipanggil tepat sebelum mencetak; gaya terakhir di <head> yang berlaku.
export function applyPrintPrefs() {
  let style = document.getElementById("print-page-style");
  if (!style) {
    style = document.createElement("style");
    style.id = "print-page-style";
  }
  style.textContent = printPageCss();
  document.head.appendChild(style);
}
