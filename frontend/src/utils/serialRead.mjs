/** Byte indikator jadi teks. Semua format indikator ASCII 7 bit, jadi bit ke-8
 *  (paritas yang ikut terbaca pada setelan 8N1) dibuang. */
export const toAscii = (bytes) => String.fromCharCode(...Array.from(bytes, (b) => b & 0x7f));

/**
 * Baca port sampai ditutup. Error parity/framing tidak fatal: Web Serial
 * memberi stream baru di port.readable, jadi pembacaan diteruskan.
 * Error fatal membuat port.readable null, lalu errornya dilempar.
 */
export async function readSerial(port, { isCurrent, onReader, onText, onError }) {
  let lastError = null;
  while (port.readable && isCurrent()) {
    const reader = port.readable.getReader();
    onReader(reader);
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) return;
        if (value) onText(toAscii(value));
      }
    } catch (err) {
      lastError = err;
      onError(err);
    } finally {
      reader.releaseLock();
    }
  }
  if (lastError && isCurrent()) throw lastError;
}
