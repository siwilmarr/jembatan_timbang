// Penilaian data serial untuk layar Tes RS (pengganti CekRs di program lama).
import { parseStxFrame } from "./stxFrame.mjs";

const seting = (baudRate, dataBits, parity) => ({
  baudRate, dataBits, parity, stopBits: 1,
  label: `${baudRate}, ${dataBits}, ${parity === "none" ? "None" : "Even"}, 1`,
});

// 8N1 dicoba lebih dulu: bit paritas dibuang saat dibaca, jadi tidak pernah parity error.
export const RS_SETTINGS = [2400, 9600, 4800, 1200, 600].flatMap((baud) => [
  seting(baud, 8, "none"),
  seting(baud, 7, "even"),
]);

// Hanya bentuk yang pasti; angka lepas tidak dianggap berat.
const TEXT_FRAME = /^\x02?\s*(?:(?:ST|US),\s*(?:GS|NT),)?\s*([+-]?)\s*(\d+(?:\.\d+)?)\s*kg\s*$/i;

export function frameWeight(frame) {
  const stx = parseStxFrame(frame);
  if (stx !== null) return stx;
  const match = frame.replace(/[\r\n\x03]+$/, "").match(TEXT_FRAME);
  return match ? Number(match[1] + match[2]) : null;
}

/** Ringkasan data yang sudah diterima. Potongan pertama dan terakhir bisa terpotong. */
export function scoreData(data) {
  const parts = data.split(/(?<=[\r\n\x03])/).filter((p) => p.trim());
  if (parts.length && !/[\r\n\x03]$/.test(parts[parts.length - 1])) parts.pop();
  if (parts.length > 1) parts.shift();
  let valid = 0;
  let weight = null;
  for (const part of parts) {
    const value = frameWeight(part);
    if (value !== null) {
      valid += 1;
      weight = value;
    }
  }
  return { bytes: data.length, frames: parts.length, valid, weight };
}

export const isReadable = (s) => s.valid >= 2 && s.valid * 5 >= s.frames * 4;

const NAMES = { "\x02": "<STX>", "\x03": "<ETX>\n", "\r": "<CR>", "\n": "<LF>\n" };

/** Karakter kendali ditulis namanya supaya terlihat. */
export const visible = (data) =>
  data.replace(/[\x00-\x1f\x7f]/g, (c) => NAMES[c] ?? `<${c.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}>`);

/** Kode ASCII desimal tiap karakter, satu baris per bingkai (seperti CekRs). */
export const asciiCodes = (data) =>
  data
    .split(/(?<=[\n\x03])/)
    .map((line) => [...line].map((c) => c.charCodeAt(0)).join(" "))
    .join("\n");
