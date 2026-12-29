// Kop cetakan selalu dari database: PT yang dipilih pada transaksi, kalau tidak ada Profil Perusahaan.
export function letterhead(tx, siteProfile) {
  const source = tx.site_profile_name
    ? { name: tx.site_profile_name, address: tx.site_profile_address, phone: tx.site_profile_phone, npwp: tx.site_profile_npwp }
    : { name: siteProfile?.company_name, address: siteProfile?.address, phone: siteProfile?.phone, npwp: siteProfile?.npwp };
  return {
    name: source.name || "",
    address: source.address || "",
    contact: [source.phone && `Telp. ${source.phone}`, source.npwp && `NPWP ${source.npwp}`].filter(Boolean).join("  "),
  };
}
