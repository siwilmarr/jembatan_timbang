import uuid
from decimal import Decimal
from django.db import models, transaction
from django.contrib.auth.models import User
from django.utils import timezone


class Warehouse(models.Model):
    name = models.CharField(max_length=100, unique=True)
    code = models.CharField(max_length=20, unique=True, blank=True)
    # Alamat di kop cetakan. Kosong = alamat perusahaan.
    address = models.TextField(blank=True, default="")
    # Tanda tangan ketiga pada bukti timbang. Kosong = ikut pengaturan cetakan di perangkat.
    checker_title = models.CharField(max_length=50, blank=True, default="")
    checker_name = models.CharField(max_length=100, blank=True, default="")

    def __str__(self):
        return self.name


class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    warehouse = models.ForeignKey(
        Warehouse, on_delete=models.SET_NULL, null=True, blank=True
    )
    weighing_scale = models.ForeignKey(
        "WeighingScale", on_delete=models.SET_NULL, null=True, blank=True
    )
    # Jenis timbangan yang boleh dipakai operator. Kosong = semua.
    weighing_types = models.ManyToManyField("WeighingType", blank=True)

    def __str__(self):
        return f"{self.user.username} - {self.warehouse.name if self.warehouse else 'No Warehouse'}"


class Destination(models.Model):
    name = models.CharField(max_length=100, unique=True)

    def __str__(self):
        return self.name


class Cargo(models.Model):
    name = models.CharField(max_length=100, unique=True)

    def __str__(self):
        return self.name


class Unit(models.Model):
    """Master jenis/tipe kendaraan (contoh: Fuso, Tronton, Dump Truck)."""

    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True, default="")
    # Tarif jasa timbang per truk, menurut waktu penimbangan selesai. 0 = tanpa tarif.
    tarif_siang = models.DecimalField(max_digits=12, decimal_places=2, default=0)  # 06.00-16.00
    tarif_malam = models.DecimalField(max_digits=12, decimal_places=2, default=0)  # 16.00-06.00
    tarif_minggu = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    def tarif_at(self, moment):
        """`moment` memakai jam setempat perangkat yang menimbang."""
        if moment.weekday() == 6:
            return self.tarif_minggu
        return self.tarif_siang if 6 <= moment.hour < 16 else self.tarif_malam

    def __str__(self):
        return self.name


class TareMaster(models.Model):
    """Berat kosong per nomor polisi, untuk timbang satu kali."""

    nomor_polisi = models.CharField(max_length=20, unique=True)
    tara_kg = models.DecimalField(max_digits=10, decimal_places=2)
    unit = models.CharField(max_length=100, blank=True, default="")
    updated_by = models.CharField(max_length=150, blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["nomor_polisi"]

    def __str__(self):
        return f"{self.nomor_polisi} - {self.tara_kg}kg"


class CancelledTransaction(models.Model):
    """Jejak timbang pertama yang dihapus sebelum timbang kedua."""

    transaction_id = models.UUIDField(unique=True)
    nomor_polisi = models.CharField(max_length=20)
    berat_kg = models.DecimalField(max_digits=10, decimal_places=2)
    jenis_muatan = models.CharField(max_length=100, blank=True, default="")
    customer_supplier = models.CharField(max_length=100, blank=True, default="")
    operator = models.CharField(max_length=100, blank=True, default="")
    warehouse = models.ForeignKey(Warehouse, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    weighed_at = models.DateTimeField()
    reason = models.CharField(max_length=255)
    cancelled_by = models.CharField(max_length=150)
    cancelled_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-cancelled_at"]


class CustomerSupplier(models.Model):
    """Master data pelanggan (customer) atau pemasok (supplier)."""

    TYPE_CHOICES = [
        ("customer", "Customer"),
        ("supplier", "Supplier"),
        ("both", "Customer & Supplier"),
    ]
    name = models.CharField(max_length=150, unique=True)
    type = models.CharField(max_length=10, choices=TYPE_CHOICES, default="customer")
    contact = models.CharField(max_length=100, blank=True, default="")
    address = models.TextField(blank=True, default="")

    def __str__(self):
        return f"{self.name} ({self.get_type_display()})"


class WeighingType(models.Model):
    """
    Master jenis timbangan beserta konfigurasi spesifik per tipe.
    Contoh: Kelapa Sawit (potongan 3%), Pupuk (tanpa potongan), dst.
    """

    name = models.CharField(max_length=100, unique=True)
    description = models.TextField(blank=True, default="")
    # Potongan berat otomatis dalam persen (0-100). Misal: 3.5 = 3.5%
    deduction_percent = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=0,
        help_text="Potongan berat otomatis dalam persen (0 = tidak ada potongan)",
    )
    # Validasi field wajib diisi oleh operator
    require_driver = models.BooleanField(
        default=True, help_text="Nama driver wajib diisi"
    )
    require_destination = models.BooleanField(
        default=True, help_text="Tujuan wajib diisi"
    )
    require_cargo = models.BooleanField(
        default=True, help_text="Jenis muatan wajib diisi"
    )
    require_customer = models.BooleanField(
        default=False, help_text="Customer/Supplier wajib diisi"
    )
    require_unit = models.BooleanField(
        default=False, help_text="Jenis unit kendaraan wajib diisi"
    )
    # Batas berat kendaraan maksimal (0 = tidak dibatasi)
    max_weight_kg = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=0,
        help_text="Batas berat kendaraan maksimal dalam kg (0 = tidak dibatasi)",
    )
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name


class WeighingScale(models.Model):
    """
    Master alat timbangan fisik (indikator) beserta spesifikasi protokol serial.
    Contoh: Timbangan 01 (CAS - 9600 baud), Timbangan 02 (GSC - 4800 baud), dst.
    """

    INDICATOR_CHOICES = [
        ("CAS", "CAS (Format Detail)"),
        ("GSC", "GSC (Format Sederhana)"),
        ("UMUM", "Umum (ambil angka berat dari tiap baris)"),
    ]
    name = models.CharField(max_length=100, unique=True)
    indicator_type = models.CharField(
        max_length=10, choices=INDICATOR_CHOICES, default="CAS"
    )
    baud_rate = models.IntegerField(default=9600)
    data_bits = models.IntegerField(default=8)
    stop_bits = models.IntegerField(default=1)
    parity = models.CharField(max_length=10, default="none")
    description = models.TextField(blank=True, default="")
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.name} ({self.get_indicator_type_display()})"


class WeighingTransaction(models.Model):
    """
    Satu baris = satu transaksi timbang (bisa gross atau tare).
    UUID dibuat di FRONTEND (bukan backend) agar idempotent saat sync ulang.
    """

    STATUS_CHOICES = [
        ("pending", "Pending"),
        ("synced", "Synced"),
    ]

    JENIS_TIMBANG = [
        ("gross", "Timbangan Masuk (Gross)"),
        ("tare", "Timbangan Keluar (Tare)"),
    ]

    ARAH = [("in", "Barang Masuk"), ("out", "Barang Keluar")]

    # UUID dari frontend jadi primary key -> mencegah duplikasi saat retry sync
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    nomor_polisi = models.CharField(max_length=20)
    nama_driver = models.CharField(max_length=100, blank=True)
    jenis_muatan = models.CharField(max_length=100, blank=True)
    tujuan = models.CharField(max_length=100, blank=True)
    jenis_timbang = models.CharField(max_length=10, choices=JENIS_TIMBANG)
    warehouse = models.ForeignKey(
        Warehouse, null=True, blank=True, on_delete=models.SET_NULL
    )

    # Fields added for new master configurations
    unit = models.CharField(max_length=100, blank=True, default="")
    customer_supplier = models.CharField(max_length=100, blank=True, default="")
    customer_address = models.TextField(blank=True, default="")
    harga_per_kg = models.DecimalField(
        max_digits=12, decimal_places=2, default=0.00, null=True, blank=True
    )
    total_harga = models.DecimalField(
        max_digits=15, decimal_places=2, default=0.00, null=True, blank=True
    )
    weighing_type = models.CharField(max_length=100, blank=True, default="")
    deduction_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=0.00
    )
    berat_potongan_kg = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )

    # Profil perusahaan yang dipilih saat penimbangan (snapshot)
    site_profile = models.ForeignKey(
        "SiteProfile",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="transactions",
    )
    site_profile_name = models.CharField(max_length=200, blank=True, default="")
    site_profile_address = models.TextField(blank=True, default="")
    site_profile_phone = models.CharField(max_length=50, blank=True, default="")
    site_profile_npwp = models.CharField(max_length=50, blank=True, default="")

    berat_kg = models.DecimalField(max_digits=10, decimal_places=2)
    berat_tara_kg = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    berat_bersih_kg = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )  # diisi kalau sudah ada pasangan gross/tare

    # Pasangan transaksi (gross <-> tare) untuk kendaraan yang sama
    pasangan = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    operator = models.CharField(max_length=100, blank=True)

    # Dipilih operator. Kosong (data lama) = ditebak dari urutan berat.
    arah = models.CharField(max_length=3, choices=ARAH, blank=True, default="")

    # Terisi = ada berat yang diketik manual (mis. listrik mati), bukan dari indikator.
    manual_reason = models.CharField(max_length=255, blank=True, default="")

    # Timbang satu kali: berat kosong diambil dari TareMaster.
    tare_from_master = models.BooleanField(default=False)
    # Waktu penimbangan selesai (timbang kedua atau timbang satu kali).
    second_weigh_at = models.DateTimeField(null=True, blank=True)
    # Tarif jasa timbang, dihitung server dari jenis kendaraan.
    tarif = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    # Jejak waktu untuk audit selisih lokal vs server (lihat spesifikasi Bagian 3B)
    created_at_local = models.DateTimeField()
    created_at_server = models.DateTimeField(auto_now_add=True)

    sync_status = models.CharField(
        max_length=10, choices=STATUS_CHOICES, default="synced"
    )

    class Meta:
        ordering = ["-created_at_server"]
        indexes = [
            models.Index(fields=["nomor_polisi"]),
            models.Index(fields=["created_at_local"]),
        ]

    def __str__(self):
        return f"{self.nomor_polisi} - {self.jenis_timbang} - {self.berat_kg}kg"

    def try_pair(self):
        """
        Cari pasangan (gross<->tare) dengan nomor_polisi sama yang belum
        terhubung, lalu hitung berat_bersih_kg untuk KEDUA sisi.
        Dipanggil setelah transaksi ini disimpan (lihat serializers.py).

        Dibungkus transaction.atomic() + select_for_update() supaya kalau
        2 request sync datang hampir bersamaan (mis. 2 device sync di waktu
        yang sama), keduanya tidak bisa memasangkan kandidat yang sama secara
        ganda (race condition).

        Catatan: select_for_update() butuh backend yang mendukung row-locking
        sungguhan (PostgreSQL). Di SQLite (dev), Django tetap menjalankannya
        tapi lock efektif di level database file, bukan per-baris — cukup
        aman untuk development single-process, tapi validasi race condition
        yang sesungguhnya baru berarti di PostgreSQL produksi.
        """
        if self.pasangan_id is not None:
            return  # sudah punya pasangan, tidak perlu diproses lagi

        lawan_jenis = "tare" if self.jenis_timbang == "gross" else "gross"

        with transaction.atomic():
            pasangan = (
                WeighingTransaction.objects.select_for_update()
                .filter(
                    nomor_polisi=self.nomor_polisi,
                    jenis_timbang=lawan_jenis,
                    pasangan__isnull=True,
                    # Jangan pasangkan dengan transaksi yang sudah selesai timbang kedua.
                    berat_tara_kg__isnull=True,
                    berat_bersih_kg__isnull=True,
                )
                .exclude(pk=self.pk)
                # FIFO: pasangkan dengan trip yang PALING LAMA menunggu duluan,
                # bukan yang paling baru — supaya kendaraan yang bolak-balik
                # beberapa kali sehari tidak tertukar pasangan trip-nya.
                .order_by("created_at_local")
                .first()
            )

            if pasangan is None:
                return  # belum ada pasangannya, tunggu sync berikutnya

            # Kunci ulang diri sendiri di dalam transaksi yang sama, untuk jaga-jaga
            # kalau request paralel lain sudah keburu memasangkan `self` duluan
            # di antara pengecekan pasangan_id di atas dan titik ini.
            self_locked = WeighingTransaction.objects.select_for_update().get(
                pk=self.pk
            )
            if self_locked.pasangan_id is not None:
                return

            gross_tx = self if self.jenis_timbang == "gross" else pasangan
            tare_tx = self if self.jenis_timbang == "tare" else pasangan

            # Hitung berat bersih setelah potongan otomatis
            berat_bersih_sebelum_potongan = abs(gross_tx.berat_kg - tare_tx.berat_kg)
            deduction_percent = max(
                gross_tx.deduction_percent or 0, tare_tx.deduction_percent or 0
            )
            berat_potongan = (
                berat_bersih_sebelum_potongan * Decimal(deduction_percent) / 100
            )
            berat_bersih = berat_bersih_sebelum_potongan - berat_potongan

            # Hitung total harga jika harga_per_kg terisi
            harga_kg = gross_tx.harga_per_kg or tare_tx.harga_per_kg or 0
            if not harga_kg:
                cargo_name = gross_tx.jenis_muatan or tare_tx.jenis_muatan
                ref_dt = timezone.localtime(
                    gross_tx.created_at_local or tare_tx.created_at_local
                )
                if cargo_name:
                    pl = PriceList.get_price_for(
                        cargo_name,
                        ref_dt.date(),
                        gross_tx.warehouse_id or tare_tx.warehouse_id,
                    )
                    if pl:
                        harga_kg = pl.price_per_kg

            cust_addr = gross_tx.customer_address or tare_tx.customer_address or ""
            sp = gross_tx.site_profile or tare_tx.site_profile
            sp_name = gross_tx.site_profile_name or tare_tx.site_profile_name or ""
            sp_address = (
                gross_tx.site_profile_address or tare_tx.site_profile_address or ""
            )
            sp_phone = gross_tx.site_profile_phone or tare_tx.site_profile_phone or ""
            sp_npwp = gross_tx.site_profile_npwp or tare_tx.site_profile_npwp or ""
            total_bayar = round(berat_bersih * harga_kg, 2) if harga_kg else 0

            # Hubungkan dan simpan DUA-duanya
            WeighingTransaction.objects.filter(pk=gross_tx.pk).update(
                pasangan=tare_tx,
                customer_address=cust_addr,
                harga_per_kg=harga_kg,
                total_harga=total_bayar,
                berat_potongan_kg=berat_potongan,
                berat_bersih_kg=berat_bersih,
                site_profile=sp,
                site_profile_name=sp_name,
                site_profile_address=sp_address,
                site_profile_phone=sp_phone,
                site_profile_npwp=sp_npwp,
            )
            WeighingTransaction.objects.filter(pk=tare_tx.pk).update(
                pasangan=gross_tx,
                customer_address=cust_addr,
                harga_per_kg=harga_kg,
                total_harga=total_bayar,
                berat_potongan_kg=berat_potongan,
                berat_bersih_kg=berat_bersih,
                site_profile=sp,
                site_profile_name=sp_name,
                site_profile_address=sp_address,
                site_profile_phone=sp_phone,
                site_profile_npwp=sp_npwp,
            )


class SiteProfile(models.Model):
    """
    Profil perusahaan pemilik jembatan timbang (singleton).
    Data ini dicetak sebagai kop/header pada kwitansi/struk penimbangan.
    """

    company_name = models.CharField(max_length=200, default="JEMBATAN TIMBANG")
    address = models.TextField(blank=True, default="")
    phone = models.CharField(max_length=50, blank=True, default="")
    email = models.CharField(max_length=100, blank=True, default="")
    website = models.CharField(max_length=200, blank=True, default="")
    npwp = models.CharField(max_length=50, blank=True, default="")

    class Meta:
        verbose_name = "Profil Perusahaan"
        verbose_name_plural = "Profil Perusahaan"

    def __str__(self):
        return self.company_name

    @classmethod
    def get_instance(cls):
        """Ambil profil pertama jika ada, tanpa membuat otomatis."""
        return cls.objects.order_by("id").first()


class PriceList(models.Model):
    """
    Master harga per kg berdasarkan jenis muatan dan tanggal efektif.
    Sistem otomatis memilih harga yang berlaku pada tanggal transaksi.
    Tanpa gudang = berlaku di semua gudang yang tidak punya harga sendiri.
    """

    warehouse = models.ForeignKey(
        Warehouse,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="+",
        verbose_name="Gudang",
    )
    cargo_name = models.CharField(
        max_length=100,
        verbose_name="Jenis Muatan",
        help_text="Nama jenis muatan (harus sesuai dengan yang diinput di form timbang)",
    )
    price_per_kg = models.DecimalField(
        max_digits=14, decimal_places=2, verbose_name="Harga per kg (Rp)"
    )
    effective_date = models.DateField(
        verbose_name="Berlaku Mulai", help_text="Harga berlaku mulai tanggal ini"
    )
    note = models.CharField(
        max_length=255, blank=True, default="", verbose_name="Catatan"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Master Harga"
        verbose_name_plural = "Master Harga"
        ordering = ["-effective_date", "-created_at"]

    def __str__(self):
        return f"{self.cargo_name} - Rp {self.price_per_kg:,.0f}/kg (berlaku {self.effective_date})"

    @classmethod
    def get_price_for(cls, cargo_name, on_date, warehouse_id=None):
        """
        Ambil harga per kg yang berlaku untuk jenis muatan tertentu
        pada tanggal tertentu. Pilih harga dengan effective_date terbaru
        yang tidak melebihi on_date. Harga khusus gudang didahulukan dari
        harga semua gudang.
        """
        return (
            cls.objects.filter(
                models.Q(warehouse=None) | models.Q(warehouse=warehouse_id),
                cargo_name__iexact=cargo_name,
                effective_date__lte=on_date,
            )
            .order_by(
                models.F("warehouse").asc(nulls_last=True),
                "-effective_date",
                "-created_at",
            )
            .first()
        )


class CashEntry(models.Model):
    """
    Catatan kas per gudang: pemasukan lain, pengeluaran, dan transfer.
    Transfer disimpan satu baris (warehouse -> to_warehouse) supaya sisi keluar
    dan masuk tidak mungkin berbeda.
    """

    TYPE_CHOICES = [
        ("in", "Pemasukan"),
        ("out", "Pengeluaran"),
        ("transfer", "Transfer antar gudang"),
    ]

    date = models.DateField()
    entry_type = models.CharField(max_length=8, choices=TYPE_CHOICES)
    category = models.CharField(max_length=100)
    description = models.CharField(max_length=255, blank=True, default="")
    amount = models.DecimalField(max_digits=15, decimal_places=2)
    # Untuk transfer: gudang asal.
    warehouse = models.ForeignKey(
        Warehouse, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    to_warehouse = models.ForeignKey(
        Warehouse, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_by = models.CharField(max_length=150, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-date", "-created_at"]
        indexes = [models.Index(fields=["date"])]

    def __str__(self):
        return f"{self.date} {self.get_entry_type_display()} {self.amount}"
