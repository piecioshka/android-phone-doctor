<p align="center">
  <img src="build/icon.svg" alt="Android Phone Doctor icon" width="128" height="128">
</p>

# Android Phone Doctor 🩺

Your Android phone keeps restarting, the screen stays black, and the photos on it might be gone for good. Plug it into your Mac, and Android Phone Doctor tells you in one sentence what the USB-C port actually sees, while it copies your pictures off the phone every time it comes back for a few seconds.

<p align="center">
  <img src="docs/screenshot-overview.png" alt="Overview tab with a restart loop verdict" width="860">
</p>

## Features ✨

<!-- prettier-ignore-start -->
- 🔁 Keeps copying photos across restarts _(the copy carries on each time the phone reconnects)_
- 🧩 Resumes without duplicates _(files already copied are skipped, so a loop never fills your disk)_
- 🩺 One-sentence verdict _(for example "dropped 5 times, median uptime 48 s", based on what the port really shows)_
- 🔎 Every value shows its source _(`ioreg`, `USB`, `MTP` or `ADB`, and a missing value says how to get it)_
- 🔌 Works without debugging enabled _(the USB port and file transfer are enough for a first look)_
- 📄 Service report as PDF _(timeline, verdict and phone details to hand to a repair shop)_
- 🕒 Timeline of plug-ins and drops _(30 days of history, recorded in the background from the menu bar)_
- 🔋 Battery, logs and accounts _(extra details when USB debugging is on)_
- 🌍 Polish and English
- 🔒 Nothing leaves your Mac _(no telemetry, no accounts, the phone is never written to, and the app downloads nothing except adb, and only when you ask)_
<!-- prettier-ignore-end -->

<p align="center">
  <img src="docs/screenshot-files.png" alt="Photos and files tab with a picture preview" width="860">
</p>

## Download 📥

Get the latest DMG from [Releases](https://github.com/piecioshka/android-phone-doctor/releases/latest) and drag **Android Phone Doctor** to Applications.

The app is signed for free, not notarized, so macOS blocks the first launch:

1. Open **Android Phone Doctor** from Applications. macOS shows a warning, close it.
2. Open **System Settings** > **Privacy & Security**.
3. Scroll down to the message about Android Phone Doctor and click **Open Anyway**.
4. Confirm with your password and open the app again.

Android Phone Doctor then lives in the menu bar. Closing the window keeps it running, and the menu bar icon brings it back.

## Compatibility 💻

- Apple Silicon Macs only
- macOS 26 or newer

## Good to know 💡

- This is an early version. The copy feature has not been verified on a real phone yet, so copy your most important photos twice if you can.
- Move (copy and then delete from the phone) is not available in this version. Android Phone Doctor never deletes anything from your phone.
- Only a Samsung phone has been tested. Other Android phones should work.
- Photos need an unlocked phone with the USB mode set to file transfer.
- Battery details and logs need USB debugging turned on in the phone.

## Contributing 🛠️

Developer setup, scripts, architecture and release steps are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License 📜

[MIT](LICENSE)
