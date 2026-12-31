import { warehouseFor } from "./signers";

// Kop cetakan selalu dari database: PT yang dipilih pada transaksi, kalau tidak ada Profil Perusahaan.
// Alamatnya alamat gudang tempat menimbang; gudang tanpa alamat memakai alamat perusahaan.
export function letterhead(tx, siteProfile) {
  const source = tx.site_profile_name
    ? { name: tx.site_profile_name, address: tx.site_profile_address, phone: tx.site_profile_phone, npwp: tx.site_profile_npwp }
    : { name: siteProfile?.company_name, address: siteProfile?.address, phone: siteProfile?.phone, npwp: siteProfile?.npwp };
  return {
    name: source.name || "",
    address: warehouseFor(tx)?.address || source.address || "",
    contact: [source.phone && `Telp. ${source.phone}`, source.npwp && `NPWP ${source.npwp}`].filter(Boolean).join("  "),
  };
}
