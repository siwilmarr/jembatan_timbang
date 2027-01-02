// Pemilihan master harga. Pasangannya di server: PriceList.get_price_for.
const same = (a, b) => (a || "").trim().toLowerCase() === (b || "").trim().toLowerCase();

/** Tanggal (bawaan: hari ini) menurut jam perangkat, yyyy-mm-dd. */
export function localToday(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/** Harga terbaru yang sudah berlaku pada onDate (bawaan: hari ini), khusus gudang itu saja ("" = harga semua gudang). */
export function currentPrice(priceLists, cargoName, warehouseId = "", onDate = localToday()) {
  return priceLists
    .filter((p) => same(p.cargo_name, cargoName) && String(p.warehouse ?? "") === String(warehouseId ?? "") && p.effective_date <= onDate)
    .sort((a, b) => b.effective_date.localeCompare(a.effective_date) || b.id - a.id)[0] || null;
}

/** Harga yang dipakai gudang: harga khusus gudang didahulukan, lalu harga semua gudang. */
export const priceFor = (priceLists, cargoName, warehouseId, onDate) =>
  (cargoName && (currentPrice(priceLists, cargoName, warehouseId, onDate) || currentPrice(priceLists, cargoName, "", onDate))) || null;

/** Nama muatan sesuai Kelola Muatan walau beda huruf besar/kecil; selain itu nama aslinya. */
export const cargoNameIn = (cargos, name) => cargos.find((c) => same(c.name, name))?.name || name;
