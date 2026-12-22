<p align="center"><img src="web/public/muse-connect-logo.svg" alt="Logo Muse Connect" width="120" /></p>

<h1 align="center">Muse Connect</h1>

<p align="center">Gateway self-hosted buat nyambungin Muse ke WhatsApp, Telegram, web, dan API kompatibel OpenAI &amp; Anthropic.</p>

<p align="center">
<a href="README.md">Bahasa Indonesia</a> | <a href="README.en.md">English</a>
</p>

<p align="center">Dikelola oleh <strong>Andika Putra Dev</strong> | <a href="https://andikadev.com">andikadev.com</a> | <a href="https://wa.me/6287730139582">WhatsApp +62 877-3013-9582</a></p>

<p align="center">
<img alt="Versi 0.15.0" src="https://img.shields.io/badge/Versi-0.15.0-0A0A0B.svg?style=flat-square" />
<img alt="Lisensi MIT" src="https://img.shields.io/badge/License-MIT-0A0A0B.svg?style=flat-square" />
<img alt="Python 3.11+" src="https://img.shields.io/badge/Python-3.11%2B-0A0A0B.svg?style=flat-square" />
<img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-D9B563.svg?style=flat-square" />
</p>

> [!WARNING]
> Muse Connect ini bukan produk resmi Meta atau Muse, dan nggak ada afiliasinya sama Meta. Jalurnya nggak resmi, jadi sewaktu-waktu bisa berhenti jalan kalau protokolnya berubah. Pakai akun kamu sendiri aja ya, buat pemakaian pribadi, dan risikonya kamu tanggung sendiri.

## Jadi ini sebenarnya apa?

Muse Connect jalan sebagai satu layanan lokal yang ngubungin akun Muse yang sudah login ke beberapa tempat lain:

<p align="center"><img src="assets/readme/alur.svg" alt="Alur Muse Connect: akun Muse ke Muse Connect, lalu ke WhatsApp, Telegram, web, API, dan ACP" width="860" /></p>

Intinya Muse Connect itu jembatan biar Muse bisa diakses dari luar aplikasi Muse. Yang jawab tetap Muse dari akun kamu sendiri, Muse Connect cuma meneruskan pesannya:

- **WhatsApp** lewat nomor bisnis resmi WhatsApp Cloud API, pesannya masuk lewat webhook. Kalau mau masuk grup atau pakai nomor sendiri, pakai bot WhatsApp kamu sendiri, bot itu yang memanggil API Muse Connect. Muse Connect sendiri tidak login ke nomor WA pribadi kamu.
- **Telegram** lewat bot Telegram kamu sendiri. Orang chat botnya, yang jawab Muse.
- **Discord, Slack, LINE, Feishu/Lark, DingTalk, WeCom, Matrix, dan QQ** sama polanya, lewat bot resmi masing-masing platform.
- **Web** ada konsol dan chat web sendiri.
- **API** buat aplikasi lain yang mau memanggil Muse seperti memanggil API OpenAI atau Anthropic, contohnya bot buatan sendiri atau aplikasi yang sudah mendukung API OpenAI.

## Tampilannya kayak apa?

Konsolnya mengikuti desain andikadev.com: bingkai halaman di atas latar gradasi zinc, navigasi pill kaca di bagian atas, judul halaman dua nada di tengah, kartu status gelap di beranda, kartu membulat besar, dan footer besar dengan jam WIB. Mode terang, gelap, dan sistem tersedia, dengan delapan pilihan aksen dan oranye sebagai bawaan. Di HP ada bilah navigasi bawah dan menu layar penuh. Gambar di bawah diambil dari mode mock ya, bukan akun asli: beranda di desktop (mode terang) dan di HP (mode gelap).

<p align="center">
<img src="assets/readme/konsol-desktop.png" alt="Konsol Muse Connect di desktop" width="640" />
<img src="assets/readme/konsol-hp.png" alt="Konsol Muse Connect di HP" width="220" />
</p>

Konsol web-nya buat login akun Muse, ngatur alokasi akun, lihat aktivitas dan persetujuan, ngelola kanal, akses API, ngatur proksi, sampai update layanan. Bahasa bawaan konsol dan sistemnya Bahasa Indonesia. Kalau mau Inggris, tinggal pencet tombol `ID | EN` di bilah atas atau di layar masuk.

Yang perlu diingat, ini bukan API resmi Muse, bukan layanan publik buat banyak orang, dan bukan pengganti keamanan akun. Token admin, cookie sesi, database, dan backup sesi itu anggap aja kayak kredensial login. Jaga baik-baik.

## Fiturnya apa aja?

- Bisa banyak akun Muse, alokasinya bisa diatur per kanal atau per kunci API.
- Konsol web Bahasa Indonesia dan Inggris bergaya andikadev, mode terang, gelap, dan sistem, delapan tema aksen dengan oranye sebagai bawaan, palet perintah Cmd atau Ctrl+K, dan checklist kesiapan sistem di beranda.
- Chat web dan grup multi-Muse pakai mention `@`, relay berurutan, mode paralel, banyak putaran, plus ringkasan moderator.
- 11 platform chat: QQ OneBot v11, QQ Bot resmi, Telegram, Feishu/Lark, DingTalk, Discord, WeCom, Slack, Matrix, WhatsApp, dan LINE.
- API kompatibel OpenAI Chat Completions dan Responses, API kompatibel Anthropic Messages, sesi logis, upload file teks, dan alat yang dijalankan klien.
- Jembatan ACP v1 buat IDE yang mendukung, termasuk koneksi lokal dan Docker jarak jauh.
- Media, transkripsi suara, dan text-to-speech dari beberapa penyedia.
- Persetujuan, aktivitas, push proaktif, pencarian info, dan ekspor log yang sudah disamarkan.
- Persetujuan otomatis ala muse-auto-approve, langsung dari server tanpa tab muse.ai terbuka: mode YOLO menyetujui semua kartu, atau aturan tepercaya per situs, aksi, dan chat di Pengaturan > Muse (kosong = mati). Kartu checkout dan pembelian tidak pernah disetujui otomatis.
- Proksi keluar per layanan, plus mode `PROXY_ONLY` buat ngeblokir permintaan keluar yang nggak lewat proksi valid.
- Update online dari konsol kalau overlay updater kamu aktifkan, lengkap sama backup sebelum ganti versi.

Tiap kanal tetap tergantung kredensial, izin platform, dan kondisi layanan upstream-nya masing-masing ya.

### Persetujuan otomatis

Kartu persetujuan dari Muse biasanya harus diklik manual, dan itu bisa menghambat tugas yang berjalan lama atau terjadwal. Di Muse Connect, kartu tersebut bisa disetujui langsung dari server berdasarkan aturan tepercaya yang kamu tentukan sendiri, tanpa perlu membuka tab muse.ai.

Aturannya diisi di konsol pada Pengaturan > Muse, atau lewat variabel `MUSE_AUTO_APPROVE_TRUSTED_SITES`, `MUSE_AUTO_APPROVE_TRUSTED_ACTIONS`, dan `MUSE_AUTO_APPROVE_TRUSTED_CHATS`. Aturan bisa dibatasi per situs, per aksi, atau per chat. Secara bawaan aturannya kosong, jadi fitur ini mati sampai kamu mengisinya. Kartu yang cocok dengan aturan akan disetujui otomatis dan tercatat di aktivitas, sedangkan kartu yang tidak cocok tetap menunggu persetujuan manual seperti biasa.

Satu pengecualian yang selalu berlaku: kartu checkout dan pembelian tidak pernah disetujui otomatis, termasuk saat mode YOLO aktif. Mode YOLO sendiri menyetujui semua kartu lain, jadi gunakan hanya kalau kamu memang paham risikonya.

## Butuh apa aja?

Pilih salah satu cara jalaninnya:

- Docker dan Docker Compose v2, atau
- Python 3.11+, Node.js 22+, `uv`, dan Chrome atau Edge buat login browser lokal.

Kamu juga butuh akun Muse kamu sendiri. Kalau konsol atau webhook mau dibuka ke internet, siapin domain dan HTTPS.

## Mulai cepat pakai Docker

Clone repo rilis yang saat ini masih memakai nama lama untuk fungsi pembaruan. Identitas pemilik dan dukungan resmi tetap Andika Putra Dev di [andikadev.com](https://andikadev.com), lihat bagian Pemilik, dukungan, dan kontak di bawah:

```bash
git clone https://github.com/andikaputradev/muse-connect.git
cd muse-connect
cp .env.example .env
```

Ganti `ADMIN_TOKEN` di `.env` pakai token acak yang kuat. Bahasa bawaannya sudah Indonesia kok:

```dotenv
MUSE_CONNECT_LANGUAGE=id
```

Build dan jalanin dari source lokal:

```bash
docker compose up -d --build
```

Terus buka `http://127.0.0.1:8080/cookie`, masuk pakai token admin, lalu sambungin akun Muse kamu. Buat transkode suara/video pakai FFmpeg, atur `INSTALL_FFMPEG=true` sebelum build, atau pakai tag image `-ffmpeg` kalau image Muse Connect sudah diterbitkan.

Di Linux ada juga skrip instalasi lokal setelah repo di-clone:

```bash
bash install.sh --dir /opt/muse-connect --port 8080 --yes
```

Jangan jalanin skrip instalasi dari URL yang belum kamu periksa ya. Clone dulu baru jalanin skrip lokal itu lebih aman dan gampang diaudit.

## Jalanin dari source

```bash
(cd web && npm ci && npm run build)
uv run --locked muse-connect run --host 127.0.0.1
```

Perintah lama `muse2gate` masih ada sebagai alias kompatibilitas, biar skrip lama tetap jalan. Buat ngoprek tanpa akun Muse asli, pakai mode mock:

```bash
(cd web && npm ci && npm run build)
uv run --locked muse-connect run --mock --host 127.0.0.1 --port 8080
```

Di Windows, `start-browser.cmd` bakal build konsolnya lalu jalanin layanan lokal.

## Konfigurasi

Semua contoh variabelnya ada di [`.env.example`](.env.example). Yang paling penting:

| Variabel | Buat apa |
| --- | --- |
| `ADMIN_TOKEN` | Token masuk konsol dan API manajemen. Wajib kuat kalau layanannya bisa diakses dari jaringan lain. |
| `MUSE_CONNECT_LANGUAGE` | Bahasa default sistem, `id` atau `en`. Nama lama `MUSE2GATE_LANGUAGE` masih dibaca sebagai alias. |
| `API_KEYS` | Kunci klien buat API `/v1`, pisahin pakai koma, spasi, atau baris baru. |
| `MUSE_CONNECT_HOST` / `MUSE_CONNECT_PORT` | Alamat dan port backend. Namanya masih yang lama biar kompatibel. |
| `MUSE_CONNECT_DATA_DIR` | Folder data, database, dan sesi. Default-nya `./data`. |
| `MUSE_BROWSER_LOGIN` | Mode login browser: `auto`, `cdp`, `embedded`, `chrome`, `edge`, `docker`, atau `off`. |
| `PROXY_ENABLED` / `PROXY_ONLY` | Nyalain proksi keluar dan blokir permintaan keluar tanpa proksi valid. |
| `UPDATE_CHECK_REPO` | Repo rilis buat cek update, default-nya `andikaputradev/muse-connect`. Repo dan image `ghcr.io/andikaputradev/muse-connect` perlu dibuat dan diterbitkan dari akun andikaputradev; sampai itu dilakukan, update online dan pull image baru belum berfungsi. |

Jangan commit `.env`, cookie, token, database sesi, atau backup sesi. File-file itu setara kredensial login.

## Pakai API-nya

Base URL kompatibel OpenAI ada di `http://127.0.0.1:8080/v1`. Base URL kompatibel Anthropic di `http://127.0.0.1:8080` dengan endpoint Messages di bawah `/v1`. Model yang tersedia antara lain `muse-side`, `muse-main`, dan `muse-ephemeral`.

```bash
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Accept-Language: id-ID" \
  -d '{"model":"muse-side","messages":[{"role":"user","content":"Halo"}]}'
```

Bahasa pesan error API ngikutin `X-Muse-Connect-Language` (header lama `X-Muse2Gate-Language` masih diterima), terus `Accept-Language`, terus bahasa sistem. Kode error, tipe error, parameter, dan ID model nggak berubah gara-gara bahasa. Panduan lengkapnya ada di [`docs/API.md`](docs/API.md) dan [`docs/API.en.md`](docs/API.en.md).

## Bahasa dan tampilan

- Bahasa default sistem dan konsol itu Indonesia.
- Tombol bahasa `ID | EN` ada sebelum dan sesudah login. Pilihan browser disimpan di `localStorage` pakai kunci `muse_connect_language`, dan kunci lama `muse2gate_language` masih dibaca sebagai fallback.
- Ganti bahasa bakal muat ulang halaman, biar label navigasi, pengaturan, toast, validasi, format tanggal, dan format angka tetap konsisten. Draft chat dan perubahan pengaturan yang belum disimpan bisa hilang pas ganti bahasa, jadi simpan dulu ya.
- Bahasa sistem buat bot, kanal, CLI, dan permintaan tanpa header bisa diatur pakai `MUSE_CONNECT_LANGUAGE` atau pengaturan runtime `general.language`.
- Tampilannya mengikuti andikadev: latar `#FAFAFA` dan `#09090B`, aksen oranye `#F97316` sampai `#FB923C`, tombol utama pill dengan gradasi oranye dan bayangan lembut, serta navigasi pill kaca. Logo huruf M dua nada putih dan oranye di atas hitam pekat. Font UI-nya Inter, teks teknisnya JetBrains Mono.

## Keamanan, jangan disepelein

- Jalanin sebagai layanan pribadi aja. Jangan buka konsol ke internet tanpa `ADMIN_TOKEN` yang kuat dan HTTPS/WSS.
- Cookie sesi Muse itu setara kredensial login. Jangan bagi-bagi cookie, database `data/`, profil browser, atau backup sesi.
- Batasi akses jaringan ke konsol, webhook, ACP jarak jauh, dan socket Docker updater.
- Periksa izin bot dan kanal. Token platform chat juga rahasia.
- Pakai proksi keluar yang tepercaya kalau memang perlu. Nyalain `PROXY_ONLY=true` cuma setelah rute proksinya kamu tes.
- Token yang pernah ketempel di chat, log, issue, atau tempat publik, langsung putar aja.

## Backup, restore, dan update

Backup folder data secara utuh pas layanan lagi berhenti, terutama database SQLite dan folder sesi Muse CLI di dalamnya. Simpan backup-nya terenkripsi di tempat private. Buat restore, berhentiin layanan, balikin folder data ke lokasi yang sama, periksa izin file-nya, jalanin lagi, terus cek akunnya di konsol.

Update dari source:

```bash
git pull
docker compose up -d --build
```

Overlay `docker-compose.updater.yml` ngaktifin update satu klik dari konsol lewat Watchtower. Overlay itu ngasih kontainer updater akses ke socket Docker, jadi aktifin cuma kalau kamu paham risikonya dan `UPDATE_WEBHOOK_SECRET` sudah diisi token acak yang kuat. Simpan backup data dan image/tag sebelumnya, biar rollback tinggal balikin tag terus jalanin ulang Compose.

## Kalau ada masalah

- **Login browser gagal:** cek mode `MUSE_BROWSER_LOGIN`, Chrome/Edge atau kontainer `muse-browser` ada nggak, dan akses jarak jauhnya butuh HTTPS atau nggak.
- **Akun terputus:** login ulang akunnya dari konsol. Jangan hapus folder data sebelum backup dibuat.
- **API 401/403:** cek `API_KEYS`, header `Authorization` atau `x-api-key`, dan alokasi akun buat kunci itu.
- **Proksi gagal:** tes URL proksinya, cek `NO_PROXY`, dan matiin sementara `PROXY_ONLY` cuma di lingkungan lokal buat bedain masalah rute sama masalah upstream.
- **Port sudah dipakai:** ganti `MUSE_CONNECT_HOST_PORT` buat Docker atau `--port` buat CLI.
- **Lihat log:** pakai `docker compose logs -f muse-connect`. Samarkan token, cookie, dan kunci sebelum log-nya kamu bagi ke siapa pun.

## Buat yang mau ngoprek

Struktur utamanya:

```text
src/muse_connect/   backend Python, kanal, API, ACP, i18n
web/                konsol React, Vite, TypeScript
tests/              tes backend
docs/               panduan API dan catatan desain
```

Package internal Python-nya masih bernama `muse_connect` dan path data lama dipertahankan, biar sesi dan database yang sudah ada tetap kebaca. Nama tampilan dan CLI utamanya Muse Connect, pemilik dan dukungannya Andika Putra Dev di andikadev.com, repo GitHub-nya `andikaputradev/muse-connect` dan image container-nya `ghcr.io/andikaputradev/muse-connect`. Keduanya perlu dibuat dan diterbitkan dari akun andikaputradev; sampai itu dilakukan, update online dan pull image baru belum berfungsi, jadi pasang dari salinan lokal atau build lokal.

```bash
uv run --locked pytest
uv run --locked ruff check src tests
(cd web && npm test && npm run typecheck && npm run build)
```

Kalau mau bantu terjemahan, jaga paritas kunci dan placeholder Bahasa Indonesia dan Inggrisnya ya. Jangan terjemahin ID model, nama perintah protokol, nama izin platform, atau identifier teknis. Alias perintah lama boleh dipertahankan cuma buat kompatibilitas masukan.

## Pemilik, dukungan, dan kontak

Muse Connect dikelola oleh **Wahyu Andika Putra** melalui **Andika Putra Dev**. Identitas pemilik dan dukungan resmi adalah [andikadev.com](https://andikadev.com).

- **WhatsApp:** [+62 877-3013-9582](https://wa.me/6287730139582)
- **Email:** [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com)
- **Situs resmi:** [https://andikadev.com](https://andikadev.com)
- **GitHub:** [github.com/andikaputradev](https://github.com/andikaputradev)
- **LinkedIn:** [linkedin.com/in/wahyu-andika-putra](https://linkedin.com/in/wahyu-andika-putra)
- **Telegram:** [t.me/andikaputradev](https://t.me/andikaputradev)
- **Instagram:** [instagram.com/andikaputradev](https://instagram.com/andikaputradev)
- **TikTok:** [tiktok.com/@andikaputradev](https://tiktok.com/@andikaputradev)
- **Facebook:** [facebook.com/andikaputradev](https://facebook.com/andikaputradev)
- **X:** [x.com/andikaputradev](https://x.com/andikaputradev)
- **Lokasi:** Wonosobo dan Semarang, Jawa Tengah, Indonesia

Repo resmi `andikaputradev/muse-connect` dan image `ghcr.io/andikaputradev/muse-connect` perlu dibuat dan diterbitkan dari akun andikaputradev. Sampai itu dilakukan, update online dan pull image baru belum berfungsi.

---

<sub>Atribusi upstream, terpisah dari identitas pemilik dan dukungan saat ini di atas: berbasis [MuseConnect](https://github.com/znc15/MuseConnect) oleh znc15 dan kontributornya; lihat [LICENSE](LICENSE) dan [`web/THIRD_PARTY.md`](web/THIRD_PARTY.md).</sub>
