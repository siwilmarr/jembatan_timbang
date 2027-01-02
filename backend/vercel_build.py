"""Langkah build Vercel (lihat buildCommand di vercel.json): migrasi database produksi.

Kalau migrasi gagal, build ikut gagal dan versi lama tetap melayani.
"""

import os
import subprocess
import sys


def main():
    # Deploy preview bisa memakai database yang sama, jadi jangan mengubahnya.
    if os.environ.get("VERCEL_ENV") != "production":
        print("Bukan deploy produksi: migrasi dilewati.")
        return 0
    if not os.environ.get("DATABASE_URL"):
        print("DATABASE_URL tidak tersedia saat build. Aktifkan untuk Production di Vercel.")
        return 1
    return subprocess.call([sys.executable, "manage.py", "migrate", "--noinput"])


if __name__ == "__main__":
    sys.exit(main())
