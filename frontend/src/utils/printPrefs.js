// Pengaturan cetakan disimpan per perangkat karena printer dan kertasnya menempel di komputer itu.
const KEY = "jembatan_timbang_cetakan";

// Kertas PRS (continuous form) selebar 9,5 inci.
export const PAPERS = [
  ["penuh", "1 penuh (9,5 x 11 inci)", 11],
  ["setengah", "1/2 (9,5 x 5,5 inci)", 5.5],
  ["sepertiga", "1/3 (9,5 x 3,7 inci)", 3.67],
];

export const DEFAULT_PRINT = {
  paper: "setengah",
  marginTop: 3,
  marginSide: 22,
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

export function printPageCss(prefs = loadPrintPrefs()) {
  const height = (PAPERS.find(([id]) => id === prefs.paper) || PAPERS[1])[2];
  const top = clamp(prefs.marginTop, 15);
  const side = clamp(prefs.marginSide, 30);
  // Isi tiket dirancang untuk setengah halaman; kertas 1/3 diperkecil.
  const zoom = prefs.paper === "sepertiga" ? 0.66 : 1;
  const usable = height - (2 * top) / 25.4;
  const box = (Math.min(usable - 0.02, 5.26) / zoom).toFixed(2);
  return `@media print {
  @page { size: 9.5in ${height}in; margin: ${top}mm ${side}mm; }
  .receipt-print { zoom: ${zoom}; }
  .receipt-print .ticket-border-box { min-height: ${box}in; }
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
