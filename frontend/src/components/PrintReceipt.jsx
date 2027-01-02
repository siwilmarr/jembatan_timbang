"use client";
import { formatKg } from "../utils/format";
import { signerFor } from "../utils/signers";
import { letterhead } from "../utils/letterhead";
import { loadPrintPrefs } from "../utils/printPrefs";
import { stockDirection } from "../utils/stock";

// frontend/src/components/PrintReceipt.jsx
// Bukti timbang setengah halaman, susunannya mengikuti cetakan program lama (TRUK12xP).

// dd-mm-yyyy hh:mm:ss
function waktu(value) {
  if (!value) return "-";
  const d = new Date(value);
  const dua = (n) => String(n).padStart(2, "0");
  return `${dua(d.getDate())}-${dua(d.getMonth() + 1)}-${d.getFullYear()} ${dua(d.getHours())}:${dua(d.getMinutes())}:${dua(d.getSeconds())}`;
}

export default function PrintReceipt({ transaction, siteProfile }) {
  if (!transaction) return null;
  const print = loadPrintPrefs();
  const signer = signerFor(transaction, print);

  const {
    id,
    nomor_polisi,
    nama_driver,
    jenis_muatan,
    tujuan,
    unit,
    jenis_timbang,
    berat_kg,
    berat_tara_kg,
    berat_bersih_kg,
    gross_berat_kg,
    deduction_percent,
    created_at_local,
    tara_created_at_local,
    operator,
    customer_supplier,
    second_weigh_at,
    tare_from_master,
    tarif,
  } = transaction;

  const kop = letterhead(transaction, siteProfile);

  let numGross, numTare;
  if (jenis_timbang === "gross") {
    numGross = Number(berat_kg || 0);
    numTare = berat_tara_kg == null ? null : Number(berat_tara_kg);
  } else {
    numTare = Number(berat_kg || 0);
    if (gross_berat_kg != null) {
      numGross = Number(gross_berat_kg);
    } else if (berat_bersih_kg != null) {
      numGross = numTare + Number(berat_bersih_kg);
    } else {
      numGross = numTare;
    }
  }
  const firstKg = jenis_timbang === "gross" ? numGross : numTare;
  const secondKg = jenis_timbang === "gross" ? numTare : numGross;
  const numNetto = berat_bersih_kg != null ? Number(berat_bersih_kg) : null;
  const potongan = Number(deduction_percent) || 0;

  // Waktu kedua hanya ada kalau timbang kedua sudah dilakukan.
  const keluarAt = tara_created_at_local || second_weigh_at || null;
  const selesai = secondKg != null && numNetto != null;
  const direction = selesai ? stockDirection({ arah: transaction.arah, berat_kg: firstKg, berat_tara_kg: secondKg }) : null;
  const [sectionTitle, partyLabel] =
    direction === "in" ? ["PENERIMAAN DARI", "SUPPLIER"]
      : direction === "out" ? ["PENGIRIMAN KE", "CUSTOMER"]
        : ["TIMBANG PERTAMA", "RELASI"];
  const nomor = id ? String(id).slice(-4).padStart(4, "0") : "-";

  // Selesai: yang berat BRUTO, yang ringan TARA, apa pun urutan timbangnya.
  const berat = selesai
    ? [["BRUTO", Math.max(firstKg, secondKg)], ["TARA", Math.min(firstKg, secondKg)]]
    : [["BERAT", firstKg]];
  if (selesai && potongan > 0) berat.push(["POTONGAN", Math.abs(firstKg - secondKg) - numNetto]);
  if (selesai) berat.push(["NETTO", numNetto]);

  const keterangan = [
    tujuan,
    transaction.manual_reason ? `Timbang manual (${transaction.manual_reason})` : "",
    tare_from_master ? "Timbang 1 kali, tara dari data master" : "",
    print.showTarif && Number(tarif) > 0 ? `Tarif timbang Rp ${Number(tarif).toLocaleString("id-ID")}` : "",
  ].filter(Boolean).join(". ");

  const tandaTangan = [
    ["Petugas Timbang", operator],
    ["Sopir", nama_driver],
    [signer.title, signer.name],
  ];

  return (
    <div className="receipt-print receipt-ticket-half-a4">
      <div className="ticket-border-box tiket">
        <div className="tiket__kop">
          <div className="tiket__perusahaan">{kop.name}</div>
          {kop.address && <div className="tiket__alamat">{kop.address}</div>}
          {kop.contact && <div>{kop.contact}</div>}
        </div>
        <div className="tiket__judul">{print.title}</div>

        <div>{sectionTitle}:</div>
        <div className="tiket__data">
          <span>{partyLabel}: {customer_supplier || "UMUM"}</span>
          <span>No.Rec. : {nomor}</span>
          <span>MATERIAL: {jenis_muatan || "-"}{unit ? `  (${unit})` : ""}</span>
          <span>No.Pol. : {nomor_polisi || "-"}</span>
        </div>

        <div className="tiket__timbang">
          <div className="tiket__waktu">
            <span>Masuk</span>
            <span>: {waktu(created_at_local || new Date().toISOString())}</span>
            <span>Keluar</span>
            <span>: {selesai ? waktu(keluarAt) : "-"}</span>
          </div>
          <div className="tiket__berat">
            {berat.map(([label, kg]) => (
              <div key={label} className="tiket__berat-baris">
                <span>{label}</span>
                <span>:</span>
                <span>{formatKg(kg)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="tiket__ket">{keterangan && `Ket.: ${keterangan}`}</div>

        <div className="tiket__ttd">
          {tandaTangan.map(([label, name], index) => (
            <div key={index}>
              <div>{label}</div>
              <div className="tiket__ttd-nama">({name || "            "})</div>
            </div>
          ))}
        </div>
        {print.footerNote && <div className="tiket__catatan">{print.footerNote}</div>}
      </div>
    </div>
  );
}
