<p align="center"><img src="web/public/muse-connect-logo.svg" alt="Logo Muse Connect" width="120" /></p>

<h1 align="center">Muse Connect</h1>

<p align="center">Gateway self-hosted untuk menghubungkan Muse ke WhatsApp, Telegram, web, serta API yang kompatibel dengan OpenAI dan Anthropic.</p>

<p align="center">
<a href="README.md">Bahasa Indonesia</a> | <a href="README.en.md">English</a>
</p>

<p align="center">Dikelola oleh <strong>Andika Putra Dev</strong> | <a href="https://andikadev.com">andikadev.com</a> | <a href="https://wa.me/6287730139582">WhatsApp +62 877-3013-9582</a></p>

<p align="center">
<img alt="Versi 0.15.0" src="https://img.shields.io/badge/Versi-0.15.0-0A0A0B.svg?style=flat-square" />
<img alt="Lisensi MIT" src="https://img.shields.io/badge/License-MIT-0A0A0B.svg?style=flat-square" />
<img alt="Python 3.11+" src="https://img.shields.io/badge/Python-3.11%2B-0A0A0B.svg?style=flat-square" />
<img alt="Docker Compose" src="https://img.shields.io/badge/Docker-Compose-F97316.svg?style=flat-square" />
<a href="https://github.com/andikaputradev/muse-connect/actions/workflows/release.yml"><img alt="Status penerbitan image" src="https://github.com/andikaputradev/muse-connect/actions/workflows/release.yml/badge.svg" /></a>
</p>

> [!WARNING]
> Muse Connect bukan produk resmi Meta atau Muse dan tidak berafiliasi dengan Meta. Jalur yang dipakai tidak resmi, sehingga sewaktu-waktu bisa berhenti berfungsi jika protokolnya berubah. Gunakan hanya akun milik Anda sendiri untuk pemakaian pribadi. Risikonya Anda tanggung sendiri.

## Daftar isi

- [Tentang Muse Connect](#tentang-muse-connect)
- [Tampilan](#tampilan)
- [Fitur](#fitur)
- [Persyaratan](#persyaratan)
- [Instalasi](#instalasi): [image siap pakai](#docker-dengan-image-siap-pakai), [build sendiri](#docker-dengan-build-dari-source), [skrip Linux](#skrip-instalasi-linux), [dari source](#langsung-dari-source), [Windows](#windows)
- [Menghubungkan akun Muse](#menghubungkan-akun-muse)
- [Perintah CLI](#perintah-cli)
- [Kanal pesan](#kanal-pesan)
- [API](#api)
- [ACP untuk IDE](#acp-untuk-ide)
- [Persetujuan otomatis](#persetujuan-otomatis)
- [Konfigurasi](#konfigurasi)
- [Bahasa dan tampilan](#bahasa-dan-tampilan)
- [Keamanan](#keamanan)
- [Backup, restore, dan pembaruan](#backup-restore-dan-pembaruan)
- [Pemecahan masalah](#pemecahan-masalah)
- [Pengembangan](#pengembangan)
- [Pemilik, dukungan, dan kontak](#pemilik-dukungan-dan-kontak)
- [Lisensi dan atribusi](#lisensi-dan-atribusi)

## Tentang Muse Connect

Muse Connect berjalan sebagai satu layanan lokal yang menghubungkan akun Muse yang sudah login ke beberapa tempat lain.

<p align="center"><img src="assets/readme/alur.svg" alt="Alur Muse Connect: akun Muse ke Muse Connect, lalu ke WhatsApp, Telegram, web, API, dan ACP" width="860" /></p>

Singkatnya, Muse Connect adalah jembatan agar Muse bisa diakses dari luar aplikasi Muse. Balasan tetap datang dari Muse di akun Anda sendiri. Muse Connect hanya meneruskan pesannya:

- **WhatsApp** lewat nomor bisnis resmi WhatsApp Cloud API, dengan pesan masuk melalui webhook. Untuk masuk grup atau memakai nomor sendiri, jalankan bot WhatsApp Anda sendiri dan biarkan bot itu memanggil API Muse Connect. Muse Connect tidak login ke nomor WhatsApp pribadi Anda.
- **Telegram** lewat bot Telegram Anda sendiri. Orang mengobrol dengan bot, Muse yang menjawab.
- **Discord, Slack, LINE, Feishu/Lark, DingTalk, WeCom, Matrix, dan QQ** dengan pola yang sama, lewat bot resmi masing-masing platform.
- **Web** dengan konsol dan chat web sendiri.
- **API** untuk aplikasi lain yang ingin memanggil Muse seperti memanggil API OpenAI atau Anthropic, misalnya bot buatan sendiri atau aplikasi yang sudah mendukung API OpenAI.

> [!IMPORTANT]
> Muse Connect bukan API resmi Muse, bukan layanan publik untuk banyak orang, dan bukan pengganti keamanan akun. Perlakukan token admin, cookie sesi, database, dan backup sesi seperti kredensial login.

## Tampilan

Konsol web mengikuti desain andikadev.com: bingkai halaman di atas latar gradasi zinc, navigasi pill kaca di bagian atas, judul halaman dua nada di tengah, kartu status gelap di beranda, kartu bersudut membulat besar, dan footer besar dengan jam WIB. Tersedia mode terang, gelap, dan sistem, serta delapan pilihan aksen dengan oranye sebagai bawaan. Di HP ada bilah navigasi bawah dan menu layar penuh.

Gambar di bawah diambil dari mode mock, bukan akun asli: beranda di desktop (mode terang) dan di HP (mode gelap).

<p align="center">
<img src="assets/readme/konsol-desktop.png" alt="Konsol Muse Connect di desktop" width="640" />
<img src="assets/readme/konsol-hp.png" alt="Konsol Muse Connect di HP" width="220" />
</p>

Konsol web dipakai untuk login akun Muse, mengatur alokasi akun, melihat aktivitas dan persetujuan, mengelola kanal, akses API, mengatur proksi, sampai memperbarui layanan. Bahasa bawaan konsol dan sistem adalah Bahasa Indonesia. Untuk bahasa Inggris, pakai tombol `ID | EN` di layar masuk, atau menu Tampilan di bilah atas (menu di HP) setelah masuk.

## Fitur

| Area | Yang tersedia |
| --- | --- |
| Akun | Banyak akun Muse, dengan alokasi per kanal atau per kunci API. |
| Konsol web | Bahasa Indonesia dan Inggris dengan gaya andikadev.com, mode terang, gelap, dan sistem, delapan tema aksen (oranye sebagai bawaan), palet perintah Cmd atau Ctrl+K, dan checklist kesiapan sistem di beranda. |
| Chat | Chat web dan grup multi-Muse dengan mention `@`, relay berurutan, mode paralel, banyak putaran, serta ringkasan moderator. |
| Kanal pesan | 11 platform chat: QQ OneBot v11, QQ Bot resmi, Telegram, Feishu/Lark, DingTalk, Discord, WeCom, Slack, Matrix, WhatsApp, dan LINE. |
| API | Kompatibel OpenAI Chat Completions dan Responses, kompatibel Anthropic Messages, sesi logis, upload file teks, dan alat (tool) yang dijalankan klien. |
| IDE | Jembatan ACP v1 untuk IDE yang mendukung, termasuk koneksi lokal dan Docker jarak jauh. |
| Media | Media, transkripsi suara, dan text-to-speech dari beberapa penyedia. |
| Operasional | Persetujuan, aktivitas, push proaktif, pencarian info, dan ekspor log yang sudah disamarkan. |
| Persetujuan otomatis | Ala muse-auto-approve, langsung dari server tanpa tab muse.ai terbuka. Mode YOLO menyetujui semua kartu, atau pakai aturan tepercaya per situs, aksi, dan chat di Pengaturan > Muse (kosong = mati). Kartu checkout dan pembelian tidak pernah disetujui otomatis. |
| Jaringan | Proksi keluar per layanan, plus mode `PROXY_ONLY` untuk memblokir permintaan keluar yang tidak lewat proksi valid. |
| Pembaruan | Update online dari konsol bila overlay updater diaktifkan, dengan backup sebelum ganti versi. |

Setiap kanal tetap bergantung pada kredensial, izin platform, dan kondisi layanan upstream masing-masing.

## Persyaratan

Pilih salah satu cara menjalankan:

- Docker dan Docker Compose v2, atau
- Python 3.11+, Node.js 22+, `uv`, serta Chrome atau Edge untuk login browser lokal.

Anda juga perlu akun Muse sendiri. Domain dan HTTPS wajib disiapkan jika konsol atau webhook akan dibuka ke internet.

Kontainer `muse-browser` di `docker-compose.yml` bisa memakai memori hingga 1,5 GB (atur lewat `MUSE_BROWSER_MEM_LIMIT`). Untuk server kecil, gunakan opsi `--no-browser` pada [skrip instalasi](#skrip-instalasi-linux).

## Instalasi

Image resmi ada di `ghcr.io/andikaputradev/muse-connect` untuk `linux/amd64` dan `linux/arm64`.

| Tag | Isi |
| --- | --- |
| `latest`, `0.15.0`, `0.15`, `v0.15.0` | Image ringkas tanpa FFmpeg. |
| `latest-ffmpeg`, `0.15.0-ffmpeg`, `0.15-ffmpeg`, `v0.15.0-ffmpeg` | Image dengan FFmpeg untuk transkode suara dan video. |

### Docker dengan image siap pakai

1. Ambil repo dan siapkan konfigurasi. Identitas pemilik dan dukungan resminya Andika Putra Dev di [andikadev.com](https://andikadev.com), lihat [Pemilik, dukungan, dan kontak](#pemilik-dukungan-dan-kontak).

   ```bash
   git clone https://github.com/andikaputradev/muse-connect.git
   cd muse-connect
   cp .env.example .env
   ```

2. Ganti `ADMIN_TOKEN` di `.env` dengan token acak yang kuat. Bahasa bawaannya sudah Indonesia:

   ```dotenv
   MUSE_CONNECT_LANGUAGE=id
   ```

3. Tarik image lalu jalankan:

   ```bash
   docker compose pull
   docker compose up -d
   ```

4. Buka `http://127.0.0.1:8080/cookie`, masuk dengan token admin, lalu [sambungkan akun Muse](#menghubungkan-akun-muse).

Untuk mengunci versi atau memakai FFmpeg, isi `MUSE_CONNECT_IMAGE_TAG` di `.env`, misalnya `0.15.0` atau `latest-ffmpeg`.

### Docker dengan build dari source

Setelah langkah 1 dan 2 di atas, bangun dan jalankan dari source lokal:

```bash
docker compose up -d --build
```

Untuk transkode suara atau video dengan FFmpeg, atur `INSTALL_FFMPEG=true` sebelum build, atau pakai tag image `-ffmpeg`.

### Skrip instalasi Linux

Setelah repo di-clone, tersedia skrip instalasi lokal:

```bash
bash install.sh --dir /opt/muse-connect --port 8080 --yes
```

Jangan menjalankan skrip instalasi dari URL yang belum Anda periksa. Clone dulu lalu jalankan skrip lokal, karena cara itu lebih aman dan mudah diaudit.

| Opsi | Fungsi |
| --- | --- |
| `--dir <path>` | Direktori instalasi, default `/opt/muse-connect`. |
| `--port <port>` | Port host konsol web, default `8080`. |
| `--token <token>` | `ADMIN_TOKEN` pilihan sendiri. Jika kosong, skrip membuat token acak yang kuat. |
| `--ffmpeg` / `--no-ffmpeg` | Pakai image dengan FFmpeg (`latest-ffmpeg`) atau image ringkas. |
| `--browser` / `--no-browser` | Jalankan atau lewati kontainer `muse-browser`. Tanpa kontainer ini, login dilakukan dengan impor cookie manual (cocok untuk VPS dengan memori kecil). |
| `--allow-remote-http` | Izinkan login web tertanam lewat HTTP dari jaringan lokal tepercaya. |
| `--proxy <URL>` | Proksi keluar, misalnya `http://127.0.0.1:7890`. |
| `--tag <tag>` | Tag image tertentu. |
| `--build` | Bangun image secara lokal, bukan menarik image jadi. |
| `--repo <owner/repo>` | Repo sumber, default `andikaputradev/muse-connect`. |
| `--branch <branch>` | Cabang untuk berkas konfigurasi, default `main`. |
| `--dry-run` | Hanya membuat berkas konfigurasi tanpa menjalankan kontainer. |
| `-y`, `--yes` | Lewati pertanyaan interaktif. |
| `-h`, `--help` | Tampilkan bantuan. |

### Langsung dari source

```bash
(cd web && npm ci && npm run build)
uv run --locked muse-connect run --host 127.0.0.1
```

Perintah lama `muse2gate` masih ada sebagai alias kompatibilitas, supaya skrip lama tetap jalan.

Untuk mencoba tanpa akun Muse asli, pakai mode mock:

```bash
(cd web && npm ci && npm run build)
uv run --locked muse-connect run --mock --host 127.0.0.1 --port 8080
```

### Windows

Jalankan `start-browser.cmd`. Skrip ini membangun konsol lalu menjalankan layanan lokal, jadi `uv` dan Node.js harus sudah terpasang.

## Menghubungkan akun Muse

Buka `http://127.0.0.1:8080/cookie` dan masuk dengan token admin. Jika `ADMIN_TOKEN` kosong, konsol dan API manajemen hanya bisa diakses langsung dari komputer yang menjalankan layanan. Di Docker token itu wajib diisi, karena kontainer tidak menganggap permintaan dari host sebagai permintaan lokal.

Sambungkan akun dengan salah satu cara:

- login lewat browser dari halaman **Akun**;
- tempel cookie secara manual di halaman yang sama;
- jalankan `muse-connect login`;
- isi variabel `MUSE_COOKIE` di `.env`.

Mode login browser diatur dengan `MUSE_BROWSER_LOGIN` saat dijalankan dari source. Docker Compose selalu memakai `embedded` (atau `docker` lewat overlay di bawah), jadi nilai di `.env` diabaikan di sana.

| Nilai | Cara login |
| --- | --- |
| `auto` | Default. Selenium jarak jauh jika alamatnya diisi, jendela browser lokal jika diakses dari komputer yang sama, selain itu browser tanpa jendela yang layarnya tampil di konsol. |
| `cdp` | Browser tanpa jendela di server, layarnya ditampilkan di dalam konsol. |
| `embedded` | Selenium jarak jauh dengan VNC, ditampilkan di konsol. |
| `chrome`, `edge` | Jendela browser lokal. Jika diakses dari komputer lain, beralih ke tampilan di dalam konsol. |
| `docker` | Desktop di kontainer terpisah. |
| `off` | Login browser dimatikan. |

Login browser dari jarak jauh butuh HTTPS lewat reverse proxy. Di jaringan lokal tepercaya, Anda bisa mengatur `MUSE_BROWSER_ALLOW_REMOTE_HTTP=true`, dengan `ADMIN_TOKEN` yang tetap kuat.

Untuk desktop login terpisah yang dilindungi kata sandi, tambahkan overlay `docker-compose.browser.yml` dan isi `MUSE_BROWSER_PASSWORD`:

```bash
docker compose -f docker-compose.yml -f docker-compose.browser.yml up -d
```

## Perintah CLI

Dari source, awali perintah dengan `uv run --locked`. Di Docker, gunakan `docker compose exec muse-connect muse-connect <perintah>`.

| Perintah | Fungsi |
| --- | --- |
| `muse-connect run` | Menjalankan layanan. Opsi: `--mock`, `--host`, `--port`. |
| `muse-connect login` | Memverifikasi dan menyimpan cookie Muse. |
| `muse-connect status` | Memeriksa status gateway Muse dan cookie. |
| `muse-connect doctor` | Memeriksa lingkungan dan konfigurasi. |
| `muse-connect acp` | Menjalankan agen ACP v1 lewat stdio. |
| `muse-connect print-zed-config` | Mencetak konfigurasi `agent_servers` untuk Zed. |
| `muse-connect print-codeg-config` | Mencetak konfigurasi agen untuk Codeg. |
| `muse-connect acp-cleanup` | Membersihkan thread samping ACP yang terdaftar. Opsi: `--dry-run`, `--all`. |

## Kanal pesan

Aktifkan kanal lewat konsol atau variabel `.env` (misalnya `TELEGRAM_ENABLED=true` beserta token botnya). Daftar lengkap variabelnya ada di [`.env.example`](.env.example).

| Platform | Cara tersambung | Perlu URL publik HTTPS |
| --- | --- | --- |
| QQ OneBot v11 | WebSocket ke NapCatQQ, Lagrange.OneBot, atau LLOneBot (mode `reverse` di `/onebot/v11/ws`, atau `forward`). | Tidak |
| QQ Bot resmi | WebSocket (default) atau webhook `/webhooks/qq-bot`. | Hanya untuk webhook |
| Telegram | Polling Bot API. | Tidak |
| Feishu / Lark | Koneksi panjang (default) atau webhook `/webhooks/feishu`. | Hanya untuk webhook |
| DingTalk | Mode Stream. | Tidak |
| Discord | Gateway. | Tidak |
| WeCom | Webhook terenkripsi `/webhooks/wecom`. | Ya |
| Slack | Socket Mode. | Tidak |
| Matrix | Polling `/sync` Client-Server API. | Tidak |
| WhatsApp | Webhook Cloud API `/webhooks/whatsapp`. | Ya |
| LINE | Webhook Messaging API `/webhooks/line`. | Ya |

Akses diatur dengan daftar admin, pengguna, dan grup yang diizinkan (`*_ADMIN_USERS`, `*_ALLOWED_USERS`, `*_ALLOWED_GROUPS`).

## API

- Base URL kompatibel OpenAI: `http://127.0.0.1:8080/v1`
- Base URL kompatibel Anthropic: `http://127.0.0.1:8080`, dengan endpoint Messages di bawah `/v1`

Kirim kunci lewat header `Authorization: Bearer <kunci>` atau `x-api-key`. Kunci diambil dari `API_KEYS` (token admin juga diterima). Jika keduanya kosong, API hanya bisa diakses dari komputer lokal.

| Model | Perilaku |
| --- | --- |
| `muse` | Mengikuti mode default server (`API_DEFAULT_MODE`). |
| `muse-side` | Memakai ulang sesi di cabang samping Muse. |
| `muse-main` | Menulis ke percakapan utama Muse. |
| `muse-ephemeral` | Memakai cabang sementara di setiap permintaan, lalu dibersihkan. |

| Endpoint | Fungsi |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI Chat Completions. |
| `POST /v1/responses` | OpenAI Responses. |
| `POST /v1/messages` | Anthropic Messages. |
| `POST /v1/messages/count_tokens` | Hitung token (Anthropic). |
| `GET /v1/models` | Daftar model. |
| `/v1/files` | Unggah dan kelola file teks. |
| `/v1/conversations` | Kelola sesi logis. |
| `POST /v1/audio/transcriptions` | Transkripsi suara. |
| `POST /v1/audio/speech` | Text-to-speech. |

```bash
curl http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Accept-Language: id-ID" \
  -d '{"model":"muse-side","messages":[{"role":"user","content":"Halo"}]}'
```

Bahasa pesan error API mengikuti header `X-Muse-Connect-Language` (header lama `X-Muse2Gate-Language` masih diterima), lalu `Accept-Language`, lalu bahasa sistem. Kode error, tipe error, parameter, dan ID model tidak berubah mengikuti bahasa. Panduan lengkapnya ada di [`docs/API.md`](docs/API.md) dan [`docs/API.en.md`](docs/API.en.md).

## ACP untuk IDE

Muse Connect menyediakan jembatan ACP v1 untuk IDE yang mendukung. Cetak konfigurasi IDE Anda dengan `muse-connect print-zed-config` atau `muse-connect print-codeg-config`. IDE kemudian menjalankan `muse-connect acp` lewat stdio.

- Mode kerja: `--mode local_coding` (default, `ACP_DEFAULT_MODE`) atau `--mode cloud_muse`.
- Persetujuan: `--approval ask` (default, `ACP_APPROVAL_MODE`), `read_only`, atau `auto`.
- Server di mesin lain: isi `ACP_REMOTE_URL` dan `ACP_REMOTE_TOKEN` (nilai `ADMIN_TOKEN` server) di komputer yang menjalankan IDE, atau pakai `muse-connect acp --remote <URL> --token <token>`.

## Persetujuan otomatis

Kartu persetujuan dari Muse biasanya harus diklik manual, dan itu bisa menghambat tugas yang berjalan lama atau terjadwal. Di Muse Connect, kartu tersebut bisa disetujui langsung dari server berdasarkan aturan tepercaya yang Anda tentukan, tanpa membuka tab muse.ai.

Isi aturannya di konsol pada **Pengaturan > Muse**, atau lewat variabel `MUSE_AUTO_APPROVE_TRUSTED_SITES`, `MUSE_AUTO_APPROVE_TRUSTED_ACTIONS`, dan `MUSE_AUTO_APPROVE_TRUSTED_CHATS`. Aturan bisa dibatasi per situs, per aksi, atau per chat. Secara bawaan aturannya kosong, jadi fitur ini mati sampai Anda mengisinya. Kartu yang cocok dengan aturan disetujui otomatis dan tercatat di aktivitas. Kartu yang tidak cocok tetap menunggu persetujuan manual seperti biasa.

Mode YOLO menyetujui semua kartu selain checkout dan pembelian, jadi aktifkan hanya jika Anda memahami risikonya. `MUSE_YOLO_MODE` menjadi nilai awal untuk akun pertama, dan akun lain bisa diatur sendiri di halaman Akun.

> [!NOTE]
> Kartu checkout dan pembelian tidak pernah disetujui otomatis, termasuk saat mode YOLO aktif.

## Konfigurasi

Semua contoh variabel ada di [`.env.example`](.env.example). Yang paling penting:

**Layanan dan akses**

| Variabel | Fungsi |
| --- | --- |
| `ADMIN_TOKEN` | Token masuk konsol dan API manajemen. Wajib kuat jika layanan bisa diakses dari jaringan lain. |
| `MUSE_CONNECT_LANGUAGE` | Bahasa bawaan sistem, `id` atau `en`. Nama lama `MUSE2GATE_LANGUAGE` masih dibaca sebagai alias. |
| `MUSE_CONNECT_HOST` / `MUSE_CONNECT_PORT` | Alamat dan port backend. Nama variabelnya dipertahankan agar konfigurasi lama tetap berjalan. |
| `MUSE_CONNECT_HOST_PORT` | Port di host untuk Docker Compose, default `8080`. |
| `MUSE_CONNECT_IMAGE_TAG` | Tag image yang dipakai Compose, default `latest`. |
| `INSTALL_FFMPEG` | `true` agar build lokal menyertakan FFmpeg. |
| `MUSE_CONNECT_DATA_DIR` | Folder data, database, dan sesi. Default `./data`. |
| `MUSE_CONNECT_LOG_LEVEL` | Tingkat log, default `INFO`. |
| `MUSE_BROWSER_LOGIN` | Mode login browser: `auto`, `cdp`, `embedded`, `chrome`, `edge`, `docker`, atau `off`. |

**API, proksi, dan pembaruan**

| Variabel | Fungsi |
| --- | --- |
| `API_KEYS` | Kunci klien untuk API `/v1`, dipisahkan koma, spasi, atau baris baru. |
| `API_DEFAULT_MODE` | Mode model `muse`: `side`, `main`, atau `ephemeral`. |
| `API_RATE_LIMIT_PER_MIN` | Batas permintaan per kunci per menit, `0` berarti mati. |
| `PROXY_ENABLED` / `PROXY_ONLY` | Menyalakan proksi keluar dan memblokir permintaan keluar tanpa proksi valid. |
| `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY` | Proksi global dan pengecualiannya. Ada juga proksi per layanan seperti `MUSE_PROXY` dan `TELEGRAM_PROXY`. |
| `UPDATE_CHECK_REPO` | Repo rilis untuk cek pembaruan, default `andikaputradev/muse-connect`. |

**Suara dan push**

| Variabel | Fungsi |
| --- | --- |
| `STT_API_BASE_URL`, `STT_API_KEY`, `STT_MODEL` | Transkripsi suara lewat antarmuka kompatibel OpenAI (misalnya Groq, SiliconFlow, atau OpenAI). |
| `TTS_PROVIDER` | `edge` (default, gratis), `cartesia`, `openai`, `elevenlabs`, atau `custom`. |
| `TTS_VOICE` | Suara TTS, default `id-ID-GadisNeural`. |
| `PROACTIVE_PUSH_ENABLED`, `PROACTIVE_PUSH_TARGETS` | Push proaktif dan kanal tujuannya. |

Jangan commit `.env`, cookie, token, database sesi, atau backup sesi. Berkas-berkas itu setara dengan kredensial login.

## Bahasa dan tampilan

- Bahasa bawaan sistem dan konsol adalah Indonesia.
- Bahasa bisa diganti sebelum dan sesudah login: tombol `ID | EN` di layar masuk, atau menu Tampilan (menu di HP) setelah masuk. Pilihan browser disimpan di `localStorage` dengan kunci `muse_connect_language`. Kunci lama `muse2gate_language` masih dibaca sebagai cadangan.
- Mengganti bahasa memuat ulang halaman agar label navigasi, pengaturan, toast, validasi, format tanggal, dan format angka tetap konsisten. Draf chat dan perubahan pengaturan yang belum disimpan bisa hilang, jadi simpan dulu.
- Bahasa sistem untuk bot, kanal, CLI, dan permintaan tanpa header diatur dengan `MUSE_CONNECT_LANGUAGE` atau pengaturan runtime `general.language`.
- Identitas visual mengikuti andikadev: latar `#FAFAFA` dan `#09090B`, aksen oranye `#F97316` sampai `#FB923C`, tombol utama berbentuk pill dengan gradasi oranye dan bayangan lembut, serta navigasi pill kaca. Pilihan aksennya oranye, terakota, teal, biru, hijau, ungu, merah, dan kuning.
- Logo berupa huruf M dua nada putih dan oranye di atas hitam pekat. Font antarmuka Inter, teks teknis JetBrains Mono.

## Keamanan

- Jalankan sebagai layanan pribadi saja. Jangan membuka konsol ke internet tanpa `ADMIN_TOKEN` yang kuat dan HTTPS/WSS.
- Cookie sesi Muse setara dengan kredensial login. Jangan bagikan cookie, database `data/`, profil browser, atau backup sesi.
- Batasi akses jaringan ke konsol, webhook, ACP jarak jauh, dan socket Docker updater.
- Periksa izin bot dan kanal. Token platform chat juga rahasia.
- Pakai proksi keluar yang tepercaya jika diperlukan. Aktifkan `PROXY_ONLY=true` hanya setelah rute proksinya diuji.
- Segera ganti token yang pernah tertempel di chat, log, issue, atau tempat publik.

## Backup, restore, dan pembaruan

**Backup.** Cadangkan folder data secara utuh saat layanan berhenti, terutama database SQLite dan folder sesi Muse CLI di dalamnya. Simpan backup dalam keadaan terenkripsi di tempat privat.

**Restore.** Hentikan layanan, kembalikan folder data ke lokasi yang sama, periksa izin berkasnya, jalankan lagi, lalu cek akunnya di konsol.

**Pembaruan dengan image:**

```bash
docker compose pull
docker compose up -d
```

**Pembaruan dari source:**

```bash
git pull
docker compose up -d --build
```

**Update satu klik dari konsol.** Overlay `docker-compose.updater.yml` mengaktifkan pembaruan lewat Watchtower:

```bash
docker compose -f docker-compose.yml -f docker-compose.updater.yml up -d
```

Overlay ini memberi kontainer updater akses ke socket Docker, jadi aktifkan hanya jika Anda memahami risikonya dan `UPDATE_WEBHOOK_SECRET` sudah diisi token acak yang kuat. Simpan backup data serta image atau tag sebelumnya, agar rollback cukup dengan mengembalikan tag lalu menjalankan Compose lagi.

Pengecekan versi baru di konsol membaca [GitHub Releases](https://github.com/andikaputradev/muse-connect/releases).

Pembaruan di luar Docker mengambil konsol web dari aset rilis `muse-connect-web-static-<tag>.tar.gz`, dan nama lama `muse2gate-web-static-<tag>.tar.gz` masih diterima. Pada instalasi dari git, konsol dibangun dengan npm jika aset itu tidak ada. Workflow [`release-web.yml`](.github/workflows/release-web.yml) membuat dan melampirkan aset itu setiap kali Release diterbitkan.

## Pemecahan masalah

| Gejala | Yang dicek |
| --- | --- |
| Login browser gagal | Mode `MUSE_BROWSER_LOGIN`, ketersediaan Chrome/Edge atau kontainer `muse-browser`, dan apakah akses jarak jauh butuh HTTPS. |
| Akun terputus | Login ulang akun itu dari konsol. Jangan hapus folder data sebelum membuat backup. |
| API 401 atau 403 | `API_KEYS`, header `Authorization` atau `x-api-key`, dan alokasi akun untuk kunci tersebut. |
| Proksi gagal | Uji URL proksi, periksa `NO_PROXY`, dan matikan sementara `PROXY_ONLY` hanya di lingkungan lokal untuk membedakan masalah rute dan masalah upstream. |
| Port sudah dipakai | Ganti `MUSE_CONNECT_HOST_PORT` untuk Docker atau `--port` untuk CLI. |
| Perlu melihat log | `docker compose logs -f muse-connect`. Samarkan token, cookie, dan kunci sebelum membagikan log. |

## Pengembangan

```text
src/muse_connect/   backend Python, kanal, API, ACP, i18n
web/                konsol React, Vite, TypeScript
tests/              tes backend
docs/               panduan API dan catatan desain
```

Package internal Python masih bernama `muse_connect` dan path data lama dipertahankan, agar sesi dan database yang sudah ada tetap terbaca. Nama tampilan dan CLI utamanya Muse Connect, dengan repo `andikaputradev/muse-connect` dan image `ghcr.io/andikaputradev/muse-connect`.

Jalankan pemeriksaan sebelum mengirim perubahan:

```bash
uv run --locked pytest
uv run --locked ruff check src tests
(cd web && npm test && npm run typecheck && npm run build)
```

Untuk membantu terjemahan, jaga paritas kunci dan placeholder Bahasa Indonesia dan Inggris. Jangan menerjemahkan ID model, nama perintah protokol, nama izin platform, atau identifier teknis. Alias perintah lama boleh dipertahankan hanya demi kompatibilitas masukan.

Riwayat perubahan ada di [`CHANGELOG.md`](CHANGELOG.md).

## Pemilik, dukungan, dan kontak

Muse Connect dikelola oleh **Wahyu Andika Putra** melalui **Andika Putra Dev**. Identitas pemilik dan dukungan resmi adalah [andikadev.com](https://andikadev.com).

| Kanal | Kontak |
| --- | --- |
| WhatsApp | [+62 877-3013-9582](https://wa.me/6287730139582) |
| Email | [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com) |
| Situs resmi | [https://andikadev.com](https://andikadev.com) |
| GitHub | [github.com/andikaputradev](https://github.com/andikaputradev) |
| LinkedIn | [linkedin.com/in/wahyu-andika-putra](https://linkedin.com/in/wahyu-andika-putra) |
| Telegram | [t.me/andikaputradev](https://t.me/andikaputradev) |
| Instagram | [instagram.com/andikaputradev](https://instagram.com/andikaputradev) |
| TikTok | [tiktok.com/@andikaputradev](https://tiktok.com/@andikaputradev) |
| Facebook | [facebook.com/andikaputradev](https://facebook.com/andikaputradev) |
| X | [x.com/andikaputradev](https://x.com/andikaputradev) |
| Lokasi | Wonosobo dan Semarang, Jawa Tengah, Indonesia |

## Lisensi dan atribusi

Muse Connect dirilis dengan lisensi [MIT](LICENSE).

Atribusi upstream, terpisah dari identitas pemilik dan dukungan di atas: proyek ini berbasis [MuseConnect](https://github.com/znc15/MuseConnect) oleh znc15 dan para kontributornya. Lihat [LICENSE](LICENSE) dan [`web/THIRD_PARTY.md`](web/THIRD_PARTY.md).
