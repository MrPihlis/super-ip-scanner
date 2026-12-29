# ◉ Super IP Scanner

**Network Intelligence Suite**: yerel ağ (LAN) keşfi, cihaz tanıma, MAC randomizasyon tespiti, ping
ve yetkili port/servis taraması. Masaüstü uygulaması: **Windows, macOS, Linux**.

## Özellikler
- **IP + MAC taraması** (her zaman), istenirse **Host Adı · Marka · Cihaz Tipi · İşletim Sistemi · Durum**
- Hızlı keşif: ARP önce — tüm alt ağa ARP "nudge" + kısa TCP yoklaması, ARP tablosu 250/650/1100 ms'de okunur;
  ping yalnızca **bulunan** cihazlara atılır. Zenginleştirme (isim, marka, parmak izi) cihaz bulunur bulunmaz paralel başlar.
  Tipik /24: **~1–1,5 sn**
- İsimler: DNS PTR, NetBIOS (NBSTAT), mDNS (Apple/Android/Avahi), UPnP/SSDP
- Üretici: gömülü IEEE OUI veritabanı (MA-L/MA-M/MA-S)
- **MAC randomizasyon tespiti:** U/L biti 1 olan unicast adresler *Marka* sütununda "Rastgele MAC" olarak
  gösterilir; QEMU/Docker/VirtualBox gibi sanal önekler ayrıca ayırt edilir
- Cihaz tipi ve işletim sistemi: TTL, UPnP, açık portlar, isim ve üreticiye göre puanlanan tahmin + güven seviyesi + gerekçeler
- Satıra **çift tıklayın**: cihaz özeti + **Ping Testi** (canlı grafik, kayıp, jitter) +
  **Port & Servis Taraması** (banner, HTTP başlığı, TLS sertifikası, süresi dolmuş sertifika uyarısı)
- **16 dil, canlı değiştirilebilir** (üst çubuktaki dil seçici): English, Deutsch, Français, Español, Italiano,
  Português, Português (Brasil), Nederlands, Polski, Русский, Türkçe, العربية, فارسی, 中文, 日本語, 한국어.
  Arapça ve Farsça'da arayüz otomatik sağdan sola döner. İlk açılışta sistem dili seçilir.
- Dışa aktarma: Excel (.xlsx), PDF raporu, HTML raporu, CSV ve JSON — markalı rapor şablonu, kayıttan sonra
  "kaydedildi" bildirimi ve "Klasörde göster" düğmesi; arama, filtre, sıralama
- Karanlık ve aydınlık tema (üst çubuktaki düğme; ilk açılışta sistem temasını izler)
- Uygulama simgesi her yerde sonar logosu (pencere, görev çubuğu, kurulum). Simgeleri yeniden üretmek için:
  `npm run icons -w apps/desktop` (build/icon.svg kaynağından)
- Yasal güvenceler: bkz. [docs/LEGAL.md](docs/LEGAL.md)

## Mimari
```
packages/engine   Node.js tarama motoru (TypeScript) + yalnızca 127.0.0.1'de HTTP/SSE API
apps/web          React arayüzü (Electron penceresinde çalışır)
apps/desktop      Electron kabuğu: motoru içinde başlatır → Windows / macOS / Linux
```
Çeviriler: `apps/web/src/i18n/locales/`. `en.ts` ana sözlüktür; diğer diller `Dict` tipine bağlıdır,
eksik anahtar derleme hatası verir. Yeni dil eklemek için bir dosya ekleyip `i18n/index.tsx` içindeki `LANGS`'a kaydedin.

## Başlangıç
Gereksinim: Node.js 18+.

```powershell
npm install
npm start              # derler ve masaüstü uygulamasını açar
npm run dev            # geliştirme: Vite HMR (http://localhost:5173) + engine
npm run dist           # bu işletim sistemi için kurulum paketi → release/
npm run dist:win       # Windows 10/11 x64 tek dosya kurulum → release/Super-IP-Scanner-Setup-<sürüm>-x64.exe
npm run dist:mac       # / dist:linux (electron-builder)
```

### Windows kurulumu
`apps/desktop/scripts/build-win.cjs` hafif bir x64 uygulama klasörü hazırlar (yalnızca 16 dilin Chromium
paketleri, WebGPU derleyicisi yok), exe'ye sonar simgesi ve sürüm bilgisi basar, ardından
`apps/desktop/setup/` altındaki C#/WPF kurulumunu Windows'un kendi .NET Framework derleyicisiyle
derler. Kurulum: dil seçimi (16 dil) → Yükle / Kurmadan çalıştır → kısayollar + açılış teması
(Sistem/Koyu/Açık). Kullanıcı başına kurar (`%LOCALAPPDATA%\Programs`), yönetici izni istemez;
Windows Ayarları'ndan kaldırılabilir. Kurulum metinleri: `apps/desktop/setup/strings.cjs`.
İmzasız exe'lerde SmartScreen uyarısı çıkar; dağıtım için kod imzalama sertifikası gerekir.

> npm 11 kurulum betiklerini çalıştırmazsa Electron ikilisi inmez; bir kez
> `node node_modules/electron/install.js` çalıştırın.

Veriler: `~/.super-ip-scanner/` (koşul kabulü, `audit.jsonl` denetim kaydı).

## Lisans

Bu proje **MIT Lisansı** ile lisanslanmıştır — ayrıntılar için [LICENSE](LICENSE) dosyasına bakın.
Serbestçe kullanabilir, değiştirebilir ve dağıtabilirsiniz; tek koşul telif ve lisans
bildiriminin korunmasıdır.

© 2026 Mehmet PIHLIS
