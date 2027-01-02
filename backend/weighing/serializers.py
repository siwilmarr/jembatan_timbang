from rest_framework import serializers
from django.contrib.auth.models import User, Group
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


from .permissions import ROLE_MANUAL, ROLES, allowed_weighing_types, has_role, warehouse_scope
from django.db import transaction
from django.utils.html import strip_tags
from django.utils.dateparse import parse_datetime


class WeighingScaleSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeighingScale
        fields = [
            "id",
            "name",
            "indicator_type",
            "baud_rate",
            "data_bits",
            "stop_bits",
            "parity",
            "description",
            "is_active",
        ]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value


class WarehouseSerializer(serializers.ModelSerializer):
    class Meta:
        model = Warehouse
        fields = ["id", "name", "code", "address", "checker_title", "checker_name"]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value

    def validate_code(self, value):
        return strip_tags(value).strip() if value else value

    def validate_address(self, value):
        return strip_tags(value).strip() if value else value

    def validate_checker_title(self, value):
        return strip_tags(value).strip() if value else value

    def validate_checker_name(self, value):
        return strip_tags(value).strip() if value else value


class DestinationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Destination
        fields = ["id", "name"]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value


class CargoSerializer(serializers.ModelSerializer):
    class Meta:
        model = Cargo
        fields = ["id", "name"]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value

    @transaction.atomic
    def update(self, instance, validated_data):
        # Master harga menyimpan nama muatan, jadi ikut diganti.
        old_name = instance.name
        cargo = super().update(instance, validated_data)
        if cargo.name != old_name:
            PriceList.objects.filter(cargo_name__iexact=old_name).update(cargo_name=cargo.name)
        return cargo


class UnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = Unit
        fields = ["id", "name", "description", "tarif_siang", "tarif_malam", "tarif_minggu"]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value


class CustomerSupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerSupplier
        fields = ["id", "name", "type", "contact", "address"]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value


class WeighingTypeSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeighingType
        fields = [
            "id",
            "name",
            "description",
            "deduction_percent",
            "require_driver",
            "require_destination",
            "require_cargo",
            "require_customer",
            "require_unit",
            "max_weight_kg",
            "is_active",
        ]

    def validate_name(self, value):
        return strip_tags(value).strip() if value else value


class WeighingTransactionSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField()
    warehouse_name = serializers.ReadOnlyField(source="warehouse.name", default=None)
    site_profile_id = serializers.PrimaryKeyRelatedField(
        source="site_profile",
        queryset=SiteProfile.objects.all(),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = WeighingTransaction
        fields = [
            "id",
            "nomor_polisi",
            "nama_driver",
            "jenis_muatan",
            "tujuan",
            "jenis_timbang",
            "berat_kg",
            "berat_tara_kg",
            "berat_bersih_kg",
            "pasangan",
            "operator",
            "warehouse",
            "warehouse_name",
            "created_at_local",
            "created_at_server",
            "sync_status",
            "unit",
            "customer_supplier",
            "customer_address",
            "harga_per_kg",
            "total_harga",
            "weighing_type",
            "deduction_percent",
            "berat_potongan_kg",
            "site_profile_id",
            "site_profile_name",
            "site_profile_address",
            "site_profile_phone",
            "site_profile_npwp",
            "arah",
            "manual_reason",
            "tare_from_master",
            "second_weigh_at",
            "tarif",
        ]
        read_only_fields = [
            "tarif",
            "created_at_server",
            "sync_status",
            "berat_bersih_kg",
            "pasangan",
            "berat_potongan_kg",
        ]

    def validate(self, attrs):
        # Sanitize all incoming string input fields from potential XSS injection
        string_fields = [
            "nomor_polisi",
            "nama_driver",
            "jenis_muatan",
            "tujuan",
            "operator",
            "unit",
            "customer_supplier",
            "customer_address",
            "weighing_type",
            "manual_reason",
        ]
        for field in string_fields:
            if field in attrs and isinstance(attrs[field], str):
                attrs[field] = strip_tags(attrs[field]).strip()

        request = self.context.get("request")
        if request and request.user.is_authenticated:
            is_admin = (
                request.user.is_superuser
                or request.user.groups.filter(name="Admin").exists()
            )
            if not is_admin:
                try:
                    profile = request.user.profile
                except UserProfile.DoesNotExist:
                    profile = None
                if not profile or not profile.warehouse_id:
                    raise serializers.ValidationError(
                        "Akun operator belum ditugaskan ke warehouse."
                    )
                submitted_warehouse = attrs.get("warehouse")
                if (
                    submitted_warehouse
                    and submitted_warehouse.pk != profile.warehouse_id
                ):
                    raise serializers.ValidationError(
                        "Operator hanya dapat menyimpan transaksi pada warehouse yang ditugaskan."
                    )
                transaction_id = attrs.get("id")
                if (
                    transaction_id
                    and WeighingTransaction.objects.filter(pk=transaction_id)
                    .exclude(warehouse_id=profile.warehouse_id)
                    .exists()
                ):
                    raise serializers.ValidationError(
                        "Operator tidak dapat mengubah transaksi milik warehouse lain."
                    )
                attrs["warehouse"] = profile.warehouse

                existing = WeighingTransaction.objects.filter(pk=transaction_id).first()
                if existing and not self._operator_may_apply(existing, attrs):
                    raise serializers.ValidationError(
                        "Transaksi ini sudah tersimpan dan tidak dapat diubah oleh operator. "
                        "Hubungi Admin."
                    )

                # Timbang 1 manual boleh diselesaikan operator lain lewat timbangan.
                reason = attrs.get("manual_reason")
                if (
                    reason
                    and reason != getattr(existing, "manual_reason", "")
                    and not has_role(request.user, ROLE_MANUAL)
                ):
                    raise serializers.ValidationError(
                        "Anda tidak punya akses timbang manual. Hubungi Admin."
                    )

                allowed = allowed_weighing_types(request.user)
                type_name = attrs.get("weighing_type") or getattr(existing, "weighing_type", "")
                if allowed is not None and type_name not in {item.name for item in allowed}:
                    raise serializers.ValidationError(
                        "Anda tidak punya akses ke jenis timbangan ini."
                    )

        if attrs.get("id") and CancelledTransaction.objects.filter(transaction_id=attrs["id"]).exists():
            raise serializers.ValidationError("Transaksi ini sudah dihapus Admin, jadi tidak disimpan.")
        if attrs.get("tare_from_master"):
            self._validate_master_tare(attrs, request)

        # Validation for IN/OUT cycle
        nomor_polisi = attrs.get("nomor_polisi")
        jenis_timbang = attrs.get("jenis_timbang")
        tx_id = attrs.get("id")
        berat_tara_kg = attrs.get("berat_tara_kg")

        # Validasi siklus ganda hanya berlaku jika ini bukan timbang ke-2 (belum ada berat_tara_kg).
        # Timbang ke-2 bertugas menyelesaikan siklus, bukan memulai timbangan masuk baru yang menggantung.
        if nomor_polisi and jenis_timbang and berat_tara_kg is None:
            unpaired_txs = WeighingTransaction.objects.filter(
                nomor_polisi=nomor_polisi,
                pasangan__isnull=True,
                berat_tara_kg__isnull=True,
                berat_bersih_kg__isnull=True,
            )
            if tx_id:
                unpaired_txs = unpaired_txs.exclude(id=tx_id)

            if unpaired_txs.exists():
                active_tx = unpaired_txs.first()
                if active_tx.jenis_timbang == jenis_timbang:
                    raise serializers.ValidationError(
                        f"Kendaraan {nomor_polisi} sudah memiliki transaksi timbangan "
                        f"{'Timbang 1' if jenis_timbang == 'gross' else 'Timbang 2'} "
                        "aktif yang belum diselesaikan (belum in/out)."
                    )

        return attrs

    @staticmethod
    def _validate_master_tare(attrs, request):
        plate = attrs.get("nomor_polisi")
        first, second = attrs.get("berat_kg"), attrs.get("berat_tara_kg")
        if second is None:
            raise serializers.ValidationError("Timbang satu kali harus punya berat kosong dan berat isi.")
        if WeighingTransaction.objects.filter(pk=attrs.get("id")).exists():
            return  # kiriman ulang; master tara boleh sudah berubah sejak itu
        if WeighingTransaction.objects.filter(
            nomor_polisi=plate, pasangan__isnull=True,
            berat_tara_kg__isnull=True, berat_bersih_kg__isnull=True,
        ).exists():
            raise serializers.ValidationError(f"Kendaraan {plate} masih menunggu timbang kedua.")
        is_admin = request and (
            request.user.is_superuser or request.user.groups.filter(name="Admin").exists()
        )
        master = TareMaster.objects.filter(nomor_polisi__iexact=plate).first()
        # Barang masuk: berat_tara_kg = tara master. Barang keluar: berat_kg = tara master.
        if not is_admin and (master is None or master.tara_kg not in (first, second)):
            raise serializers.ValidationError("Berat kosong tidak sama dengan master tara. Hubungi Admin.")

    def _tarif_for(self, data):
        moment = data.get("second_weigh_at") or data.get("created_at_local")
        # DRF mengubah zona waktu; pakai jam asli kiriman perangkat.
        raw = getattr(self, "initial_data", None)
        if isinstance(raw, dict):
            sent = parse_datetime(str(raw.get("second_weigh_at") or raw.get("created_at_local") or ""))
            moment = sent or moment
        unit = Unit.objects.filter(name__iexact=data.get("unit") or "").first()
        return unit.tarif_at(moment) if unit and moment else 0

    @staticmethod
    def _is_open(tx):
        """Masih menunggu timbang kedua."""
        return (
            tx.berat_tara_kg is None
            and tx.berat_bersih_kg is None
            and tx.pasangan_id is None
        )

    @classmethod
    def _operator_may_apply(cls, existing, attrs):
        """
        Operator hanya boleh (a) menyelesaikan timbang kedua tanpa mengubah
        nopol/berat pertama, atau (b) mengirim ulang data yang sama (retry sync).
        """
        if (
            attrs.get("nomor_polisi") != existing.nomor_polisi
            or attrs.get("berat_kg") != existing.berat_kg
        ):
            return False
        if cls._is_open(existing):
            return True
        if attrs.get("berat_tara_kg") != existing.berat_tara_kg:
            return False
        # Harga hasil pemasangan otomatis diisi server, jadi hanya dibandingkan
        # untuk transaksi dua kali timbang yang harganya dikirim oleh client.
        return existing.berat_tara_kg is None or (
            (attrs.get("harga_per_kg") or 0) == (existing.harga_per_kg or 0)
        )

    @transaction.atomic
    def create(self, validated_data):
        request = self.context.get("request")
        if request and not (
            request.user.is_superuser
            or request.user.groups.filter(name="Admin").exists()
        ):
            existing = (
                WeighingTransaction.objects.select_for_update()
                .filter(pk=validated_data["id"])
                .first()
            )
            if existing:
                # Retry sync: jangan sentuh data yang sudah ada.
                if not self._is_open(existing):
                    return existing
                if validated_data.get("berat_tara_kg") is None:
                    return existing
                validated_data["created_at_local"] = existing.created_at_local
                # Tanda manual dari Timbang 1 tidak boleh hilang.
                if not validated_data.get("manual_reason"):
                    validated_data["manual_reason"] = existing.manual_reason

        berat_tara = validated_data.get("berat_tara_kg")
        if berat_tara is not None:
            from decimal import Decimal

            bruto = validated_data["berat_kg"]
            selisih = abs(bruto - berat_tara)
            potongan_persen = validated_data.get("deduction_percent") or Decimal("0")
            potongan = selisih * potongan_persen / Decimal("100")
            netto = selisih - potongan
            harga = validated_data.get("harga_per_kg") or Decimal("0")
            validated_data["berat_bersih_kg"] = netto
            validated_data["berat_potongan_kg"] = potongan
            validated_data["total_harga"] = netto * harga
            validated_data["tarif"] = self._tarif_for(validated_data)

        obj, _created = WeighingTransaction.objects.update_or_create(
            id=validated_data["id"],
            defaults={**validated_data, "sync_status": "synced"},
        )
        if obj.berat_tara_kg is None:
            obj.try_pair()
        obj.refresh_from_db()
        return obj


class UserProfileSerializer(serializers.ModelSerializer):
    weighing_types = serializers.PrimaryKeyRelatedField(
        queryset=WeighingType.objects.all(), many=True, required=False
    )
    warehouse_name = serializers.ReadOnlyField(source="warehouse.name", default=None)
    weighing_scale_name = serializers.ReadOnlyField(
        source="weighing_scale.name", default=None
    )
    weighing_scale = serializers.PrimaryKeyRelatedField(
        queryset=WeighingScale.objects.all(), required=False, allow_null=True
    )

    class Meta:
        model = UserProfile
        fields = [
            "warehouse",
            "warehouse_name",
            "weighing_scale",
            "weighing_scale_name",
            "weighing_types",
        ]


class UserSerializer(serializers.ModelSerializer):
    roles = serializers.SerializerMethodField()
    roles_write = serializers.ListField(
        child=serializers.CharField(), write_only=True, required=False
    )
    profile = UserProfileSerializer(required=False)

    class Meta:
        model = User
        fields = [
            "id",
            "username",
            "password",
            "email",
            "first_name",
            "last_name",
            "roles",
            "roles_write",
            "profile",
        ]
        extra_kwargs = {"password": {"write_only": True, "required": False}}

    def validate_roles_write(self, value):
        unknown = set(value) - set(ROLES)
        if unknown:
            raise serializers.ValidationError(f"Role tidak dikenal: {', '.join(sorted(unknown))}.")
        return value

    def validate(self, attrs):
        roles = attrs.get("roles_write")
        is_operator = roles is not None and "Operator" in roles and "Admin" not in roles
        if not is_operator:
            return attrs

        profile_data = attrs.get("profile") or {}
        existing_profile = (
            getattr(self.instance, "profile", None) if self.instance else None
        )
        warehouse = profile_data.get(
            "warehouse", getattr(existing_profile, "warehouse", None)
        )
        scale = profile_data.get(
            "weighing_scale", getattr(existing_profile, "weighing_scale", None)
        )
        if not warehouse or not scale:
            raise serializers.ValidationError(
                {
                    "profile": "Operator wajib ditugaskan ke satu warehouse dan satu alat timbang."
                }
            )
        if not scale.is_active:
            raise serializers.ValidationError(
                {"profile": "Alat timbang untuk operator harus aktif."}
            )
        return attrs

    def get_roles(self, obj):
        roles = list(obj.groups.values_list("name", flat=True))
        if obj.is_superuser and "Admin" not in roles:
            roles.append("Admin")
        return roles

    def create(self, validated_data):
        profile_data = validated_data.pop("profile", None)
        roles_data = validated_data.pop("roles_write", None)
        password = validated_data.pop("password", None)

        user = User.objects.create(**validated_data)
        if password:
            user.set_password(password)
            user.save()

        if roles_data is not None:
            user.groups.clear()
            for role_name in roles_data:
                group, _ = Group.objects.get_or_create(name=role_name)
                user.groups.add(group)

        profile_data = dict(profile_data or {})
        weighing_types = profile_data.pop("weighing_types", None)
        profile = UserProfile.objects.create(user=user, **profile_data)
        if weighing_types is not None:
            profile.weighing_types.set(weighing_types)
        return user

    def update(self, instance, validated_data):
        profile_data = validated_data.pop("profile", None)
        roles_data = validated_data.pop("roles_write", None)
        password = validated_data.pop("password", None)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)

        if password:
            instance.set_password(password)
        instance.save()

        if roles_data is not None:
            instance.groups.clear()
            for role_name in roles_data:
                group, _ = Group.objects.get_or_create(name=role_name)
                instance.groups.add(group)

        if profile_data is not None:
            profile = getattr(instance, "profile", None)
            if not profile:
                profile = UserProfile.objects.create(user=instance)
            profile.warehouse = profile_data.get("warehouse", profile.warehouse)
            profile.weighing_scale = profile_data.get(
                "weighing_scale", profile.weighing_scale
            )
            profile.save()
            if "weighing_types" in profile_data:
                profile.weighing_types.set(profile_data["weighing_types"])

        return instance


class SiteProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = SiteProfile
        fields = [
            "id",
            "company_name",
            "address",
            "phone",
            "email",
            "website",
            "npwp",
        ]


class PriceListSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.ReadOnlyField(source="warehouse.name", default=None)

    class Meta:
        model = PriceList
        fields = [
            "id",
            "warehouse",
            "warehouse_name",
            "cargo_name",
            "price_per_kg",
            "effective_date",
            "note",
            "created_at",
        ]
        read_only_fields = ["id", "created_at"]


class CashEntrySerializer(serializers.ModelSerializer):
    warehouse_name = serializers.ReadOnlyField(source="warehouse.name", default=None)

    to_warehouse_name = serializers.ReadOnlyField(source="to_warehouse.name", default=None)

    class Meta:
        model = CashEntry
        fields = [
            "id",
            "date",
            "entry_type",
            "category",
            "description",
            "amount",
            "warehouse",
            "warehouse_name",
            "to_warehouse",
            "to_warehouse_name",
            "created_by",
        ]
        read_only_fields = ["id", "created_by"]

    def validate(self, attrs):
        def value(field):
            return attrs.get(field, getattr(self.instance, field, None))

        warehouse = value("warehouse")
        if not warehouse:
            raise serializers.ValidationError({"warehouse": "Gudang wajib dipilih."})
        request = self.context.get("request")
        scope = warehouse_scope(request.user) if request else None
        if scope is not None and warehouse.pk not in scope:
            raise serializers.ValidationError(
                {"warehouse": "Anda hanya dapat mencatat kas gudang Anda sendiri."}
            )
        if value("entry_type") != "transfer":
            attrs["to_warehouse"] = None
        elif not value("to_warehouse"):
            raise serializers.ValidationError({"to_warehouse": "Gudang tujuan wajib dipilih."})
        elif value("to_warehouse") == warehouse:
            raise serializers.ValidationError(
                {"to_warehouse": "Gudang tujuan harus berbeda dari gudang asal."}
            )
        return attrs

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("Jumlah harus lebih dari 0.")
        return value

    def validate_category(self, value):
        return strip_tags(value).strip()

    def validate_description(self, value):
        return strip_tags(value).strip()


class TareMasterSerializer(serializers.ModelSerializer):
    class Meta:
        model = TareMaster
        fields = ["id", "nomor_polisi", "tara_kg", "unit", "updated_by", "updated_at"]
        read_only_fields = ["id", "updated_by", "updated_at"]

    def to_internal_value(self, data):
        data = data.copy()
        if data.get("nomor_polisi"):
            data["nomor_polisi"] = strip_tags(str(data["nomor_polisi"])).strip().upper()
        return super().to_internal_value(data)

    def validate_tara_kg(self, value):
        if value <= 0:
            raise serializers.ValidationError("Tara harus lebih dari 0.")
        return value


class CancelledTransactionSerializer(serializers.ModelSerializer):
    warehouse_name = serializers.ReadOnlyField(source="warehouse.name", default=None)

    class Meta:
        model = CancelledTransaction
        fields = [
            "id", "transaction_id", "nomor_polisi", "berat_kg", "jenis_muatan",
            "customer_supplier", "operator", "warehouse_name", "weighed_at",
            "reason", "cancelled_by", "cancelled_at",
        ]
