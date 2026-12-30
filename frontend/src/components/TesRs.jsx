"use client";

import { useEffect, useRef, useState } from "react";
import { readSerial } from "../utils/serialRead.mjs";
import { RS_SETTINGS, asciiCodes, isReadable, scoreData, visible } from "../utils/rsTest.mjs";
import { formatNumber } from "../utils/format";

const KEEP = 1200; // karakter terakhir yang ditampilkan
const PER_SETTING_MS = 2000;
const EMPTY = { bytes: 0, frames: 0, valid: 0, weight: null };

export default function TesRs({ onClose }) {
  const [setting, setSetting] = useState(0);
  const [view, setView] = useState({ ...EMPTY, data: "", errors: 0 });
  const [showCodes, setShowCodes] = useState(false);
  const [running, setRunning] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [results, setResults] = useState([]);
  const [message, setMessage] = useState("");

  const portRef = useRef(null);
  const sessionRef = useRef(null); // { active, reader, done, data, errors }
  const scanRef = useRef(0);
  const frozenRef = useRef(false);
  const rawRef = useRef(null);

  const stop = async () => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (!session) return;
    session.active = false;
    await session.reader?.cancel().catch(() => {});
    await session.done.catch(() => {});
    await portRef.current?.close().catch(() => {});
  };

  const start = async (index) => {
    await stop();
    const port = portRef.current;
    const { label, ...options } = RS_SETTINGS[index];
    await port.open(options);
    const session = { active: true, reader: null, data: "", errors: 0 };
    sessionRef.current = session;
    session.done = readSerial(port, {
      isCurrent: () => session.active,
      onReader: (reader) => { session.reader = reader; },
      onText: (text) => { session.data = (session.data + text).slice(-KEEP); },
      onError: () => { session.errors += 1; },
    }).catch((err) => setMessage(`Port terputus: ${err.message}`));
  };

  // Layar diperbarui berkala, bukan per byte.
  useEffect(() => {
    const timer = setInterval(() => {
      const session = sessionRef.current;
      if (!session || frozenRef.current) return;
      setView({ ...scoreData(session.data), data: session.data, errors: session.errors });
    }, 300);
    return () => {
      clearInterval(timer);
      scanRef.current += 1;
      stop();
    };
  }, []);

  // Data terbaru selalu terlihat; hanya kotak ini yang digulung.
  useEffect(() => {
    const box = rawRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [view.data, showCodes]);

  const freeze = (value) => {
    frozenRef.current = value;
    setFrozen(value);
  };

  const pickPort = async (chooseNew) => {
    const granted = await navigator.serial.getPorts();
    if (!chooseNew && portRef.current) return;
    if (chooseNew) await stop();
    portRef.current = !chooseNew && granted.length === 1 ? granted[0] : await navigator.serial.requestPort();
  };

  const run = async (action) => {
    setMessage("");
    freeze(false);
    if (!("serial" in navigator)) return setMessage("Browser ini tidak mendukung port serial. Pakai Chrome atau Edge.");
    try {
      await action();
    } catch (err) {
      setRunning(false);
      setScanning(false);
      if (err.name !== "NotFoundError") setMessage(`Port tidak bisa dibuka: ${err.message}. Tutup tab atau program lain yang memakai timbangan.`);
    }
  };

  const testAgain = (index = setting) =>
    run(async () => {
      scanRef.current += 1;
      setScanning(false);
      await pickPort(false);
      await start(index);
      setRunning(true);
    });

  const scan = () =>
    run(async () => {
      await pickPort(false);
      const scanId = ++scanRef.current;
      setScanning(true);
      setRunning(true);
      setResults([]);
      const found = [];
      for (let i = 0; i < RS_SETTINGS.length; i += 1) {
        setSetting(i);
        await start(i);
        await new Promise((resolve) => setTimeout(resolve, PER_SETTING_MS));
        if (scanRef.current !== scanId) return;
        const session = sessionRef.current;
        found.push({ index: i, ...scoreData(session.data), errors: session.errors });
        setResults([...found]);
        // Sudah terbaca bersih, tidak perlu mencoba sisanya.
        if (isReadable(found[found.length - 1]) && session.errors === 0) break;
      }
      setScanning(false);
      const best = found.filter(isReadable).sort((a, b) => a.errors - b.errors || b.valid - a.valid)[0];
      if (!best) {
        await stop();
        setRunning(false);
        setMessage("Tidak ada setelan yang terbaca. Periksa kabel RS232, port yang dipilih, dan mode kirim data di indikator, lalu foto layar ini.");
        return;
      }
      setSetting(best.index);
      await start(best.index);
    });

  const changePort = () =>
    run(async () => {
      scanRef.current += 1;
      setScanning(false);
      setRunning(false);
      setResults([]);
      await pickPort(true);
    });

  const good = isReadable(view);
  const { label } = RS_SETTINGS[setting];

  return (
    <div className="modal-overlay" style={{ zIndex: 1200 }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal-content rs-test" role="dialog" aria-modal="true" aria-label="Tes RS">
        <h3>Tes RS Timbangan</h3>

        <div className="rs-test__actions">
          <button type="button" className="btn-primary" autoFocus onClick={scan} disabled={scanning}>
            {scanning ? `Mencoba ${label}...` : "Cari Setelan Otomatis"}
          </button>
          <select
            aria-label="Setelan serial"
            value={setting}
            onChange={(e) => { setSetting(Number(e.target.value)); testAgain(Number(e.target.value)); }}
            disabled={scanning}
          >
            {RS_SETTINGS.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
          </select>
          <button type="button" className="btn-secondary" onClick={() => testAgain()} disabled={scanning}>Test Lagi</button>
          <button type="button" className="btn-secondary" onClick={() => freeze(!frozen)} disabled={!running}>
            {frozen ? "Lanjutkan" : "Diamkan"}
          </button>
          <button type="button" className="btn-secondary" onClick={changePort}>Pilih Port</button>
        </div>

        <div className={`rs-test__weight ${good ? "rs-test__weight--ok" : ""}`} role="status">
          <span>{good ? "Berat terbaca, cocokkan dengan layar indikator" : "Belum terbaca"}</span>
          <strong>{good ? `${formatNumber(view.weight)} kg` : "-"}</strong>
        </div>
        {good && (
          <p>Setelan alat di Panel Admin: <b>{label.replace(/, /g, " / ")}</b> (baud / data bits / parity / stop bits).</p>
        )}
        {message && <div className="serial-alert" role="alert">{message}</div>}

        <div className="rs-test__counts">
          <span>{view.bytes} karakter, {view.valid} dari {view.frames} bingkai benar, {view.errors} error port</span>
          <button type="button" className="btn-secondary" aria-pressed={showCodes} onClick={() => setShowCodes(!showCodes)}>
            {showCodes ? "Tampilkan Teks" : "Tampilkan Kode ASCII"}
          </button>
        </div>
        <pre className="rs-test__raw" ref={rawRef}>{(showCodes ? asciiCodes : visible)(view.data) || "Belum ada data. Klik Cari Setelan Otomatis."}</pre>

        {results.length > 0 && (
          <table className="history-table">
            <thead>
              <tr><th>Setelan</th><th>Bingkai benar</th><th>Error</th><th>Berat</th></tr>
            </thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.index}>
                  <td>{RS_SETTINGS[r.index].label}</td>
                  <td>{r.valid} / {r.frames}</td>
                  <td>{r.errors}</td>
                  <td>{isReadable(r) ? formatNumber(r.weight) : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </div>
  );
}
