"use client";

/** Waktu perangkat untuk input datetime-local, yyyy-mm-ddThh:mm. */
export function localMinute(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export const emptyManual = () => ({ reason: "", first: "", firstAt: localMinute(), second: "", secondAt: localMinute() });

/**
 * Berat diketik dari catatan kertas saat timbangan atau listrik mati.
 * hasFirst: Timbang 1 sudah tersimpan; oneWeight: tara dari master, cukup satu berat.
 */
export default function ManualWeighPanel({ value, onChange, formatWeight, hasFirst, oneWeight }) {
  const set = (key) => (e) => onChange({ ...value, [key]: e.target.value });
  const setWeight = (key) => (e) => onChange({ ...value, [key]: formatWeight(e.target.value) });
  const rows = [
    !hasFirst && ["first", oneWeight ? "Berat isi" : "Timbang 1", true],
    !oneWeight && ["second", "Timbang 2", hasFirst],
  ].filter(Boolean);

  return (
    <section className="dashboard__scale-panel manual-weigh">
      <strong>Timbang Manual</strong>
      <p>Ketik berat dan jam sesuai catatan kertas. Transaksi ini ditandai manual di riwayat dan tiket.</p>
      <div className="manual-weigh__fields">
        {rows.map(([key, label, required]) => (
          <div key={key} className="manual-weigh__row">
            <label>
              {label} (kg){required ? "" : ", opsional"}
              <input type="text" inputMode="decimal" name={`manual_${key}`} value={value[key]} onChange={setWeight(key)} placeholder="misal: 2.560" />
            </label>
            <label>
              Jam {label}
              <input type="datetime-local" name={`manual_${key}_at`} max={localMinute()} value={value[`${key}At`]} onChange={set(`${key}At`)} />
            </label>
          </div>
        ))}
        <label>
          Alasan
          <input type="text" name="manual_reason" maxLength={200} list="manual-reasons" value={value.reason} onChange={set("reason")} placeholder="misal: Listrik mati" />
          <datalist id="manual-reasons">
            <option value="Listrik mati" />
            <option value="Sistem tidak bisa diakses" />
            <option value="Timbangan tidak terhubung" />
          </datalist>
        </label>
      </div>
    </section>
  );
}
