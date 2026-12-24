# Jembatan Timbang Desktop

Aplikasi Windows yang memuat frontend dari komputer (bisa dibuka tanpa internet),
menyimpan timbangan secara lokal, dan mengirimnya otomatis saat ada koneksi.

## Membuat installer

    cd frontend && npm ci
    cd ../desktop && npm install
    npm run dist:win

Hasil: `desktop/dist/JembatanTimbang-Setup-<versi>.exe`.

## Di komputer pos timbang

1. Jalankan installer (tidak perlu hak admin). Windows SmartScreen mungkin
   memperingatkan karena installer belum ditandatangani: "More info" > "Run anyway".
2. Masuk **sekali saat ada internet**. Setelah itu timbang bisa jalan offline.
   Jangan tekan "Keluar" saat offline.
3. Klik "Hubungkan Timbangan". Port yang dipilih diingat.

Alamat server ada di `%APPDATA%\Jembatan Timbang\pengaturan.json`
(menu Aplikasi > Buka file pengaturan server), lalu mulai ulang aplikasi.

Riwayat lengkap, laporan, cashflow, dan panel admin tetap membutuhkan internet.
