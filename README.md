# ◉ Super IP Scanner

**Network Intelligence Suite**: Local network (LAN) discovery, device identification, MAC randomization detection, ping testing, and authorized port/service scanning. Desktop application for **Windows, macOS, and Linux**.

## Features

- **IP + MAC scanning** (always enabled), with optional **Hostname · Vendor · Device Type · Operating System · Status** identification.
- **Fast discovery:** ARP-first approach — ARP nudges across the entire subnet combined with short TCP probes. The ARP table is read at 250/650/1100 ms intervals; ping requests are sent only to **discovered** devices. Enrichment (hostname, vendor, fingerprinting) starts in parallel as soon as a device is discovered. Typical /24 network scan: **~1–1.5 seconds**.
- **Hostname resolution:** DNS PTR, NetBIOS (NBSTAT), mDNS (Apple/Android/Avahi), and UPnP/SSDP.
- **Vendor identification:** Embedded IEEE OUI database (MA-L/MA-M/MA-S).
- **MAC randomization detection:** Unicast addresses with the U/L bit set to 1 are identified as *Random MAC* in the *Vendor* column. Virtualization prefixes such as QEMU, Docker, and VirtualBox are identified separately.
- **Device type and operating system detection:** Heuristic identification based on TTL, UPnP, open ports, hostname, and vendor information, including confidence levels and explanations.
- **Double-click any device:** Opens a device overview featuring a **Ping Test** (live graph, packet loss, jitter) and **Port & Service Scanner** (banners, HTTP headers, TLS certificates, and expired certificate warnings).
- **16 languages, switchable at runtime** via the language selector in the top bar: English, German, French, Spanish, Italian, Portuguese, Brazilian Portuguese, Dutch, Polish, Russian, Turkish, Arabic, Persian, Chinese, Japanese, and Korean. The interface automatically switches to right-to-left (RTL) layout for Arabic and Persian. The system language is selected on first launch.
- **Export options:** Excel (.xlsx), PDF reports, HTML reports, CSV, and JSON. Includes branded report templates, a "Saved" notification after export, a "Show in Folder" button, and search, filtering, and sorting capabilities.
- **Dark and light themes:** Switchable via the top-bar button. Follows the system theme on first launch.
- **Consistent application icon:** The sonar logo is used throughout the application (window, taskbar, and installer). To regenerate icons, run: `npm run icons -w apps/desktop` (source: `build/icon.svg`).
- **Legal safeguards:** See [docs/LEGAL.md](https://github.com/MrPihlis/super-ip-scanner/blob/main/docs/LEGAL.md).

## Architecture

```text
packages/engine   Node.js scanning engine (TypeScript) + HTTP/SSE API bound exclusively to 127.0.0.1
apps/web          React interface (runs inside the Electron window)
apps/desktop      Electron shell: launches the engine internally → Windows / macOS / Linux
```

Translations: `apps/web/src/i18n/locales/`. `en.ts` is the primary dictionary; all other languages are bound to the `Dict` type, and missing keys cause build-time errors. To add a new language, create a new file and register it in `LANGS` inside `i18n/index.tsx`.

## Getting Started

**Requirements:** Node.js 18+.

```bash
npm install
npm start              # Build and launch the desktop application
npm run dev             # Development: Vite HMR (http://localhost:5173) + engine
npm run dist            # Build installer for the current OS → release/
npm run dist:win        # Windows 10/11 x64 single-file installer → release/Super-IP-Scanner-Setup-<version>-x64.exe
npm run dist:mac        # macOS installer
npm run dist:linux      # Linux installer
```

### Windows Installer

`apps/desktop/scripts/build-win.cjs` prepares a lightweight x64 application directory (including only the Chromium resources for the 16 supported languages, without the WebGPU compiler), applies the sonar icon and version information to the executable, and then builds the C#/WPF installer using Windows' built-in .NET Framework compiler.

The installation process includes:

- Language selection (16 languages).
- Install / Run without installing.
- Desktop shortcuts.
- Initial theme selection (System / Dark / Light).

The application installs per-user under `%LOCALAPPDATA%\Programs`, requires no administrator privileges, and can be uninstalled through Windows Settings.

Installer translations are located in `apps/desktop/setup/strings.cjs`.

**Note:** Unsigned executables may trigger Windows SmartScreen warnings. A code-signing certificate is required for signed distribution.

> If npm 11 does not execute installation scripts and the Electron binary is not downloaded, run the following command once:
>
> `node node_modules/electron/install.js`

### Data Storage

Application data is stored in `~/.super-ip-scanner/`, including consent records and the `audit.jsonl` audit log.

## License

This project is licensed under the **MIT License**. See the [LICENSE](https://github.com/MrPihlis/super-ip-scanner/blob/main/LICENSE) file for details.

You are free to use, modify, and distribute this software, provided that the original copyright and license notices are preserved.

© 2026 Mehmet PIHLIS
