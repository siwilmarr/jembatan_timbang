/**
 * Ambil semua halaman dari endpoint DRF yang berpaginasi (50 baris per halaman).
 * Mengembalikan null kalau salah satu halaman gagal, supaya pemanggil tidak
 * menganggap daftar yang terpotong sebagai daftar lengkap.
 */
export async function fetchAllRows(url, token) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const separator = url.includes("?") ? "&" : "?";
    const res = await fetch(`${url}${separator}page=${page}`, {
      headers: { Authorization: `Token ${token}` },
    });
    if (!res.ok) return null;
    const payload = await res.json();
    if (Array.isArray(payload)) return payload;
    rows.push(...(payload.results || []));
    if (!payload.next) return rows;
  }
}
