#!/usr/bin/env python3
"""Watch USB-C ports and the USB bus to see what a connected phone is doing.

Read-only: it only queries the macOS I/O registry through ioreg and never sends
anything to the phone. Stop it with Ctrl+C to get a summary.
"""

import argparse
import plistlib
import subprocess
import time
from datetime import datetime
from pathlib import Path

LOG_DIR = Path(__file__).resolve().parent.parent / "tmp"
SAMSUNG_VID = 0x04E8
PHONE_VIDS = {SAMSUNG_VID, 0x05C6, 0x0E8D, 0x18D1}
SHORT_SESSION_SECONDS = 120
LOOP_THRESHOLD = 3

USB_MODES = {
    (0x04E8, 0x6860): "Samsung: Android albo recovery (MTP/ADB)",
    (0x04E8, 0x685D): "Samsung: Download Mode (Odin)",
    (0x04E8, 0x1234): "Samsung: awaryjny bootloader USB Exynos (prawdopodobnie)",
    (0x05C6, 0x9008): "Qualcomm EDL 9008: bootloader uszkodzony albo wymuszony",
    (0x0E8D, 0x0003): "MediaTek BROM: tryb awaryjny",
    (0x0E8D, 0x2000): "MediaTek Preloader: wczesny etap startu",
    (0x18D1, 0xD00D): "Fastboot",
}


def read_registry(class_name, depth=None):
    args = ["ioreg", "-a", "-r", "-l", "-c", class_name]
    if depth is not None:
        args += ["-d", str(depth)]
    try:
        output = subprocess.run(args, capture_output=True, timeout=10, check=False).stdout
        return plistlib.loads(output) if output.strip() else []
    except (subprocess.TimeoutExpired, plistlib.InvalidFileException, ValueError):
        return []


def walk(entries):
    for entry in entries:
        yield entry
        yield from walk(entry.get("IORegistryEntryChildren", []))


def port_of(transport):
    return transport.get("TransportDescription", "").split("/")[0]


def read_usb_devices():
    devices = set()
    for entry in walk(read_registry("IOUSBHostDevice")):
        if "idVendor" in entry and "idProduct" in entry:
            name = entry.get("USB Product Name") or entry.get("kUSBProductString") or "?"
            devices.add((entry["idVendor"], entry["idProduct"], name))
    return sorted(devices)


def read_port(hpm, cc_by_port, usb_by_port):
    name = hpm.get("PortDescription", "?")
    metadata = cc_by_port.get(name, {}).get("Metadata", {})
    usb2 = usb_by_port.get(name, {}).get("IOPortTransportStateUSB2", {})
    usb3 = usb_by_port.get(name, {}).get("IOPortTransportStateUSB3", {})
    return {
        "name": name,
        "vid": metadata.get("Vendor ID (SOP)"),
        "pid": metadata.get("Product ID (SOP)"),
        "usb_active": bool(usb2.get("Active") or usb3.get("Active")),
        "authorization": usb2.get("AuthorizationStatusDescription", "?"),
        "prompt_pending": bool(hpm.get("UserAuthorizationPending")),
    }


def take_snapshot():
    cc_by_port = {port_of(t): t for t in read_registry("IOPortTransportStateCC", 1)}
    usb_by_port = {}
    for class_name in ("IOPortTransportStateUSB2", "IOPortTransportStateUSB3"):
        for transport in read_registry(class_name, 1):
            usb_by_port.setdefault(port_of(transport), {})[class_name] = transport
    ports = [
        read_port(hpm, cc_by_port, usb_by_port)
        for hpm in read_registry("AppleHPMInterfaceType10", 1)
        if hpm.get("ConnectionActive")
    ]
    return {"ports": ports, "devices": read_usb_devices()}


def label_device(vid, pid, name):
    mode = USB_MODES.get((vid, pid), "nieznany tryb")
    return f"{vid:04x}:{pid:04x} {name} - {mode}"


def classify(snapshot):
    """Reduce a snapshot to one state key used for change tracking and the summary."""
    phones = [d for d in snapshot["devices"] if d[0] in PHONE_VIDS]
    if phones:
        return "usb:" + label_device(*phones[0])
    if any(port["vid"] == SAMSUNG_VID for port in snapshot["ports"]):
        return "cc-only"
    if any(port["vid"] is None for port in snapshot["ports"]):
        return "cc-anonymous"
    return "none"


def describe(snapshot):
    state = classify(snapshot)
    if state == "none":
        lines = ["Telefon niewidoczny: port nie widzi Samsunga, brak urządzenia USB"]
    elif state == "cc-only":
        lines = ["Kontroler USB-C telefonu odpowiada, ale nie ma transmisji danych USB"]
    elif state == "cc-anonymous":
        lines = ["Port wykrywa podłączenie, ale urządzenie się nie przedstawia i nie ma danych USB"]
    else:
        lines = [f"Urządzenie na USB: {state[4:]}"]
    for port in snapshot["ports"]:
        vid = f"{port['vid']:04x}" if port["vid"] is not None else "brak"
        pid = f"{port['pid']:04x}" if port["pid"] is not None else "brak"
        lines.append(
            f"  {port['name']}: PD {vid}:{pid}, dane USB: "
            f"{'tak' if port['usb_active'] else 'nie'}, macOS: {port['authorization']}, "
            f"pytanie o zgodę: {'TAK' if port['prompt_pending'] else 'nie'}"
        )
    return lines


def sessions_of(timeline, end_time):
    """Turn (time, state) transitions into (state, duration) sessions."""
    closing = [time_ for time_, _ in timeline[1:]] + [end_time]
    return [(state, stop - start) for (start, state), stop in zip(timeline, closing)]


def verdict_for(sessions):
    usb = [duration for state, duration in sessions if state.startswith("usb:")]
    cc_drops = sum(1 for state, _ in sessions if state == "none")
    if len(usb) >= LOOP_THRESHOLD and max(usb) < SHORT_SESSION_SECONDS:
        return "Pętla restartów: telefon startuje do USB i po chwili znika"
    if usb:
        return "Telefon doszedł do USB: sprawdź tryb powyżej i uruchom adb_capture.py"
    if cc_drops >= LOOP_THRESHOLD:
        return "Port wielokrotnie tracił telefon: podejrzany kabel, gniazdo albo zasilanie"
    if any(state == "cc-only" for state, _ in sessions):
        return "Kontroler USB-C żyje, ale USB nie wstało: główny procesor nie startuje albo macOS blokuje dane"
    if any(state == "cc-anonymous" for state, _ in sessions):
        return "Port wykrywa wtyczkę, ale telefon milczy: rozładowany, wyłączony albo uszkodzony"
    return "Mac nie zobaczył telefonu: sprawdź kabel i gniazdo"


def summarize(timeline, end_time):
    sessions = sessions_of(timeline, end_time)
    lines = ["", "PODSUMOWANIE"]
    totals = {}
    for state, duration in sessions:
        count, seconds = totals.get(state, (0, 0.0))
        totals[state] = (count + 1, seconds + duration)
    for state, (count, seconds) in totals.items():
        lines.append(f"  {state}: {count} raz(y), łącznie {seconds:.0f} s")
    lines.append(f"Wniosek: {verdict_for(sessions)}")
    return lines


def timestamp():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def watch(interval, seconds):
    LOG_DIR.mkdir(exist_ok=True)
    log_path = LOG_DIR / f"usb-watch-{datetime.now().strftime('%Y%m%d-%H%M%S')}.log"

    def emit(text):
        print(text, flush=True)
        with log_path.open("a", encoding="utf-8") as log:
            log.write(text + "\n")

    timeline = []
    previous = None
    started = time.monotonic()
    try:
        while seconds is None or time.monotonic() - started < seconds:
            snapshot = take_snapshot()
            current = describe(snapshot)
            if current != previous:
                emit(f"[{timestamp()}] " + "\n".join(current))
                timeline.append((time.monotonic(), classify(snapshot)))
                previous = current
            time.sleep(interval)
    except KeyboardInterrupt:
        pass
    for line in summarize(timeline, time.monotonic()):
        emit(line)
    print(f"Log: {log_path}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--once", action="store_true", help="pokaż stan i zakończ")
    parser.add_argument("--interval", type=float, default=0.5, help="co ile sekund sprawdzać")
    parser.add_argument("--seconds", type=float, help="zakończ po tylu sekundach")
    args = parser.parse_args()
    if args.once:
        print("\n".join(describe(take_snapshot())))
    else:
        watch(args.interval, args.seconds)


if __name__ == "__main__":
    main()
