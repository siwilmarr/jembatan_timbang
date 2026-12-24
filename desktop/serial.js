// Port serial di Electron. Izin disimpan hanya untuk port yang dipilih, supaya
// sambung otomatis setelah aplikasi dibuka ulang tidak mengambil port lain.

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/** Cocokkan data pada izin perangkat dengan port yang pernah dipilih. */
function isSavedPort(device, saved) {
  if (!saved) return false;
  if (device.device_instance_id && saved.deviceInstanceId) {
    return same(device.device_instance_id, saved.deviceInstanceId);
  }
  if (device.vendor_id != null && saved.vendorId) {
    return Number(device.vendor_id) === Number(saved.vendorId)
      && Number(device.product_id) === Number(saved.productId);
  }
  if (device.name) {
    return [saved.displayName, saved.portName].filter(Boolean).some((name) => same(device.name, name));
  }
  return true; // tidak ada data pembanding: jangan sampai operator terkunci
}

const portLabel = (port) =>
  port.displayName && port.displayName !== port.portName
    ? `${port.portName} - ${port.displayName}`
    : port.portName;

function setupSerial(session, { dialog, getWindow, isAppOrigin, readSaved, writeSaved }) {
  session.setPermissionCheckHandler((_wc, _permission, origin) => isAppOrigin(origin));

  session.setDevicePermissionHandler(
    (details) => details.deviceType === "serial" && isSavedPort(details.device, readSaved())
  );

  session.on("select-serial-port", async (event, ports, _wc, callback) => {
    event.preventDefault();
    let chosen = ports.length === 1 ? ports[0] : null;
    if (ports.length > 1) {
      const { response } = await dialog.showMessageBox(getWindow(), {
        type: "question",
        title: "Pilih port timbangan",
        message: "Pilih port yang tersambung ke timbangan",
        buttons: [...ports.map(portLabel), "Batal"],
        cancelId: ports.length,
        noLink: true,
      });
      chosen = ports[response] || null;
    }
    if (chosen) writeSaved(chosen);
    callback(chosen ? chosen.portId : "");
  });
}

module.exports = { setupSerial, isSavedPort };
