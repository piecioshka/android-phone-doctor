<div align="center">

<img src="./build/icon.svg" alt="Android Phone Doctor icon" width="160" height="160">

# Android Phone Doctor 🩺

**Save your photos from an Android phone that keeps restarting.**

Plug the phone into your Mac and the app copies your pictures every time the phone comes back, picking up exactly where it stopped.

<!-- prettier-ignore-start -->
[![github-ci](https://github.com/piecioshka/android-phone-doctor/actions/workflows/ci.yml/badge.svg)](https://github.com/piecioshka/android-phone-doctor/actions/workflows/ci.yml)
[![release](https://github.com/piecioshka/android-phone-doctor/actions/workflows/release.yml/badge.svg)](https://github.com/piecioshka/android-phone-doctor/actions/workflows/release.yml)
![version](https://img.shields.io/badge/version-1.0.0-orange.svg)
[![Platforms](https://img.shields.io/badge/platforms-macOS-lightgrey?logo=apple)](#requirements-)
[![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
![unofficial](https://img.shields.io/badge/not%20affiliated%20with-Google-555555.svg)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](https://piecioshka.mit-license.org)
<!-- prettier-ignore-end -->

</div>

![Android Phone Doctor: save your photos between the crashes](docs/banner.png)

## Why Android Phone Doctor? 💡

**Your phone keeps restarting and your photos are still on it.** The screen goes black after a few seconds, you cannot unlock it long enough to do anything, and every repair shop starts with "we may have to wipe it".

Android Phone Doctor turns those few seconds into a backup. It also tells you in one sentence what the USB-C port really sees, so you know what you are dealing with before you pay for a repair.

## How it works 🔍

1. **Plug in the phone** with a USB-C cable. No setup on the phone and no USB debugging.
2. **Turn on Rescue mode** in the Photos and files tab. The app waits in the menu bar, even with the window closed.
3. **Let it loop.** Each time the phone comes up, more photos land on your Mac, and files already copied are skipped.

## Features ✨

<!-- prettier-ignore-start -->
- 🔁 Keeps copying photos across restarts _(the copy carries on each time the phone reconnects)_
- 🧩 Resumes without duplicates _(files already copied are skipped, so a loop never fills your disk)_
- 📁 Photos, downloads and chat pictures by default _(DCIM, Pictures, Download, WhatsApp and Messenger, where the phone has them)_
- 📊 Progress you can read _(percent done, the size of what is already on your Mac and the disk space left)_
- 🩺 One-sentence verdict _(for example "dropped 5 times, median uptime 48 s", based on what the port really shows)_
- 🔎 Every value shows its source _(`ioreg`, `USB`, `MTP` or `ADB`, and a missing value says how to get it)_
- 🔌 Works without debugging enabled _(the USB port and file transfer are enough for a first look)_
- 📄 Service report as PDF _(timeline, verdict and phone details to hand to a repair shop)_
- 🕒 Timeline of plug-ins and drops _(30 days of history, recorded in the background from the menu bar)_
- 🔋 Battery, logs and accounts _(extra details when USB debugging is on)_
- 🌍 Polish and English
- 🔒 Nothing leaves your Mac _(no telemetry, no accounts, the phone is never written to, and the app downloads nothing except adb, and only when you ask)_
<!-- prettier-ignore-end -->

## Screenshots 📸

**Pick what to save.** Browse the phone like a folder, preview a picture, and choose where it goes.

![Photos and files tab with a picture preview](docs/screenshots/files.png)

**Watch it land.** Percent done, files skipped because you already have them, and the space left on your disk.

![Photos and files tab while a copy is running](docs/screenshots/copying.png)

**See the pattern.** Every plug-in, drop and uptime period, so "it keeps dying" becomes a fact you can show.

![Timeline tab with USB uptime periods and events](docs/screenshots/timeline.png)

**Get the verdict first.** One card says what is going on and what to do next.

![Overview tab with a restart loop verdict](docs/screenshots/overview.png)

## Requirements 💻

- Apple Silicon Mac
- macOS 26 or newer

## Installation 📦

Download the `*.dmg` from the [latest release](https://github.com/piecioshka/android-phone-doctor/releases/latest), open it and drag **Android Phone Doctor** to Applications.

Android Phone Doctor then lives in the menu bar. Closing the window keeps it running, and the menu bar icon brings it back.

Changed your mind? **Settings** > **Uninstall** asks first, then moves the app together with its history, settings, captures and caches to the Trash, in one dated folder, so you can still put everything back. Your copied photos stay where they are.

### Opening on macOS

The app is not notarized by Apple, so macOS blocks the first launch:

1. Open **Android Phone Doctor** from Applications, then close the warning.
2. Open **System Settings** > **Privacy & Security**, scroll down and click **Open Anyway** next to Android Phone Doctor.
3. Confirm with **Open**.

Or, from the Terminal:

```bash
xattr -dr com.apple.quarantine "/Applications/Android Phone Doctor.app"
```

macOS remembers the choice, so later launches start normally.

## Get more details with adb 🔋

Copying photos does not need adb. The **Battery**, **Logs and crashes** and **Account and apps** tabs do.

1. Open one of those tabs and click **How to install adb**. A window lists the options, so pick what suits you: a one-click download from Google, Homebrew, a manual download or Android Studio. The app finds adb on its own.
2. On the phone, open **Settings** > **About phone** > **Software information** and tap **Build number** 7 times. The exact menu names can differ outside Samsung.
3. Go to **Settings** > **Developer options** and turn on **USB debugging**.
4. Plug the phone in and accept the prompt to trust this Mac. The phone has to stay on long enough for you to tap it.

## Good to know 📝

- This is an early version. The copy has been verified on one Samsung phone so far, so check the copied folder before you wipe or hand in the phone.
- Move (copy and then delete from the phone) is not available in this version. Android Phone Doctor never deletes anything from your phone.
- Only a Samsung phone has been tested. Other Android phones should work.
- Photos need an unlocked phone with the USB mode set to file transfer.
- Battery details and logs need USB debugging turned on in the phone.

## Contributing 🛠️

Building from source, tests, architecture and releases are described in [CONTRIBUTING.md](CONTRIBUTING.md).

## License 📄

[The MIT License](https://piecioshka.mit-license.org) @ 2026
