/** Format angka Indonesia: titik untuk ribuan, koma untuk desimal (maks. 2). */
export const formatNumber = (value) =>
  Number(value || 0).toLocaleString("id-ID", { maximumFractionDigits: 2 });

export const formatKg = (value) => `${formatNumber(value)} kg`;

export const formatRupiah = (value) => `Rp ${formatNumber(value)}`;
