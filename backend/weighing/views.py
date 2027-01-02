import logging

from django.db import transaction
from django.db.models import Count, F, ProtectedError, Q, Sum
from django.utils.dateparse import parse_date

from rest_framework import viewsets, status
from rest_framework.views import APIView
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.authtoken.views import ObtainAuthToken
from rest_framework.authtoken.models import Token

from .models import (
    WeighingTransaction,
    Warehouse,
    Destination,
    Cargo,
    UserProfile,
    Unit,
    CustomerSupplier,
    WeighingType,
    WeighingScale,
    SiteProfile,
    PriceList,
    CashEntry,
    TareMaster,
    CancelledTransaction,
)
from django.contrib.auth.models import User
from .serializers import (
    WeighingTransactionSerializer,
    WarehouseSerializer,
    DestinationSerializer,
    CargoSerializer,
    UserSerializer,
    UnitSerializer,
    CustomerSupplierSerializer,
    WeighingTypeSerializer,
    WeighingScaleSerializer,
    SiteProfileSerializer,
    PriceListSerializer,
    CashEntrySerializer,
    TareMasterSerializer,
    CancelledTransactionSerializer,
)
from .permissions import (
    allowed_weighing_types,
    has_role,
    IsAdminOrOperatorMaster,
    IsAdminOrReadOnly,
    IsAdminOrReadOnlyMaster,
    IsAdminUserOnly,
    IsSuperUserOnly,
    CashEntryPermission,
    warehouse_scope,
)


logger = logging.getLogger(__name__)


class ChangePasswordView(APIView):
    """POST /api/change-password/ : user mengganti password miliknya sendiri."""

    permission_classes = [IsAuthenticated]
    MIN_LENGTH = 6

    def post(self, request):
        user = request.user
        old = str(request.data.get("old_password", ""))
        new = str(request.data.get("new_password", ""))
        if not user.check_password(old):
            return Response({"detail": "Password lama salah."}, status=status.HTTP_400_BAD_REQUEST)
        if len(new) < self.MIN_LENGTH:
            return Response(
                {"detail": f"Password baru minimal {self.MIN_LENGTH} karakter."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if new == old:
            return Response(
                {"detail": "Password baru harus berbeda dari password lama."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        with transaction.atomic():
            user.set_password(new)
            user.save(update_fields=["password"])
            # Token lama dibuang supaya perangkat lain harus masuk lagi.
            Token.objects.filter(user=user).delete()
            token = Token.objects.create(user=user)
        return Response({"token": token.key})


class CustomObtainAuthToken(ObtainAuthToken):
    def post(self, request, *args, **kwargs):
        serializer = self.serializer_class(
            data=request.data, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        token, created = Token.objects.get_or_create(user=user)
        roles = list(user.groups.values_list("name", flat=True))
        if user.is_superuser and "Admin" not in roles:
            roles.append("Admin")

        is_admin = user.is_superuser or "Admin" in roles
        if not is_admin and "Operator" in roles:
            try:
                profile = user.profile
            except UserProfile.DoesNotExist:
                profile = None
            if not profile or not profile.warehouse_id or not profile.weighing_scale_id:
                return Response(
                    {
                        "detail": "Akun operator belum ditugaskan ke warehouse dan alat timbang oleh Admin."
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
            if not profile.weighing_scale.is_active:
                return Response(
                    {"detail": "Alat timbang operator sedang nonaktif. Hubungi Admin."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        # Ambil info warehouse dari UserProfile (jika ada)
        warehouse_id = None
        warehouse_name = None
        weighing_scale_id = None
        weighing_scale_name = None
        weighing_scale_config = None
        try:
            profile = user.profile
            if profile.warehouse:
                warehouse_id = profile.warehouse.id
                warehouse_name = profile.warehouse.name
            if profile.weighing_scale and profile.weighing_scale.is_active:
                scale = profile.weighing_scale
                weighing_scale_id = scale.id
                weighing_scale_name = scale.name
                weighing_scale_config = {
                    "id": scale.id,
                    "name": scale.name,
                    "indicator_type": scale.indicator_type,
                    "baud_rate": scale.baud_rate,
                    "data_bits": scale.data_bits,
                    "stop_bits": scale.stop_bits,
                    "parity": scale.parity,
                }
        except UserProfile.DoesNotExist:
            pass

        return Response(
            {
                "token": token.key,
                "user_id": user.pk,
                "username": user.username,
                "roles": roles,
                "warehouse_id": warehouse_id,
                "warehouse_name": warehouse_name,
                "weighing_scale_id": weighing_scale_id,
                "weighing_scale_name": weighing_scale_name,
                "weighing_scale": weighing_scale_config,
            }
        )


class WeighingTransactionViewSet(viewsets.ModelViewSet):
    """
    Endpoint utama:
      GET    /api/weighing/            -> riwayat penimbangan
      POST   /api/weighing/sync/       -> terima satu ATAU banyak (list) transaksi
      POST   /api/weighing/reset/      -> hapus massal berdasarkan filter (Admin only)

    FIXED: permission_classes sebenarnya sudah diwajibkan lewat
    DEFAULT_PERMISSION_CLASSES di settings.py, tapi dicantumkan eksplisit di
    sini juga supaya jelas kalau dibaca langsung dari file ini bahwa endpoint
    ini WAJIB pakai token (lihat header Authorization di syncService.js).
    """

    serializer_class = WeighingTransactionSerializer
    permission_classes = [IsAuthenticated, IsAdminOrReadOnly]

    def get_queryset(self):
        queryset = WeighingTransaction.objects.all()
        scope = warehouse_scope(self.request.user)
        if scope is not None:
            queryset = queryset.filter(warehouse_id__in=scope)
        gte = self.request.query_params.get("created_at_local_gte", None)
        lte = self.request.query_params.get("created_at_local_lte", None)
        wh = self.request.query_params.get("warehouse_id", None)
        if gte:
            queryset = queryset.filter(created_at_local__gte=gte)
        if lte:
            queryset = queryset.filter(created_at_local__lte=lte)
        if wh:
            queryset = queryset.filter(warehouse_id=wh)
        return queryset

    @action(detail=False, methods=["get"], url_path="pending-second-weigh")
    def pending_second_weigh(self, request):
        queryset = self.get_queryset().filter(
            jenis_timbang="gross",
            berat_tara_kg__isnull=True,
            berat_bersih_kg__isnull=True,
            pasangan__isnull=True,
        )
        rows = self.get_serializer(queryset, many=True).data
        # Jenis timbangan di luar akses operator ditandai, supaya tidak ditawarkan
        # di layarnya tetapi nopolnya tetap dikenali kalau diketik.
        allowed = None if has_role(request.user, "Admin") else allowed_weighing_types(request.user)
        names = None if allowed is None else {item.name for item in allowed}
        return Response(
            [{**row, "can_process": names is None or row["weighing_type"] in names} for row in rows]
        )

    @action(detail=True, methods=["post"], url_path="cancel")
    def cancel(self, request, pk=None):
        """Hapus timbang pertama yang belum selesai, dengan alasan. Admin only."""
        user = request.user
        if not (user.is_superuser or user.groups.filter(name="Admin").exists()):
            return Response({"detail": "Hanya Admin yang dapat menghapus."}, status=status.HTTP_403_FORBIDDEN)
        reason = str(request.data.get("reason") or "").strip()[:255]
        if not reason:
            return Response({"detail": "Alasan wajib diisi."}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            tx = self.get_object()
            tx = WeighingTransaction.objects.select_for_update().get(pk=tx.pk)
            if tx.berat_tara_kg is not None or tx.pasangan_id is not None:
                return Response(
                    {"detail": "Transaksi ini sudah selesai ditimbang."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            CancelledTransaction.objects.create(
                transaction_id=tx.pk, nomor_polisi=tx.nomor_polisi, berat_kg=tx.berat_kg,
                jenis_muatan=tx.jenis_muatan, customer_supplier=tx.customer_supplier,
                operator=tx.operator, warehouse=tx.warehouse, weighed_at=tx.created_at_local,
                reason=reason, cancelled_by=user.username,
            )
            tx.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["get"], url_path="cancelled")
    def cancelled(self, request):
        user = request.user
        if not (user.is_superuser or user.groups.filter(name="Admin").exists()):
            return Response({"detail": "Hanya Admin."}, status=status.HTTP_403_FORBIDDEN)
        rows = CancelledTransaction.objects.select_related("warehouse")[:500]
        return Response(CancelledTransactionSerializer(rows, many=True).data)

    @action(detail=False, methods=["get"], url_path="stock")
    def stock(self, request):
        """
        Stok per gudang dan muatan dari timbangan yang sudah selesai.
        Arah barang dari pilihan operator; data lama tanpa arah ditebak dari berat:
        timbang pertama lebih berat = barang masuk, lebih ringan = barang keluar.
        Stok awal = seluruh pergerakan sebelum date_gte.
        """
        start = parse_date(request.query_params.get("date_gte", ""))
        end = parse_date(request.query_params.get("date_lte", ""))
        if not start or not end:
            return Response(
                {"detail": "Parameter date_gte dan date_lte wajib diisi."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        stock_in = Q(arah="in") | Q(arah="", berat_kg__gt=F("berat_tara_kg"))
        stock_out = Q(arah="out") | Q(arah="", berat_kg__lt=F("berat_tara_kg"))
        before = Q(created_at_local__date__lt=start)
        during = Q(created_at_local__date__gte=start)
        rows = (
            self.get_queryset()
            .filter(
                berat_tara_kg__isnull=False,
                berat_bersih_kg__isnull=False,
                created_at_local__date__lte=end,
            )
            .order_by()
            .values("warehouse_id", "warehouse__name", "jenis_muatan")
            .annotate(
                opening_in=Sum("berat_bersih_kg", filter=before & stock_in),
                opening_out=Sum("berat_bersih_kg", filter=before & stock_out),
                masuk=Sum("berat_bersih_kg", filter=during & stock_in),
                keluar=Sum("berat_bersih_kg", filter=during & stock_out),
                transaksi=Count("id", filter=during & (stock_in | stock_out)),
            )
        )

        result = []
        for row in rows:
            opening = (row["opening_in"] or 0) - (row["opening_out"] or 0)
            masuk, keluar = row["masuk"] or 0, row["keluar"] or 0
            result.append(
                {
                    "warehouse_id": row["warehouse_id"],
                    "gudang": row["warehouse__name"] or "Tanpa Gudang",
                    "muatan": row["jenis_muatan"] or "Tanpa Muatan",
                    "transaksi": row["transaksi"],
                    "stok_awal": opening,
                    "masuk": masuk,
                    "keluar": keluar,
                    "stok_akhir": opening + masuk - keluar,
                }
            )
        result.sort(key=lambda r: (r["gudang"], r["muatan"]))
        return Response(result)

    @action(detail=False, methods=["post"], url_path="sync")
    def sync(self, request):
        data = request.data
        items = data if isinstance(data, list) else [data]

        synced = []
        failed = []

        for item in items:
            serializer = self.get_serializer(data=item)
            if serializer.is_valid():
                # Satu item yang error tidak boleh menggagalkan seluruh antrean.
                try:
                    serializer.save()
                    synced.append(serializer.data)
                except Exception:
                    logger.exception("Gagal menyimpan transaksi %s", item.get("id"))
                    failed.append(
                        {
                            "id": item.get("id"),
                            "errors": {"server": ["Server gagal menyimpan data ini."]},
                        }
                    )
            else:
                failed.append({"id": item.get("id"), "errors": serializer.errors})

        return Response(
            {
                "synced_count": len(synced),
                "failed_count": len(failed),
                "synced": synced,
                "failed": failed,
            },
            status=status.HTTP_200_OK,
        )

    @action(detail=False, methods=["post"], url_path="reset")
    def reset(self, request):
        """Hapus massal transaksi berdasarkan filter tanggal & warehouse. Admin only."""
        user = request.user
        is_admin = user.is_superuser or user.groups.filter(name="Admin").exists()
        if not is_admin:
            return Response(
                {"detail": "Hanya Admin yang dapat melakukan reset data."},
                status=status.HTTP_403_FORBIDDEN,
            )

        gte = request.data.get("created_at_local_gte")
        lte = request.data.get("created_at_local_lte")
        wh = request.data.get("warehouse_id")

        if not gte or not lte:
            return Response(
                {
                    "detail": "Parameter created_at_local_gte dan created_at_local_lte wajib diisi."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        qs = WeighingTransaction.objects.filter(
            created_at_local__gte=gte,
            created_at_local__lte=lte,
        )
        if wh:
            qs = qs.filter(warehouse_id=wh)

        count, _ = qs.delete()
        return Response({"deleted_count": count}, status=status.HTTP_200_OK)


class WarehouseViewSet(viewsets.ModelViewSet):
    queryset = Warehouse.objects.all()
    serializer_class = WarehouseSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {"detail": "Gudang ini masih punya catatan kas, jadi tidak bisa dihapus."},
                status=status.HTTP_400_BAD_REQUEST,
            )


class DestinationViewSet(viewsets.ModelViewSet):
    queryset = Destination.objects.all()
    serializer_class = DestinationSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None


class CargoViewSet(viewsets.ModelViewSet):
    queryset = Cargo.objects.all()
    serializer_class = CargoSerializer
    permission_classes = [IsAdminOrOperatorMaster]
    pagination_class = None


class UserViewSet(viewsets.ModelViewSet):
    queryset = User.objects.all().order_by("id")
    serializer_class = UserSerializer
    permission_classes = [IsAdminUserOnly]
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        # Mencegah user menghapus akun dirinya sendiri secara tidak sengaja
        user_to_delete = self.get_object()
        if user_to_delete == request.user:
            return Response(
                {"detail": "Anda tidak dapat menghapus akun Anda sendiri."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)


class UnitViewSet(viewsets.ModelViewSet):
    queryset = Unit.objects.all().order_by("name")
    serializer_class = UnitSerializer
    permission_classes = [IsAdminOrOperatorMaster]
    pagination_class = None


class CustomerSupplierViewSet(viewsets.ModelViewSet):
    queryset = CustomerSupplier.objects.all().order_by("name")
    serializer_class = CustomerSupplierSerializer
    permission_classes = [IsAdminOrOperatorMaster]
    pagination_class = None


class WeighingTypeViewSet(viewsets.ModelViewSet):
    queryset = WeighingType.objects.all().order_by("name")
    serializer_class = WeighingTypeSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        if not (user.is_superuser or user.groups.filter(name="Admin").exists()):
            allowed = allowed_weighing_types(user)
            if allowed is not None:
                qs = qs.filter(pk__in=[item.pk for item in allowed])
        active_only = self.request.query_params.get("active_only")
        if active_only == "1":
            qs = qs.filter(is_active=True)
        return qs


class WeighingScaleViewSet(viewsets.ModelViewSet):
    queryset = WeighingScale.objects.all()
    serializer_class = WeighingScaleSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        is_admin = (
            self.request.user.is_superuser
            or self.request.user.groups.filter(name="Admin").exists()
        )
        if not is_admin:
            try:
                scale_id = self.request.user.profile.weighing_scale_id
            except UserProfile.DoesNotExist:
                scale_id = None
            qs = qs.filter(pk=scale_id, is_active=True) if scale_id else qs.none()
        active_only = self.request.query_params.get("active_only")
        if active_only == "1":
            qs = qs.filter(is_active=True)
        return qs


import os
import json
from django.conf import settings
from django.db import connections


class DatabaseConfigView(APIView):
    permission_classes = [IsAuthenticated, IsSuperUserOnly]

    def get(self, request):
        config_path = os.path.join(settings.BASE_DIR, "database_config.json")
        data = {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": "",
            "USER": "",
            "PASSWORD": "",
            "HOST": "",
            "PORT": "",
        }
        # Fallback to current active default DB settings
        default_db = settings.DATABASES.get("default", {})
        data["ENGINE"] = default_db.get("ENGINE", data["ENGINE"])
        data["NAME"] = default_db.get("NAME", data["NAME"])
        data["USER"] = default_db.get("USER", data["USER"])
        data["HOST"] = default_db.get("HOST", data["HOST"])
        data["PORT"] = default_db.get("PORT", data["PORT"])

        if os.path.exists(config_path):
            try:
                with open(config_path, "r") as f:
                    file_data = json.load(f)
                    for k in data:
                        if k in file_data:
                            data[k] = file_data[k]
            except Exception:
                pass

        if data["PASSWORD"]:
            data["PASSWORD"] = "********"

        return Response(data, status=status.HTTP_200_OK)

    def post(self, request):
        config_path = os.path.join(settings.BASE_DIR, "database_config.json")
        req_data = request.data

        required = ["ENGINE", "NAME"]
        for field in required:
            if not req_data.get(field):
                return Response(
                    {"detail": f"Field '{field}' wajib diisi."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # Retrieve old password if current password is empty or masked
        old_config = dict(settings.DATABASES.get("default", {}))
        if os.path.exists(config_path):
            try:
                with open(config_path, "r") as f:
                    old_config.update(json.load(f))
            except (OSError, ValueError):
                pass

        new_password = req_data.get("PASSWORD", "")
        if new_password == "********" or not new_password:
            # Password lama hanya boleh dipakai ulang ke server yang sama,
            # supaya tidak bisa dikirim ke host lain.
            same_target = all(
                str(req_data.get(key) or "") == str(old_config.get(key) or "")
                for key in ("ENGINE", "HOST", "PORT", "USER")
            )
            new_password = old_config.get("PASSWORD", "") if same_target else ""
            if (
                not same_target
                and old_config.get("PASSWORD")
                and req_data.get("ENGINE") != "django.db.backends.sqlite3"
            ):
                return Response(
                    {"detail": "Server database berubah, password wajib diisi ulang."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        new_config = {
            "ENGINE": req_data.get("ENGINE"),
            "NAME": req_data.get("NAME"),
            "USER": req_data.get("USER", ""),
            "PASSWORD": new_password,
            "HOST": req_data.get("HOST", ""),
            "PORT": req_data.get("PORT", ""),
        }

        # Validate engine choices
        valid_engines = [
            "django.db.backends.postgresql",
            "django.db.backends.mysql",
            "django.db.backends.sqlite3",
            "django.db.backends.oracle",
        ]
        if new_config["ENGINE"] not in valid_engines:
            return Response(
                {"detail": "Engine database tidak valid."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Test database connection dynamically
        from django.db.utils import ConnectionHandler
        from django.db import DEFAULT_DB_ALIAS

        test_config = dict(new_config)
        if test_config["ENGINE"] == "django.db.backends.sqlite3":
            from pathlib import Path

            db_path = Path(test_config["NAME"])
            if not db_path.is_absolute():
                db_path = (settings.BASE_DIR / db_path).resolve()
            db_path.parent.mkdir(parents=True, exist_ok=True)
            test_config["NAME"] = str(db_path)

        test_databases = {DEFAULT_DB_ALIAS: test_config}
        test_connections = ConnectionHandler(test_databases)

        try:
            conn = test_connections[DEFAULT_DB_ALIAS]
            conn.ensure_connection()
            conn.close()
        except Exception as e:
            return Response(
                {"detail": f"Koneksi gagal: {str(e)}", "success": False},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Save config files
        try:
            # Berisi password: hanya pemilik proses yang boleh membaca.
            fd = os.open(config_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            os.chmod(config_path, 0o600)
            with os.fdopen(fd, "w") as f:
                json.dump(new_config, f, indent=4)
        except Exception as e:
            return Response(
                {"detail": f"Gagal menulis file konfigurasi: {str(e)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        # Apply settings dynamically to current process
        settings.DATABASES[DEFAULT_DB_ALIAS] = test_config
        connections[DEFAULT_DB_ALIAS].close()

        return Response(
            {
                "detail": "Konfigurasi database berhasil disimpan dan diterapkan.",
                "success": True,
            },
            status=status.HTTP_200_OK,
        )


class SiteProfileView(APIView):
    """
    Endpoint singleton profil perusahaan pemilik timbangan:
      GET /api/site-profile/  -> Ambil profil perusahaan
      PUT /api/site-profile/  -> Update profil perusahaan (hanya Admin)
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = SiteProfile.get_instance()
        if profile is None:
            return Response({})
        return Response(SiteProfileSerializer(profile).data)

    def put(self, request):
        if (
            not request.user.is_superuser
            and not request.user.groups.filter(name="Admin").exists()
        ):
            return Response(
                {"detail": "Hanya admin yang dapat mengubah profil perusahaan."},
                status=status.HTTP_403_FORBIDDEN,
            )
        profile = SiteProfile.get_instance()
        serializer = SiteProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class SiteProfileViewSet(viewsets.ModelViewSet):
    """
    CRUD Endpoint daftar profil perusahaan / PT pemilik timbangan:
      GET    /api/site-profiles/       -> List semua PT
      POST   /api/site-profiles/       -> Tambah PT baru
      PUT    /api/site-profiles/<id>/  -> Edit PT
      DELETE /api/site-profiles/<id>/  -> Hapus PT
    """

    queryset = SiteProfile.objects.all().order_by("id")
    serializer_class = SiteProfileSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None


class PriceListViewSet(viewsets.ModelViewSet):
    """
    CRUD Endpoint Master Harga per kg berdasarkan jenis muatan dan tanggal efektif:
      GET    /api/price-lists/        -> List semua master harga
      POST   /api/price-lists/        -> Tambah harga baru
      PUT    /api/price-lists/<id>/   -> Edit harga
      DELETE /api/price-lists/<id>/   -> Hapus harga
      GET    /api/price-lists/active/?cargo_name=...&date=...&warehouse_id=... -> Ambil harga aktif
    """

    queryset = PriceList.objects.select_related("warehouse").order_by(
        "-effective_date", "-created_at"
    )
    serializer_class = PriceListSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None

    def get_queryset(self):
        """Selain Admin hanya menerima harga gudangnya dan harga semua gudang."""
        scope = warehouse_scope(self.request.user)
        qs = super().get_queryset()
        return qs if scope is None else qs.filter(Q(warehouse=None) | Q(warehouse__in=scope))

    @action(detail=False, methods=["get"], url_path="active")
    def get_active_price(self, request):
        cargo_name = request.query_params.get("cargo_name", "").strip()
        date_str = request.query_params.get("date", "").strip()

        if not cargo_name:
            return Response(
                {"detail": "Parameter cargo_name diperlukan."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from django.utils.dateparse import parse_date
        from django.utils import timezone

        target_date = parse_date(date_str) if date_str else timezone.now().date()
        if not target_date:
            target_date = timezone.now().date()

        warehouse_id = request.query_params.get("warehouse_id", "")
        price_obj = PriceList.get_price_for(
            cargo_name, target_date, int(warehouse_id) if warehouse_id.isdigit() else None
        )
        if price_obj:
            return Response(PriceListSerializer(price_obj).data)
        return Response(
            {
                "detail": "Harga tidak ditemukan untuk jenis muatan dan tanggal tersebut.",
                "price_per_kg": None,
            },
            status=status.HTTP_404_NOT_FOUND,
        )


class CashEntryViewSet(viewsets.ModelViewSet):
    """CRUD kas manual, lihat CashEntryPermission. Filter: date_gte, date_lte, warehouse_id."""

    serializer_class = CashEntrySerializer
    permission_classes = [IsAuthenticated, CashEntryPermission]
    pagination_class = None

    def get_queryset(self):
        qs = CashEntry.objects.select_related("warehouse", "to_warehouse")
        scope = warehouse_scope(self.request.user)
        if scope is not None:
            qs = qs.filter(Q(warehouse_id__in=scope) | Q(to_warehouse_id__in=scope))
        params = self.request.query_params
        for param, lookup in (
            ("date_gte", "date__gte"),
            ("date_lte", "date__lte"),
        ):
            if params.get(param):
                qs = qs.filter(**{lookup: params[param]})
        warehouse = params.get("warehouse_id")
        if warehouse:
            # Transfer tampil di gudang asal maupun tujuan.
            qs = qs.filter(Q(warehouse_id=warehouse) | Q(to_warehouse_id=warehouse))
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user.username)


class TareMasterViewSet(viewsets.ModelViewSet):
    """Semua pengguna boleh membaca; hanya Admin yang mengubah."""

    queryset = TareMaster.objects.all()
    serializer_class = TareMasterSerializer
    permission_classes = [IsAdminOrReadOnlyMaster]
    pagination_class = None

    def perform_create(self, serializer):
        serializer.save(updated_by=self.request.user.username)

    perform_update = perform_create
