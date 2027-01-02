import uuid
from unittest import mock

from django.conf import settings
from django.contrib.auth.models import Group, User
from rest_framework.authtoken.models import Token
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Cargo, PriceList, CancelledTransaction, TareMaster, Unit, CashEntry, UserProfile, Warehouse, WeighingTransaction, WeighingType


@override_settings(SECURE_SSL_REDIRECT=False)
class OperatorOverwriteTests(APITestCase):
    def setUp(self):
        warehouse = Warehouse.objects.create(name="Utara", code="U")
        self.operator = User.objects.create_user("op", password="x")
        self.operator.groups.add(Group.objects.get(name="Operator"))
        UserProfile.objects.create(user=self.operator, warehouse=warehouse)
        self.admin = User.objects.create_user("adm", password="x")
        self.admin.groups.add(Group.objects.get(name="Admin"))
        self.client.force_authenticate(self.operator)
        self.first = {
            "id": str(uuid.uuid4()),
            "nomor_polisi": "B 1234 CD",
            "nama_driver": "Budi",
            "jenis_timbang": "gross",
            "berat_kg": "20000.00",
            "harga_per_kg": "1000.00",
            "created_at_local": "2026-01-01T08:00:00+07:00",
        }
        self.second = {**self.first, "berat_tara_kg": "8000.00"}

    def sync(self, payload):
        return self.client.post("/api/weighing/sync/", [payload], format="json").data

    def row(self):
        return WeighingTransaction.objects.get(pk=self.first["id"])

    def test_second_weigh_and_retries(self):
        self.assertEqual(self.sync(self.first)["synced_count"], 1)
        self.assertEqual(self.sync(self.first)["synced_count"], 1)
        self.assertEqual(self.sync(self.second)["synced_count"], 1)
        self.assertEqual(self.sync(self.second)["synced_count"], 1)
        self.assertEqual(self.row().berat_bersih_kg, 12000)

    def test_manual_weigh_needs_access_and_keeps_its_mark(self):
        manual = {**self.first, "manual_reason": "Listrik mati"}
        self.assertEqual(self.sync(manual)["failed_count"], 1)
        group = Group.objects.get_or_create(name="Timbang Manual")[0]
        self.operator.groups.add(group)
        self.assertEqual(self.sync(manual)["synced_count"], 1)
        self.operator.groups.remove(group)
        self.assertEqual(self.sync({**self.second, "manual_reason": "Lain"})["failed_count"], 1)
        self.assertEqual(self.sync(self.second)["synced_count"], 1)
        self.assertEqual(self.row().manual_reason, "Listrik mati")
        self.assertEqual(self.row().berat_bersih_kg, 12000)

    def test_operator_cannot_change_first_weight(self):
        self.sync(self.first)
        self.assertEqual(self.sync({**self.first, "berat_kg": "1.00"})["failed_count"], 1)
        self.assertEqual(self.row().berat_kg, 20000)

    def test_operator_cannot_change_finished_transaction(self):
        self.sync(self.second)
        for change in (
            {"berat_tara_kg": "9000.00"},
            {"harga_per_kg": "1.00"},
            {"berat_tara_kg": None},
        ):
            with self.subTest(change):
                self.assertEqual(self.sync({**self.second, **change})["failed_count"], 1)
        response = self.client.post(
            "/api/weighing/", {**self.second, "berat_kg": "1.00"}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.row().total_harga, 12_000_000)

    def test_admin_can_still_correct(self):
        self.sync(self.second)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.sync({**self.second, "berat_tara_kg": "9000.00"})["synced_count"], 1)
        self.assertEqual(self.row().berat_bersih_kg, 11000)

    def test_db_config_superuser_only(self):
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.get("/api/db-config/").status_code, 403)
        self.assertEqual(self.client.post("/api/db-config/", {}).status_code, 403)

    def test_db_config_does_not_send_old_password_to_new_host(self):
        self.client.force_authenticate(User.objects.create_superuser("root", password="x"))
        current = {"ENGINE": "django.db.backends.postgresql", "HOST": "db", "PORT": "5432",
                   "USER": "u", "PASSWORD": "rahasia", "NAME": "n"}
        with mock.patch("weighing.views.os.path.exists", return_value=False), mock.patch.dict(
            "django.conf.settings.DATABASES",
            {"default": {**settings.DATABASES["default"], **current}},
        ):
            response = self.client.post(
                "/api/db-config/", {**current, "HOST": "lain", "PASSWORD": "********"}, format="json"
            )
        self.assertEqual(response.status_code, 400)
        self.assertIn("password wajib diisi ulang", response.data["detail"])

    def test_pairing_without_price_does_not_crash(self):
        first = {**self.first, "harga_per_kg": "0", "jenis_muatan": "Pasir"}
        self.sync(first)
        tare = {**first, "id": str(uuid.uuid4()), "jenis_timbang": "tare", "berat_kg": "8000.00"}
        result = self.sync(tare)
        self.assertEqual(result["synced_count"], 1, result["failed"])
        self.assertEqual(self.row().berat_bersih_kg, 12000)

    def test_price_per_warehouse_wins_over_general_price(self):
        own = self.operator.profile.warehouse
        other = Warehouse.objects.create(name="Selatan", code="S")
        cargo = Cargo.objects.create(name="Pasir")
        for warehouse, price, date in (
            (None, 500, "2025-12-31"), (own, 700, "2025-01-01"), (own, 999, "2026-06-01"), (other, 900, "2025-12-31")
        ):
            PriceList.objects.create(warehouse=warehouse, cargo_name="PASIR", price_per_kg=price, effective_date=date)
        prices = {row["price_per_kg"] for row in self.client.get("/api/price-lists/").json()}
        self.assertEqual(prices, {"500.00", "700.00", "999.00"})
        third = Warehouse.objects.create(name="Timur", code="T")
        for warehouse, price in ((own, 700), (other, 900), (third, 500), (None, 500)):
            pk = warehouse and warehouse.pk
            self.assertEqual(PriceList.get_price_for("Pasir", "2026-01-01", pk).price_per_kg, price)

        first = {**self.first, "harga_per_kg": "0", "jenis_muatan": "Pasir"}
        self.sync(first)
        self.sync({**first, "id": str(uuid.uuid4()), "jenis_timbang": "tare", "berat_kg": "8000.00"})
        self.assertEqual(self.row().harga_per_kg, 700)

        self.client.force_authenticate(self.admin)
        self.assertEqual(len(self.client.get("/api/price-lists/").json()), 4)
        self.client.patch(f"/api/cargos/{cargo.pk}/", {"name": "Pasir Halus"})
        self.assertEqual(PriceList.objects.filter(cargo_name="Pasir Halus").count(), 4)

    def test_one_broken_item_does_not_block_the_batch(self):
        other = {**self.first, "id": str(uuid.uuid4()), "nomor_polisi": "B 9 ZZ"}
        original = WeighingTransaction.try_pair

        def boom(tx):
            if tx.nomor_polisi == "B 9 ZZ":
                raise RuntimeError("rusak")
            return original(tx)

        with mock.patch.object(WeighingTransaction, "try_pair", boom), self.assertLogs("weighing.views"):
            result = self.client.post("/api/weighing/sync/", [other, self.first], format="json").data
        self.assertEqual((result["synced_count"], result["failed_count"]), (1, 1))
        self.assertFalse(WeighingTransaction.objects.filter(pk=other["id"]).exists())

    def test_transfer_between_warehouses(self):
        source = Warehouse.objects.get(code="U")
        target = Warehouse.objects.create(name="Selatan", code="S")
        other = Warehouse.objects.create(name="Barat", code="B")
        self.client.force_authenticate(self.admin)
        url = "/api/cash-entries/"
        data = {"date": "2026-01-05", "entry_type": "transfer", "category": "Transfer",
                "amount": "1000", "warehouse": source.pk}
        self.assertEqual(self.client.post(url, data).status_code, 400)
        self.assertEqual(self.client.post(url, {**data, "to_warehouse": source.pk}).status_code, 400)
        created = self.client.post(url, {**data, "to_warehouse": target.pk})
        self.assertEqual(created.status_code, 201)
        for warehouse, count in ((source, 1), (target, 1), (other, 0)):
            self.assertEqual(len(self.client.get(url, {"warehouse_id": warehouse.pk}).data), count)
        self.assertEqual(self.client.delete(f"/api/warehouses/{target.pk}/").status_code, 400)
        changed = self.client.patch(f"{url}{created.data['id']}/", {"entry_type": "out"})
        self.assertIsNone(changed.data["to_warehouse"])

    def test_cash_entry_crud_is_admin_only(self):
        url = "/api/cash-entries/"
        data = {"warehouse": Warehouse.objects.get(code="U").pk,"date": "2026-01-05", "entry_type": "out", "category": "Solar", "amount": "50000"}
        self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.post(url, data).status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post(url, {**data, "amount": "0"}).status_code, 400)
        created = self.client.post(url, data)
        self.assertEqual((created.status_code, created.data["created_by"]), (201, "adm"))
        detail = f"{url}{created.data['id']}/"
        self.assertEqual(self.client.patch(detail, {"amount": "75000"}).data["amount"], "75000.00")
        self.assertEqual(len(self.client.get(url, {"date_gte": "2026-01-06"}).data), 0)
        self.assertEqual(len(self.client.get(url, {"date_lte": "2026-01-05"}).data), 1)
        self.assertEqual(self.client.delete(detail).status_code, 204)
        self.assertEqual(CashEntry.objects.count(), 0)

    def test_driver_is_optional(self):
        self.assertEqual(self.sync({**self.first, "nama_driver": ""})["synced_count"], 1)

    def test_stock_in_and_out_with_opening_balance(self):
        def weigh(day, first, second, **extra):
            data = {**self.first, **extra, "id": str(uuid.uuid4()), "jenis_muatan": "Sawit",
                    "created_at_local": f"2026-01-{day}T08:00:00+07:00",
                    "berat_kg": first, "berat_tara_kg": second}
            self.assertEqual(self.sync(data)["synced_count"], 1)

        weigh("01", "20000", "8000")   # masuk 12000 sebelum periode
        weigh("10", "15000", "8000")   # masuk 7000
        weigh("11", "8000", "13000")   # keluar 5000
        weigh("12", "920", "1000", arah="in")    # penerimaan, truk kosong ditimbang dulu
        weigh("13", "500", "400", arah="out")
        url = "/api/weighing/stock/"
        self.assertEqual(self.client.get(url).status_code, 400)
        [row] = self.client.get(url, {"date_gte": "2026-01-05", "date_lte": "2026-01-31"}).data
        self.assertEqual(
            (row["stok_awal"], row["masuk"], row["keluar"], row["stok_akhir"], row["transaksi"]),
            (12000, 7080, 5100, 13980, 4),
        )


class WeighingTypeAccessTests(APITestCase):
    def setUp(self):
        warehouse = Warehouse.objects.create(name="G")
        self.sawit = WeighingType.objects.create(name="Sawit")
        WeighingType.objects.create(name="Pupuk")
        self.operator = User.objects.create_user("op_akses", password="x")
        self.operator.groups.add(Group.objects.get_or_create(name="Operator")[0])
        self.profile = UserProfile.objects.create(user=self.operator, warehouse=warehouse)
        self.client.force_authenticate(self.operator)

    def _names(self):
        return sorted(item["name"] for item in self.client.get("/api/weighing-types/").data)

    def _sync(self, type_name):
        return self.client.post("/api/weighing/sync/", [{
            "id": str(uuid.uuid4()), "nomor_polisi": "B 1 " + type_name, "jenis_timbang": "gross",
            "berat_kg": "1000.00", "weighing_type": type_name,
            "created_at_local": "2026-01-01T08:00:00Z",
        }], format="json").data

    def test_without_restriction_all_types_are_usable(self):
        self.assertEqual(self._names(), ["Pupuk", "Sawit"])
        self.assertEqual(self._sync("Pupuk")["synced_count"], 1)

    def test_operator_is_limited_to_granted_types(self):
        self.profile.weighing_types.set([self.sawit])
        self.assertEqual(self._names(), ["Sawit"])
        self.assertEqual(self._sync("Pupuk")["failed_count"], 1)
        self.assertEqual(self._sync("Sawit")["synced_count"], 1)


@override_settings(SECURE_SSL_REDIRECT=False)
class MasterTareAndCancelTests(APITestCase):
    def setUp(self):
        warehouse = Warehouse.objects.create(name="Selatan", code="S")
        self.operator = User.objects.create_user("op2", password="x")
        self.operator.groups.add(Group.objects.get(name="Operator"))
        UserProfile.objects.create(user=self.operator, warehouse=warehouse)
        self.admin = User.objects.create_user("adm2", password="x")
        self.admin.groups.add(Group.objects.get(name="Admin"))
        TareMaster.objects.create(nomor_polisi="DA 1 AA", tara_kg=4000)
        Unit.objects.create(name="Engkel", tarif_siang=100, tarif_malam=200, tarif_minggu=300)
        self.client.force_authenticate(self.operator)

    def payload(self, **extra):
        return {
            "id": str(uuid.uuid4()), "nomor_polisi": "DA 1 AA", "jenis_timbang": "gross",
            "berat_kg": "10000.00", "berat_tara_kg": "4000.00", "tare_from_master": True,
            "unit": "Engkel", "created_at_local": "2026-01-05T08:00:00+08:00",
            "second_weigh_at": "2026-01-05T08:00:00+08:00", **extra,
        }

    def sync(self, data):
        return self.client.post("/api/weighing/sync/", [data], format="json").data

    def test_single_weigh_both_directions(self):
        incoming = self.payload()
        outgoing = self.payload(berat_kg="4000.00", berat_tara_kg="10000.00")
        for data in (incoming, outgoing, incoming):
            self.assertEqual(self.sync(data)["synced_count"], 1)
            self.assertEqual(WeighingTransaction.objects.get(pk=data["id"]).berat_bersih_kg, 6000)

    def test_operator_cannot_invent_tare(self):
        self.assertEqual(self.sync(self.payload(berat_tara_kg="100.00"))["failed_count"], 1)
        self.assertEqual(self.sync(self.payload(nomor_polisi="XX"))["failed_count"], 1)

    def test_tarif_follows_device_clock(self):
        for moment, expected in (
            ("2026-01-05T15:59:00+08:00", 100),
            ("2026-01-05T16:00:00+08:00", 200),
            ("2026-01-05T05:59:00+08:00", 200),
            ("2026-01-04T10:00:00+08:00", 300),
        ):
            data = self.payload(second_weigh_at=moment)
            self.sync(data)
            self.assertEqual(WeighingTransaction.objects.get(pk=data["id"]).tarif, expected, moment)

    def test_cancel_logs_reason_and_blocks_resend(self):
        first = self.payload(berat_tara_kg=None, tare_from_master=False)
        self.sync(first)
        url = f"/api/weighing/{first['id']}/cancel/"
        self.assertEqual(self.client.post(url, {"reason": "salah"}).status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.post(url, {"reason": " "}).status_code, 400)
        self.assertEqual(self.client.post(url, {"reason": "salah nopol"}).status_code, 204)
        self.assertEqual(CancelledTransaction.objects.get().reason, "salah nopol")
        self.assertEqual(self.sync(first)["failed_count"], 1)
        self.assertFalse(WeighingTransaction.objects.exists())

    def test_only_admin_sets_warehouse_signer(self):
        warehouse = Warehouse.objects.create(name="Gudang TTD", code="TTD")
        url = f"/api/warehouses/{warehouse.pk}/"
        data = {"checker_name": "<b>Budi</b>", "checker_title": "Mandor"}
        self.assertEqual(self.client.patch(url, data).status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(url, data).status_code, 200)
        warehouse.refresh_from_db()
        self.assertEqual((warehouse.checker_name, warehouse.checker_title), ("Budi", "Mandor"))

    def test_warehouse_address_is_saved(self):
        warehouse = Warehouse.objects.create(name="Gudang Alamat", code="ALM")
        url = f"/api/warehouses/{warehouse.pk}/"
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(url, {"address": "<b>Jl. Raya 1</b>"}).status_code, 200)
        self.client.force_authenticate(self.operator)
        self.assertEqual(self.client.get(url).json()["address"], "Jl. Raya 1")

    def cash(self, warehouse, **extra):
        return CashEntry.objects.create(
            date="2026-12-01", entry_type="out", category="Solar", amount=1000, warehouse=warehouse, **extra
        )

    def test_cash_roles_are_limited_to_own_warehouse(self):
        own = Warehouse.objects.create(name="Kas Sendiri", code="KS")
        other = Warehouse.objects.create(name="Kas Lain", code="KL")
        mine, theirs = self.cash(own), self.cash(other)
        incoming = CashEntry.objects.create(
            date="2026-12-01", entry_type="transfer", category="T", amount=5, warehouse=other, to_warehouse=own
        )
        user = User.objects.create_user("kasir", password="x")
        UserProfile.objects.create(user=user, warehouse=own)
        self.client.force_authenticate(user)
        new = {"date": "2026-12-02", "entry_type": "in", "category": "A", "amount": 10, "warehouse": own.pk}
        url = "/api/cash-entries/"
        self.assertEqual(self.client.get(url).status_code, 403)

        user.groups.add(Group.objects.get_or_create(name="Lihat Cashflow")[0])
        self.assertEqual({row["id"] for row in self.client.get(url).json()}, {mine.pk, incoming.pk})
        self.assertEqual(self.client.post(url, new).status_code, 403)
        self.assertEqual(self.client.delete(f"{url}{mine.pk}/").status_code, 403)

        user.groups.set([Group.objects.get_or_create(name="Kelola Cashflow")[0]])
        self.assertEqual(self.client.post(url, new).status_code, 201)
        self.assertEqual(self.client.post(url, {**new, "warehouse": other.pk}).status_code, 400)
        self.assertEqual(self.client.patch(f"{url}{mine.pk}/", {"warehouse": other.pk}).status_code, 400)
        self.assertEqual(self.client.delete(f"{url}{incoming.pk}/").status_code, 403)
        self.assertEqual(self.client.delete(f"{url}{theirs.pk}/").status_code, 404)
        self.assertEqual(self.client.delete(f"{url}{mine.pk}/").status_code, 204)

    def test_viewer_reads_all_warehouses_but_cannot_weigh(self):
        first = self.payload(berat_tara_kg=None, tare_from_master=False, second_weigh_at=None)
        self.sync(first)
        viewer = User.objects.create_user("pantau", password="x")
        viewer.groups.add(Group.objects.get_or_create(name="Pemantau")[0])
        self.client.force_authenticate(viewer)
        self.assertEqual(self.client.get("/api/weighing/").json()["count"], 1)
        self.assertEqual(self.client.post("/api/weighing/sync/", [first], format="json").status_code, 403)
        self.assertEqual(self.client.post("/api/cargos/", {"name": "X"}).status_code, 403)
        UserProfile.objects.create(user=viewer, warehouse=Warehouse.objects.create(name="Lain", code="LN"))
        viewer = User.objects.get(pk=viewer.pk)
        self.client.force_authenticate(viewer)
        self.assertEqual(self.client.get("/api/weighing/").json()["count"], 0)

    def test_cash_manager_manages_all_warehouses_but_cannot_weigh(self):
        entry = self.cash(Warehouse.objects.create(name="Kas A", code="KA"))
        manager = User.objects.create_user("pengelola", password="x")
        for name in ("Pemantau", "Kelola Cashflow"):
            manager.groups.add(Group.objects.get_or_create(name=name)[0])
        self.client.force_authenticate(manager)
        url = f"/api/cash-entries/{entry.pk}/"
        self.assertEqual(self.client.patch(url, {"amount": 7}).status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.post("/api/weighing/sync/", [self.payload()], format="json").status_code, 403)

    def test_pending_list_marks_types_outside_operator_access(self):
        self.sync(self.payload(
            berat_tara_kg=None, tare_from_master=False, second_weigh_at=None, weighing_type="Umum"
        ))
        url = "/api/weighing/pending-second-weigh/"
        self.assertTrue(self.client.get(url).json()[0]["can_process"])
        allowed = WeighingType.objects.create(name="Khusus")
        self.operator.profile.weighing_types.add(allowed)
        self.assertFalse(self.client.get(url).json()[0]["can_process"])
        self.client.force_authenticate(self.admin)
        self.assertTrue(self.client.get(url).json()[0]["can_process"])

    def test_unknown_role_is_rejected(self):
        self.client.force_authenticate(self.admin)
        data = {"username": "baru", "password": "x", "roles_write": ["Bos"]}
        self.assertEqual(self.client.post("/api/users/", data, format="json").status_code, 400)

    def test_user_changes_own_password(self):
        self.operator.set_password("lama-sekali")
        self.operator.save()
        old_token = Token.objects.create(user=self.operator).key
        url = "/api/change-password/"
        for data in (
            {"old_password": "salah", "new_password": "baru-sekali"},
            {"old_password": "lama-sekali", "new_password": "abc"},
            {"old_password": "lama-sekali", "new_password": "lama-sekali"},
        ):
            self.assertEqual(self.client.post(url, data).status_code, 400, data)
        response = self.client.post(url, {"old_password": "lama-sekali", "new_password": "baru-sekali"})
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(response.data["token"], old_token)
        self.operator.refresh_from_db()
        self.assertTrue(self.operator.check_password("baru-sekali"))
