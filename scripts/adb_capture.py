#!/usr/bin/env python3
"""Wait for the phone to show up in adb and immediately save diagnostics.

Read-only: every command only reads state from the phone. The phone may die
within seconds, so the cheapest and most telling commands run first, and each
new connection gets its own output directory.
"""

import argparse
import shutil
import subprocess
import time
from datetime import datetime
from pathlib import Path

LOG_DIR = Path(__file__).resolve().parent.parent / "tmp"
COMMAND_TIMEOUT_SECONDS = 30
READABLE_STATES = {"device", "recovery"}

BATTERY_SYSFS = (
    'for f in /sys/class/power_supply/battery/*; do '
    '[ -f "$f" ] && echo "$f: $(cat "$f" 2>&1)"; done'
)

COMMANDS = [
    ("01-boot-reason", "getprop | grep -iE 'boot.*reason|bootmode|ro.product.model|build.fingerprint'"),
    ("02-battery", "dumpsys battery"),
    ("03-battery-sysfs", BATTERY_SYSFS),
    ("04-logcat-crash", "logcat -d -b crash"),
    ("05-getprop", "getprop"),
    ("06-storage", "df -h"),
    ("07-thermal", "dumpsys thermalservice"),
    ("08-pstore", "ls -la /sys/fs/pstore; cat /sys/fs/pstore/* 2>&1"),
    ("09-last-kmsg", "cat /proc/last_kmsg 2>&1"),
    ("10-kernel-log", "logcat -d -b kernel; dmesg 2>&1"),
    ("11-logcat", "logcat -d -b all"),
    ("12-dropbox", "dumpsys dropbox --print"),
]


def timestamp():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def list_devices():
    try:
        output = subprocess.run(
            ["adb", "devices"], capture_output=True, text=True, timeout=10, check=False
        ).stdout
    except subprocess.TimeoutExpired:
        return {}
    pairs = (line.split() for line in output.splitlines()[1:])
    return {parts[0]: parts[1] for parts in pairs if len(parts) >= 2}


def run_command(serial, name, command, directory):
    path = directory / f"{name}.txt"
    try:
        with path.open("wb") as output:
            result = subprocess.run(
                ["adb", "-s", serial, "shell", command],
                stdout=output,
                stderr=subprocess.STDOUT,
                timeout=COMMAND_TIMEOUT_SECONDS,
                check=False,
            )
        status = f"exit code {result.returncode}"
    except subprocess.TimeoutExpired:
        status = "timed out"
    print(f"  {name}: {status}, {path.stat().st_size} B", flush=True)


def capture(serial):
    directory = LOG_DIR / f"adb-capture-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
    directory.mkdir(parents=True, exist_ok=True)
    print(f"[{timestamp()}] Capturing data from {serial} to {directory}", flush=True)
    for name, command in COMMANDS:
        if list_devices().get(serial) not in READABLE_STATES:
            print(f"[{timestamp()}] Phone disappeared before step {name}", flush=True)
            return
        run_command(serial, name, command, directory)
    print(f"[{timestamp()}] Done", flush=True)


def poll(captured, reported):
    """Handle one polling round; both sets are updated in place."""
    devices = list_devices()
    for serial, state in devices.items():
        if (serial, state) not in reported:
            print(f"[{timestamp()}] adb sees {serial}: {state}", flush=True)
            reported.add((serial, state))
            if state == "unauthorized":
                print("  USB debugging is on, but this Mac is not authorized", flush=True)
        if state in READABLE_STATES and serial not in captured:
            capture(serial)
            captured.add(serial)
    captured.intersection_update(devices)
    reported.intersection_update(devices.items())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seconds", type=float, help="stop after this many seconds")
    args = parser.parse_args()
    if shutil.which("adb") is None:
        raise SystemExit("adb not found. Install it with: brew install --cask android-platform-tools")

    print("Waiting for the phone in adb (Ctrl+C stops)", flush=True)
    captured, reported = set(), set()
    started = time.monotonic()
    try:
        while args.seconds is None or time.monotonic() - started < args.seconds:
            poll(captured, reported)
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
