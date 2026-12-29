# Super IP Scanner — Kullanım Koşulları ve Yasal Uyum

> **Önemli:** Bu belge ve uygulamadaki güvenlik önlemleri, yasal riskleri azaltmak için hazırlanmış
> teknik ve idari tedbirlerdir; **hukuki danışmanlık değildir**. Ürünü ticari olarak dağıtmadan önce
> metni bilişim hukuku alanında uzman bir avukata inceletin.

## 1. Amaç
Super IP Scanner, ağ yöneticilerinin ve kullanıcıların **kendi yerel ağlarındaki** cihazları envanterlemesi
ve sorun gidermesi için geliştirilmiş bir araçtır.

## 2. İlgili mevzuat (özet)
| Yargı alanı | Düzenleme | Risk |
|---|---|---|
| Türkiye | 5237 s. TCK m.243 (bilişim sistemine girme), m.244 (sistemi engelleme/bozma), m.245/A (yasak cihaz/programlar) | İzinsiz erişim ve bu amaçla kullanılan araçlar |
| Türkiye | 6698 s. KVKK | MAC adresi/cihaz adı kişisel veri sayılabilir |
| AB | 2013/40/EU Direktifi, GDPR | İzinsiz erişim, kişisel veri |
| ABD | Computer Fraud and Abuse Act (18 U.S.C. §1030) | "Authorization" olmadan erişim |
| BK | Computer Misuse Act 1990 | İzinsiz erişim |

Port taraması birçok ülkede tek başına açıkça suç olarak tanımlanmasa da, **izinsiz** yapılan tarama;
kurum politikalarının ihlali, sözleşme ihlali (ör. ISS kullanım koşulları) ya da bir saldırının hazırlık
aşaması olarak değerlendirilebilir. Bu yüzden ürün **"varsayılan olarak güvenli"** tasarlanmıştır.

## 3. Koda gömülü teknik önlemler

| Önlem | Nerede |
|---|---|
| Yalnızca özel adresler (RFC 1918 + link-local + loopback); genel IP'ler reddedilir | `packages/engine/src/net/ip.ts` → `parseTargets`, `isPrivateIPv4` |
| Keşif en fazla 4096 adres (/20) | `MAX_SCAN_HOSTS` |
| Port taraması yalnızca bu cihazın **doğrudan bağlı olduğu alt ağlarda** | `legal.ts` → `assertLocalTarget` |
| İlk açılışta Kullanım Koşulları kabulü (sürümlü; metin değişince tekrar sorulur) | `legal.ts` → `TERMS_VERSION` |
| Her port taramasından önce **hedefe özel yetki beyanı**, 60 dk geçerli. Beyan, kullanıcının okuduğu dildeki metniyle **birebir** ve dil koduyla birlikte kaydedilir (16 dil) | `legal.ts` → `grantConsent` / `checkConsent` |
| Tam (65.535 port) tarama için ek onay | `server.ts` → `confirmFull` |
| Aynı anda yalnızca **bir** port taraması, tek hedef | `server.ts` → `activePortScan` |
| Hız sınırı: en fazla 256 eşzamanlı bağlantı, ~2000 deneme/sn; zaman aşımı hedefin ping süresine göre uyarlanır | `portscan.ts` → `PORTSCAN_MAX_CONCURRENCY`, `PORTSCAN_MAX_RATE` |
| Yalnızca işletim sisteminin standart `connect()` çağrısı — SYN/stealth/fragman/sahte kaynak **yok** | `net/tcp.ts` |
| Servis tespiti müdahalesiz: kendiliğinden gelen karşılama, tek `GET /`, TLS sertifikası. Parola denemesi, istismar, zafiyet taraması **yok** | `services.ts` |
| Yan etkili portlara (9100–9107 raw-print, 515, 631) **tek bayt bile gönderilmez** | `services.ts` → `NEVER_SEND` |
| Yerel, ekleme yapılabilir **denetim kaydı** (kim, ne zaman, hangi hedef, hangi beyan) | `~/.super-ip-scanner/audit.jsonl` |
| Telemetri yok; tüm veriler cihazda kalır | — |
| Engine yalnızca `127.0.0.1`'e bağlanır (ağdan erişilemez); her açılışta rastgele erişim anahtarı + DNS-rebinding koruması | `server.ts` |

## 4. Kullanıcı yükümlülükleri
1. Uygulamayı yalnızca sahibi olduğunuz ya da yöneticisinden açık (tercihen yazılı) izin aldığınız ağlarda kullanın.
2. Kurumsal ağlarda tarama öncesi BT/güvenlik ekibini bilgilendirin; IDS/IPS alarmları oluşabilir.
3. Elde edilen verileri (MAC, cihaz adları) yalnızca ağ yönetimi amacıyla işleyin, üçüncü kişilerle paylaşmayın.
4. Denetim kaydını silmeyin; olası bir uyuşmazlıkta iyi niyetinizi gösteren kayıttır.

## 5. Sorumluluk reddi
Yazılım "olduğu gibi" sunulur. Kullanıcının mevzuata aykırı kullanımından doğan sorumluluk kullanıcıya aittir.

## 6. Dağıtım notları
- Uygulama yalnızca masaüstü içindir (Windows / macOS / Linux). Kurulum paketlerini kod imzasıyla (Authenticode / Apple notarization) dağıtın.
- **Gizlilik politikası:** "Veri toplanmaz / cihazdan çıkmaz" beyanı yeterlidir (telemetri eklenirse güncellenmelidir).
