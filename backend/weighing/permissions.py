from rest_framework import permissions

# Role disimpan sebagai Group Django. Pasangannya di layar: frontend/src/utils/access.js.
ROLE_VIEWER = "Pemantau"
ROLE_CASH_VIEW = "Lihat Cashflow"
ROLE_CASH_MANAGE = "Kelola Cashflow"
ROLE_MANUAL = "Timbang Manual"
ROLES = ("Admin", "Operator", ROLE_VIEWER, ROLE_CASH_VIEW, ROLE_CASH_MANAGE, ROLE_MANUAL)


def has_role(user, *names):
    """Superuser selalu dianggap Admin."""
    return ("Admin" in names and user.is_superuser) or user.groups.filter(name__in=names).exists()


def warehouse_scope(user):
    """Daftar id gudang yang boleh dilihat; None = semua gudang."""
    if has_role(user, "Admin"):
        return None
    warehouse_id = getattr(getattr(user, "profile", None), "warehouse_id", None)
    if warehouse_id:
        return [warehouse_id]
    # Pemantau tanpa gudang memantau semua gudang; Operator wajib punya gudang.
    return None if has_role(user, ROLE_VIEWER) and not has_role(user, "Operator") else []


class CashEntryPermission(permissions.BasePermission):
    """Lihat: Lihat/Kelola Cashflow. Ubah: Kelola Cashflow, hanya kas milik gudangnya."""

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        names = ["Admin", ROLE_CASH_MANAGE]
        if request.method in permissions.SAFE_METHODS:
            names.append(ROLE_CASH_VIEW)
        return has_role(request.user, *names)

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        scope = warehouse_scope(request.user)
        return scope is None or obj.warehouse_id in scope


class IsAdminOrReadOnly(permissions.BasePermission):
    """
    Custom permission to only allow Admins to edit or delete transactions.
    Operators can only read or create (sync).
    """

    def has_permission(self, request, view):
        # 1. Pastikan user sudah terotentikasi
        if not request.user or not request.user.is_authenticated:
            return False

        # 2. Metode aman (GET, HEAD, OPTIONS) dibolehkan untuk semua user terotentikasi
        if request.method in permissions.SAFE_METHODS:
            return True

        # 3. Metode POST (sync / input) dibolehkan kecuali untuk Pemantau
        if request.method == "POST":
            return has_role(request.user, "Admin", "Operator") or not has_role(
                request.user, ROLE_VIEWER
            )

        # 4. Metode perubahan (PUT, PATCH, DELETE) dibatasi hanya untuk Admin / Superuser
        is_admin = (
            request.user.is_superuser
            or request.user.groups.filter(name="Admin").exists()
        )
        return is_admin


class IsAdminOrReadOnlyMaster(permissions.BasePermission):
    """
    Custom permission to only allow Admins to perform write operations on master data.
    All authenticated users can perform read operations (SAFE_METHODS).
    """

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        is_admin = (
            request.user.is_superuser
            or request.user.groups.filter(name="Admin").exists()
        )
        return is_admin


class IsAdminOrOperatorMaster(permissions.BasePermission):
    """Allow operators to maintain only the basic cargo, unit and customer masters."""

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        if (
            request.user.is_superuser
            or request.user.groups.filter(name="Admin").exists()
        ):
            return True
        return request.user.groups.filter(name="Operator").exists()


class IsSuperUserOnly(permissions.BasePermission):
    """Untuk konfigurasi server (mis. database): hanya superuser Django."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_superuser)


class IsAdminUserOnly(permissions.BasePermission):
    """
    Custom permission to only allow Admins/Superusers access to user management APIs.
    """

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        is_admin = (
            request.user.is_superuser
            or request.user.groups.filter(name="Admin").exists()
        )
        return is_admin


def allowed_weighing_types(user):
    """Jenis timbangan yang boleh dipakai operator; None = tidak dibatasi."""
    from .models import WeighingType

    return list(WeighingType.objects.filter(userprofile__user=user)) or None
