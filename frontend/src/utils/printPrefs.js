// Pengaturan cetakan disimpan per perangkat karena printer dan kertasnya menempel di komputer itu.
const KEY = "jembatan_timbang_cetakan";

// [id, nama, ukuran @page, tinggi mm, margin atas, margin samping]. A4 memuat tiket dan kuitansi
// sekaligus; sisanya kertas PRS (continuous form) selebar 9,5 inci.
export const PAPERS = [
  ["a4", "A4 potrait: bukti timbang + kuitansi", "A4 portrait", 297, 8, 10],
  ["penuh", "1 penuh (9,5 x 11 inci)", "9.5in 11in", 279.4, 3, 22],
  ["setengah", "1/2 (9,5 x 5,5 inci)", "9.5in 5.5in", 139.7, 3, 22],
  ["sepertiga", "1/3 (9,5 x 3,7 inci)", "9.5in 3.67in", 93.2, 3, 22],
  ["custom", "Ukuran sendiri", "", 0, 8, 10],
];

export const findPaper = (id) => PAPERS.find(([key]) => key === id) || PAPERS[0];

export const DEFAULT_PRINT = {
  paper: "a4",
  marginTop: 8,
  marginSide: 10,
  customWidth: 210,
  customHeight: 297,
  customCombine: true,
  title: "BUKTI PENIMBANGAN",
  note: "Hati-Hati...Patuhi Rambu Lalu Lintas...",
  checkerTitle: "Checker",
  checkerName: "DANAR",
  showTarif: true,
  receiptSigner: "",
  receiptCode: "BBP/LRB-01",
};

export function loadPrintPrefs() {
  try {
    return { ...DEFAULT_PRINT, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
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
export const isCombined = (prefs = loadPrintPrefs()) => prefs.paper === "a4" || (prefs.paper === "custom" && prefs.customCombine);

export function printPageCss(prefs = loadPrintPrefs()) {
  const [id, , presetSize, presetHeight] = findPaper(prefs.paper);
  const top = clamp(prefs.marginTop, 15);
  const side = clamp(prefs.marginSide, 30);
  const custom = id === "custom";
  const width = custom ? Math.min(Math.max(Number(prefs.customWidth) || 210, 80), 420) : 210;
  const height = custom ? Math.min(Math.max(Number(prefs.customHeight) || 297, 70), 600) : presetHeight;
  const size = custom ? `${width}mm ${height}mm` : presetSize;
  const usable = height - 2 * top;
  const page = `@page { size: ${size}; margin: ${top}mm ${side}mm; }`;
  // Isi dirancang selebar 188 mm; kertas yang lebih sempit atau pendek diperkecil.
  const narrow = Math.min(1, (width - 2 * side) / 188);

  if (isCombined(prefs)) {
    const half = (usable - 2) / 2;
    const zoom = Math.min(narrow, half / 136.5).toFixed(3);
    return `@media print {
  ${page}
  .receipt-print { position: static !important; zoom: ${zoom}; height: ${(half / zoom).toFixed(1)}mm !important; overflow: hidden; break-inside: avoid; }
  .receipt-print + .receipt-print { border-top: 1px dashed #000 !important; }
  .receipt-print .ticket-border-box, .receipt-print .kuitansi-border-box { min-height: ${((half - 2) / zoom).toFixed(1)}mm; }
}`;
  }

  const zoom = custom ? Math.min(narrow, usable / 128).toFixed(3) : id === "sepertiga" ? 0.64 : 1;
  const box = (Math.min(usable / 25.4 - 0.02, 5.26) / zoom).toFixed(2);
  return `@media print {
  ${page}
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
