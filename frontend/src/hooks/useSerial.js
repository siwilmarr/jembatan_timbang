"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import CasSimulator from "../simulator/CasSimulator";

import { APP_MODE } from "../config/env";
import { readSerial, toAscii } from "../utils/serialRead.mjs";
import { parseStxFrame } from "../utils/stxFrame.mjs";
const MAX_DEBUG_ENTRIES = 50;
const SERIAL_CONNECTION_EVENT = "serial-connection-state";
const LAST_PORT_STORAGE_KEY = "jembatan_timbang_last_port";

function saveLastPortInfo(port) {
  try {
    const info = port?.getInfo?.() || {};
    if (info.usbVendorId != null || info.usbProductId != null) {
      localStorage.setItem(
        LAST_PORT_STORAGE_KEY,
        JSON.stringify({
          usbVendorId: info.usbVendorId ?? null,
          usbProductId: info.usbProductId ?? null,
        })
      );
    }
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
}

function pickPreferredPort(approvedPorts) {
  if (!approvedPorts || approvedPorts.length === 0) return null;
  try {
    const raw = localStorage.getItem(LAST_PORT_STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      const matched = approvedPorts.find((p) => {
        const info = p.getInfo?.() || {};
        return (
          saved.usbVendorId != null &&
          info.usbVendorId === saved.usbVendorId &&
          info.usbProductId === saved.usbProductId
        );
      });
      if (matched) return matched;
    }
  } catch {
    // Abaikan error parse storage
  }
  return approvedPorts[0];
}

function formatSerialError(err) {
  const msg = err?.message || "";
  if (err?.name === "NotFoundError") {
    return "Pemilihan port dibatalkan. Klik 'Hubungkan Timbangan' atau '🔍 Pilih Port Baru' untuk memilih port COM timbangan.";
  }
  if (err?.name === "SecurityError") {
    return "Browser meminta klik ulang untuk membuka dialog port. Silakan klik tombol '🔍 Pilih Port Baru'.";
  }
  if (isPortBusyError(err)) {
    return "Port timbangan sedang dipakai program lain atau belum siap. Aplikasi mencoba lagi otomatis.";
  }
  return msg || "Gagal menghubungkan ke port timbangan.";
}

// Diingat supaya aplikasi menyambung sendiri setelah dibuka ulang / kabel dicabut.
const AUTO_CONNECT_KEY = "jembatan_timbang_auto_connect";
const CHANNEL_NAME = "jembatan-timbang-serial";
const RETRY_INTERVAL_MS = 5000;
// Windows butuh waktu melepas port setelah program lain ditutup.
const OPEN_ATTEMPT_DELAYS_MS = [0, 700, 1500];

// Penutupan port yang sedang berjalan, dibagi antar mount (pindah menu).
let pendingClose = Promise.resolve();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setAutoConnect(enabled) {
  try {
    localStorage.setItem(AUTO_CONNECT_KEY, enabled ? "1" : "0");
  } catch {
    // localStorage tidak tersedia
  }
}

export function shouldAutoConnect() {
  return typeof window !== "undefined" && localStorage.getItem(AUTO_CONNECT_KEY) === "1";
}

function isPortBusyError(err) {
  return (
    err?.name === "NetworkError" ||
    err?.name === "InvalidStateError" ||
    (err?.message || "").includes("Failed to open serial port")
  );
}

async function openWithRetry(port, options, delays) {
  let lastError;
  for (const delay of delays) {
    if (delay) await sleep(delay);
    try {
      await port.open(options);
      return;
    } catch (err) {
      lastError = err;
      if (!isPortBusyError(err)) break;
      // Bersihkan sisa koneksi halaman ini sebelum mencoba lagi.
      await port.close().catch(() => {});
    }
  }
  throw lastError;
}

function notifySerialConnectionState(connected) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(SERIAL_CONNECTION_EVENT, { detail: { connected } }));
}

/**
 * Hook untuk membaca data berat dari indikator timbangan via Web Serial API
 * (RS232/USB). Mendukung konfigurasi baud rate, data bits, parity agar
 * cocok dengan berbagai merk timbangan (Avery, CAS, GSC, dll).
 *
 * Catatan: Web Serial API hanya berjalan di Chrome/Edge, harus HTTPS
 * (atau localhost), dan wajib dipicu oleh interaksi user (klik tombol).
 */
export function useSerial() {
  const [isConnected, setIsConnected] = useState(false);
  const [weight, setWeight] = useState(0);
  const [isStable, setIsStable] = useState(false);
  const [error, setError] = useState(null);
  const [portBusy, setPortBusy] = useState(false);

  const [debugLog, setDebugLog] = useState([]);

  // Indikator mengirim bingkai yang sama belasan kali per detik; jangan dicatat semua.
  const quietRef = useRef(false);
  const lastLogRef = useRef({ text: "", at: 0 });

  const pushDebugLog = useCallback((type, text) => {
    if (quietRef.current) return;
    setDebugLog((prev) => {
      const entry = { time: new Date().toLocaleTimeString("id-ID"), type, text };
      const next = [...prev, entry];
      return next.length > MAX_DEBUG_ENTRIES ? next.slice(-MAX_DEBUG_ENTRIES) : next;
    });
  }, []);

  const clearDebugLog = useCallback(() => setDebugLog([]), []);

  const portRef = useRef(null);
  const readerRef = useRef(null);
  const simulatorRef = useRef(null);
  const bufferRef = useRef("");
  // Setelah error baca, sisa bingkai yang terpotong tidak boleh dianggap berat.
  const skipFrameRef = useRef(false);
  const errorLoggedAtRef = useRef(0);
  // Error beruntun tanpa satu pun bingkai utuh: setelan parity/data bits salah.
  const errorStreakRef = useRef(0);
  const fallback8N1Ref = useRef(false);
  const stableTimerRef = useRef(null);
  const lastWeightRef = useRef(null);
  const simulateTimerRef = useRef(null);
  const indicatorTypeRef = useRef("CAS"); // default CAS
  const isConnectingRef = useRef(false);
  const readDoneRef = useRef(Promise.resolve());
  const retryTimerRef = useRef(null);
  const channelRef = useRef(null);
  const optionsRef = useRef(null);
  const connectRef = useRef(null);
  const wantConnectedRef = useRef(false);
  const mountedRef = useRef(true);

  // Tutup port dengan urutan yang benar: hentikan pembacaan, tunggu lock
  // dilepas, baru close(). Kalau tidak, port tertinggal terbuka.
  const releasePort = useCallback(() => {
    clearTimeout(retryTimerRef.current);
    clearTimeout(stableTimerRef.current);
    const port = portRef.current;
    const reader = readerRef.current;
    portRef.current = null;
    readerRef.current = null;
    bufferRef.current = "";
    if (!port) return pendingClose;
    pendingClose = (async () => {
      await reader?.cancel().catch(() => {});
      await readDoneRef.current.catch(() => {});
      await port.close().catch(() => {});
      notifySerialConnectionState(false);
    })();
    return pendingClose;
  }, []);

  const scheduleRetry = useCallback(() => {
    clearTimeout(retryTimerRef.current);
    if (!wantConnectedRef.current || !mountedRef.current) return;
    retryTimerRef.current = setTimeout(() => {
      connectRef.current?.(optionsRef.current, false, { auto: true });
    }, RETRY_INTERVAL_MS);
  }, []);

  // FORMAT 1 -- "detail" sesuai dokumentasi CAS/GSC tertulis:
  //   ST,GS,+001234kg   atau   ST,NT,+025430kg\r\n
  // Dicoba lebih dulu, kalau-kalau ada unit/firmware yang memang kirim
  // format lengkap ini dengan status stabil & mode eksplisit.
  const DETAILED_REGEX =
    /(ST|US|OL)\D{0,3}(GS|NT|TR|OL|G|N|T)\D{0,3}([+-]?\s*\d+\.?\d*)\s*(kg|lb|t)?/i;

  // FORMAT 2 -- "sederhana", TERBUKTI cocok dengan data mentah asli yang
  // terekam dari alat GSC SGW-3015PS fisik Anda lewat panel debug:
  //   \x02   00 kg \r\n   (STX, spasi, angka, spasi, "kg", CRLF)
  // Tidak ada kode status stabil / mode di format ini -- karena itu status
  // stabil dihitung otomatis oleh aplikasi sendiri (timer 2 detik yang
  // sudah ada di updateWeight(), lihat parameter stable=null di bawah).
  const SIMPLE_REGEX = /\x02?\s*([+-]?\d+\.?\d*)\s*(kg|lb|t)?/i;

  const rawWeightRef = useRef(0);
  const zeroOffsetRef = useRef(0);
  const [tareWeight, setTareWeight] = useState(0);

  const connectSimulated = useCallback((scenarioName = "engkel") => {
    setError(null);
    pushDebugLog("info", "Mode Simulasi diaktifkan (data dari CasSimulator, bukan alat asli).");

    simulatorRef.current?.stop();

    setIsConnected(true);
    setIsStable(false);

    zeroOffsetRef.current = 0;
    setWeight(0);
    setTareWeight(0);

    simulatorRef.current = new CasSimulator((frame) => {
      pushDebugLog("raw", `(simulator) ${JSON.stringify(frame)}`);
      parseFrame(frame);
    });

    simulatorRef.current.start(scenarioName);
  }, [pushDebugLog]);

  // auto = dipanggil aplikasi sendiri (bukan klik): tidak boleh membuka dialog
  // pilih port dan tidak merebut port dari tab lain.
  const connect = useCallback(async (options = {}, forceChoose = false, { auto = false } = {}) => {
    const { baudRate = 9600, dataBits = 8, stopBits = 1, parity = "none", indicator_type = "CAS" } = options || {};
    indicatorTypeRef.current = indicator_type;
    optionsRef.current = options;

    // Klik user mulai lagi dari setelan tersimpan.
    if (!auto) fallback8N1Ref.current = false;
    const serial = fallback8N1Ref.current
      ? { baudRate, dataBits: 8, stopBits: 1, parity: "none" }
      : { baudRate, dataBits, stopBits, parity };

    if (APP_MODE === "demo") {
      connectSimulated();
      return;
    }
    if (!("serial" in navigator)) {
      setError("Browser tidak mendukung Web Serial API. Gunakan Chrome/Edge.");
      return;
    }
    if (isConnectingRef.current) return;
    if (!auto) {
      wantConnectedRef.current = true;
      setAutoConnect(true);
    } else {
      wantConnectedRef.current = true;
    }
    if (portRef.current && !forceChoose) return;

    clearTimeout(retryTimerRef.current);
    isConnectingRef.current = true;

    try {
      // requestPort() harus dipanggil selagi klik user masih berlaku.
      let port = forceChoose ? await navigator.serial.requestPort() : null;
      await releasePort();
      if (!port) port = pickPreferredPort(await navigator.serial.getPorts());
      if (!port) {
        if (auto) return;
        port = await navigator.serial.requestPort();
      }

      if (!auto) {
        // Minta tab lain aplikasi ini melepas port.
        channelRef.current?.postMessage("release");
        await sleep(300);
      }

      pushDebugLog("info", `Membuka port (${serial.baudRate} baud, ${serial.dataBits}${serial.parity[0].toUpperCase()}${serial.stopBits})...`);
      await openWithRetry(port, serial, auto ? [0] : OPEN_ATTEMPT_DELAYS_MS);

      if (!mountedRef.current) {
        await port.close().catch(() => {});
        return;
      }

      saveLastPortInfo(port);
      bufferRef.current = "";
      portRef.current = port;
      setIsConnected(true);
      setError(null);
      setPortBusy(false);
      notifySerialConnectionState(true);
      zeroOffsetRef.current = 0;
      setTareWeight(0);
      pushDebugLog("info", "Port terbuka. Menunggu data masuk dari alat...");
      errorStreakRef.current = 0;
      const is8N1 = serial.dataBits === 8 && serial.parity === "none" && serial.stopBits === 1;
      readDoneRef.current = readLoop(port, is8N1);
    } catch (err) {
      const friendlyMessage = formatSerialError(err);
      pushDebugLog("error", `Gagal membuka port: ${err?.message || friendlyMessage}`);
      setIsConnected(false);
      setError(friendlyMessage);
      const busy = isPortBusyError(err);
      setPortBusy(busy);
      if (busy) scheduleRetry();
    } finally {
      isConnectingRef.current = false;
    }
  }, [connectSimulated, pushDebugLog, releasePort, scheduleRetry]);
  connectRef.current = connect;

  const testConnection = useCallback(async (options = {}) => {
    const { baudRate = 9600, dataBits = 8, stopBits = 1, parity = "none" } = options;

    if (APP_MODE === "demo") {
      connectSimulated();
      return { ok: true, mode: "demo" };
    }

    if (!("serial" in navigator)) {
      const msg = "Browser tidak mendukung Web Serial API.";
      setError(msg);
      pushDebugLog("error", msg);
      return { ok: false, reason: msg };
    }

    if (isConnectingRef.current || portRef.current) {
      const msg = "Port sedang aktif. Putuskan koneksi dulu sebelum testing.";
      setError(msg);
      pushDebugLog("warn", msg);
      return { ok: false, reason: msg };
    }

    let testPort = null;
    try {
      pushDebugLog("info", `Menguji koneksi serial dengan konfig: ${baudRate} baud, ${dataBits}N${stopBits}, parity=${parity}`);

      testPort = await navigator.serial.getPorts().then((ports) => ports[0] || null);
      if (!testPort) {
        testPort = await navigator.serial.requestPort();
      }

      if (!testPort) {
        const msg = "Port tidak ditemukan.";
        setError(msg);
        pushDebugLog("error", msg);
        return { ok: false, reason: msg };
      }

      await testPort.open({ baudRate, dataBits, stopBits, parity });
      notifySerialConnectionState(true);

      const reader = testPort.readable.getReader();
      let received = "";
      let sawData = false;

      try {
        const start = Date.now();
        while (Date.now() - start < 1500) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) {
            const text = toAscii(value);
            received += text;
            if (text.trim()) {
              sawData = true;
              break;
            }
          }
        }
      } finally {
        reader.releaseLock();
      }

      await testPort.close();
      testPort = null;
      notifySerialConnectionState(false);

      if (sawData && received.trim()) {
        setError(null);
        pushDebugLog("success", `Tes koneksi berhasil. Data diterima: ${JSON.stringify(received)}`);
        return { ok: true, data: received };
      }

      const msg = "Tes koneksi gagal: tidak ada data valid yang diterima dari alat.";
      setError(msg);
      pushDebugLog("error", msg);
      return { ok: false, reason: msg, data: received };
    } catch (err) {
      const msg = formatSerialError(err);
      setError(msg);
      pushDebugLog("error", `Tes koneksi gagal: ${msg}`);
      if (testPort?.readable || testPort?.writable) {
        try {
          await testPort.close();
        } catch {
          // Port mungkin masih dibersihkan browser setelah read error.
        }
      }
      notifySerialConnectionState(false);
      return { ok: false, reason: msg };
    }
  }, [connectSimulated, pushDebugLog]);

  const handlePhysicalDisconnect = useCallback((event) => {
    if (event.target !== portRef.current) return;

    setIsConnected(false);
    setIsStable(false);
    setError("Timbangan terputus (kabel/port tidak terdeteksi).");
    pushDebugLog("error", "Perangkat fisik terputus (kabel/USB tercabut).");
    notifySerialConnectionState(false);

    releasePort();
    isConnectingRef.current = false;
  }, [pushDebugLog, releasePort]);

  useEffect(() => {
    if (!("serial" in navigator)) return;

    const handlePageHide = () => {
      try {
        if (readerRef.current) readerRef.current.cancel();
        if (portRef.current && portRef.current.readable) {
          portRef.current.close().catch(() => {});
        }
      } catch (error) {
        // ignore cleanup error on page unload
      }
      readerRef.current = null;
      portRef.current = null;
      bufferRef.current = "";
      isConnectingRef.current = false;
    };

    const handlePlugIn = () => {
      if (wantConnectedRef.current && !portRef.current) {
        connectRef.current?.(optionsRef.current, false, { auto: true });
      }
    };

    navigator.serial.addEventListener("connect", handlePlugIn);
    navigator.serial.addEventListener("disconnect", handlePhysicalDisconnect);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handlePageHide);

    return () => {
      navigator.serial.removeEventListener("connect", handlePlugIn);
      navigator.serial.removeEventListener("disconnect", handlePhysicalDisconnect);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handlePageHide);
    };
  }, [handlePhysicalDisconnect]);

  useEffect(() => {
    mountedRef.current = true;
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = async () => {
        clearTimeout(retryTimerRef.current);
        wantConnectedRef.current = false;
        if (!portRef.current) return;
        await releasePort();
        setIsConnected(false);
        setIsStable(false);
        setError("Timbangan dipakai di tab lain aplikasi ini. Klik 'Hubungkan Timbangan' untuk mengambil alih.");
      };
      channelRef.current = channel;
    }
    return () => {
      mountedRef.current = false;
      channelRef.current?.close();
      channelRef.current = null;
      simulatorRef.current?.stop();
      releasePort();
    };
  }, [releasePort]);

  // 8N1 tidak memeriksa parity, dan bit ke-8 dibuang saat dibaca, jadi indikator
  // 7E1, 7O1, maupun 8N1 sama-sama terbaca.
  const switchTo8N1 = async () => {
    pushDebugLog("warn", "Setelan tersimpan terus error, pindah otomatis ke 8N1. Perbaiki di Panel Admin, menu Alat Timbangan.");
    fallback8N1Ref.current = true;
    await releasePort();
    connectRef.current?.(optionsRef.current, false, { auto: true });
  };

  const readLoop = async (port, is8N1) => {
    let readFailed = false;
    skipFrameRef.current = false;

    try {
      await readSerial(port, {
        isCurrent: () => portRef.current === port,
        onReader: (reader) => { readerRef.current = reader; },
        onText: (chunkText) => {
          bufferRef.current += chunkText;
          processBuffer();
        },
        onError: (err) => {
          errorStreakRef.current += 1;
          if (errorStreakRef.current === 5 && !is8N1) setTimeout(switchTo8N1, 0);
          bufferRef.current = "";
          skipFrameRef.current = true;
          // Berat lama jangan sampai terkunci sebagai berat stabil.
          clearTimeout(stableTimerRef.current);
          lastWeightRef.current = null;
          setIsStable(false);
          setError(`${err.message}: periksa baud rate dan parity alat timbang.`);
          if (Date.now() - errorLoggedAtRef.current > 2000) {
            errorLoggedAtRef.current = Date.now();
            pushDebugLog("error", `Error saat membaca port: ${err.message}`);
          }
        },
      });
    } catch (err) {
      readFailed = true;
      pushDebugLog("error", `Port terputus: ${err.message}`);
      setError(err.message);
    } finally {
      readerRef.current = null;

      if (portRef.current === port && readFailed) {
        try {
          if (port.readable || port.writable) await port.close();
        } catch (closeError) {
          pushDebugLog("warn", `Port gagal ditutup setelah read error: ${closeError.message}`);
        } finally {
          portRef.current = null;
          setIsConnected(false);
          setIsStable(false);
          notifySerialConnectionState(false);
          scheduleRetry();
        }
      }
    }
  };

  function parseFrame(frame) {
    // Bingkai STX..ETX ber-checksum dikenali apa pun tipe indikatornya.
    const stxWeight = parseStxFrame(frame);
    if (stxWeight !== null) {
      pushDebugLog("success", `(format STX) berat=${stxWeight}`);
      updateWeight(stxWeight, null, "GS");
      return;
    }
    // Potongan atau checksum salah jangan ditebak oleh format lain.
    if (frame.endsWith("\x03") && !/kg/i.test(frame)) {
      pushDebugLog("warn", `Bingkai STX tidak utuh atau checksum salah: ${JSON.stringify(frame)}`);
      return;
    }

    // Hanya coba format detail jika tipe indikator CAS
    if (indicatorTypeRef.current === "CAS") {
      let match = frame.match(DETAILED_REGEX);
      if (match) {
        const [, stability, type, rawWeight] = match;
        const parsedWeight = parseFloat(rawWeight.replace(/\s/g, ""));
        if (isNaN(parsedWeight)) {
          pushDebugLog("warn", `Angka berat gagal di-parse dari: "${rawWeight}"`);
          return;
        }
        pushDebugLog(
          "success",
          `✅ (format detail CAS) stabil=${stability.toUpperCase()} mode=${type.toUpperCase()} berat=${parsedWeight}`
        );
        if (stability.toUpperCase() === "OL") {
          setError("Alat timbangan overload (beban melebihi kapasitas).");
        }
        updateWeight(parsedWeight, stability.toUpperCase() === "ST", type.toUpperCase());
        return;
      }
    }

    // Hanya coba format sederhana jika tipe indikator GSC
    if (indicatorTypeRef.current === "GSC") {
      let match = frame.match(SIMPLE_REGEX);
      if (match) {
        const [, rawWeight] = match;
        const parsedWeight = parseFloat(rawWeight.replace(/\s/g, ""));
        if (isNaN(parsedWeight)) {
          pushDebugLog("warn", `Angka berat gagal di-parse dari: "${rawWeight}"`);
          return;
        }
        pushDebugLog(
          "success",
          `✅ (format sederhana GSC) berat=${parsedWeight} (status stabil dihitung otomatis oleh app)`
        );
        updateWeight(parsedWeight, null, "GS");
        return;
      }
    }

    // Indikator lain: angka berat = angka yang diikuti "kg", kalau tidak ada ambil deret angka terpanjang.
    if (indicatorTypeRef.current === "UMUM") {
      const withUnit = frame.match(/([+-]?)\s*(\d+(?:\.\d+)?)\s*kg/i);
      const match = withUnit || [...frame.matchAll(/([+-]?)\s*(\d+(?:\.\d+)?)/g)]
        .sort((a, b) => b[2].length - a[2].length)[0];
      if (match) {
        const parsedWeight = parseFloat(match[1] + match[2]);
        pushDebugLog("success", `(format umum) berat=${parsedWeight}`);
        updateWeight(parsedWeight, null, "GS");
        return;
      }
    }

    pushDebugLog("warn", `Frame diterima tapi TIDAK COCOK format apa pun: ${JSON.stringify(frame)}`);
  }

  function processBuffer() {
    while (true) {
      const lfIndex = bufferRef.current.indexOf("\n");
      const crIndex = bufferRef.current.indexOf("\r");

      const found = [lfIndex, crIndex, bufferRef.current.indexOf("\x03")].filter((i) => i !== -1);
      const endIndex = found.length ? Math.min(...found) : -1;

      if (endIndex === -1) {
        // Data tanpa pemisah (mis. salah baud rate) tetap harus kelihatan di log.
        if (bufferRef.current.length > 64 && Date.now() - lastLogRef.current.at > 2000) {
          lastLogRef.current = { text: "", at: Date.now() };
          pushDebugLog("raw", JSON.stringify(bufferRef.current.slice(-64)));
        }
        // Cegah buffer membengkak jika data masuk tanpa pemisah baris (mis. salah baud rate)
        if (bufferRef.current.length > 4096) {
          bufferRef.current = bufferRef.current.slice(-1024);
        }
        break;
      }

      const sliceEnd =
        bufferRef.current[endIndex] === "\r" && bufferRef.current[endIndex + 1] === "\n"
          ? endIndex + 2
          : endIndex + 1;

      const frame = bufferRef.current.slice(0, sliceEnd);
      bufferRef.current = bufferRef.current.slice(sliceEnd);

      if (!frame.trim()) continue;
      if (skipFrameRef.current) {
        skipFrameRef.current = false;
        continue;
      }
      setError(null);

      const now = Date.now();
      quietRef.current = frame === lastLogRef.current.text && now - lastLogRef.current.at < 2000;
      if (!quietRef.current) lastLogRef.current = { text: frame, at: now };
      pushDebugLog("frame", `Frame terpisah: ${JSON.stringify(frame)}`);
      parseFrame(frame);
      quietRef.current = false;
    }
  }

  const STABLE_DURATION_MS = 2000;

  const updateWeight = (value, stable = null, mode = "GS") => {
    errorStreakRef.current = 0;
    rawWeightRef.current = value;

    setWeight(value - zeroOffsetRef.current);

    if (stable !== null) {
      setIsStable(stable);
      lastWeightRef.current = value;
      return;
    }

    if (lastWeightRef.current !== value) {
      lastWeightRef.current = value;
      setIsStable(false);
      clearTimeout(stableTimerRef.current);
      stableTimerRef.current = setTimeout(() => {
        setIsStable(true);
      }, STABLE_DURATION_MS);
    }
  };

  const zero = useCallback(() => {
    if (!isStable) {
      setError("Tidak bisa zero: angka belum stabil.");
      return;
    }
    zeroOffsetRef.current = rawWeightRef.current;
    setTareWeight(0);
    setWeight(0);
    setError(null);
  }, [isStable]);

  const tare = useCallback(() => {
    if (!isStable) {
      setError("Tidak bisa tare: angka belum stabil.");
      return;
    }
    setTareWeight(rawWeightRef.current - zeroOffsetRef.current);
    setError(null);
  }, [isStable]);

  const clearTare = useCallback(() => {
    setTareWeight(0);
  }, []);

  const disconnect = useCallback(async () => {
    simulatorRef.current?.stop();
    simulatorRef.current = null;

    clearInterval(simulateTimerRef.current);
    wantConnectedRef.current = false;
    setAutoConnect(false);
    await releasePort();
    isConnectingRef.current = false;

    setIsConnected(false);
    setIsStable(false);
    setError(null);
    setPortBusy(false);
    pushDebugLog("info", "Koneksi diputuskan.");
  }, [pushDebugLog, releasePort]);

  return {
    connect,
    connectSimulated,
    disconnect,
    testConnection,
    isConnected,
    weight,
    isStable,
    error,
    portBusy,
    zero,
    tare,
    clearTare,
    tareWeight,
    netWeight: weight - tareWeight,
    debugLog,
    clearDebugLog,
  };
}