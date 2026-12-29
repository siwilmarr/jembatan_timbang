// Format kontinu 12 byte ala Yaohua XK3190 (dipakai juga indikator sejenis):
//   STX, tanda, 6 digit berat, posisi desimal, 2 karakter XOR, ETX
// XOR dihitung dari tanda sampai posisi desimal. Tidak ada CR/LF.
const FRAME = /\x02([+-]\d{6}[0-4])([0-9A-F]{2})\x03/;

/** Berat dalam bingkai, atau null kalau bukan format ini atau checksum salah. */
export function parseStxFrame(frame) {
  const match = frame.match(FRAME);
  if (!match) return null;
  const [, body, check] = match;
  const xor = [...body].reduce((acc, ch) => acc ^ ch.charCodeAt(0), 0);
  if (xor !== parseInt(check, 16)) return null;
  const value = Number(body.slice(1, 7)) / 10 ** Number(body[7]);
  return body[0] === "-" && value !== 0 ? -value : value;
}
