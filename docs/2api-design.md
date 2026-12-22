# Desain Backend 2API v2

[Bahasa Indonesia](2api-design.md) | [English](2api-design.en.md)

## Menerapkan Garis Dasar

Perluasan bertahap pada v0.6.0: mempertahankan tiga set `/v1` normalisasi permintaan protokol, `Transcript` sinkronisasi bertahap dan alokasi karakter, `<muse_tool>` protokol teks, atribusi cabang samping, serta `MessageRouter.send_from_web` catatan atribusi balasan. Hulu tetap menggunakan `muse-cli` SDK, sementara pengimplementasi menggunakan Muse Cookie miliknya sendiri; proxy keluar tetap dikelola oleh `ProxyManager` yang ada. Semua bidang baru dapat diabaikan, sedangkan pengaturan sakelar dan batas tetap menggunakan pembaruan panas segmen `api` dari `RuntimeSettingsManager`.

File tetap menggunakan direktori data lokal dan `StateStore`, dengan pembatasan ukuran dan kuota saat masuk; referensi secara seragam dikembangkan menjadi kata kunci. Parameter alat diverifikasi sebelum respons dikirim ke klien; permintaan koreksi menggunakan cabang saat ini. Sesi eksplisit dialamatkan berdasarkan kunci dan ID logis; jika ID tidak dikirim, pencocokan sidik jari asli tetap digunakan. Kunci masuk menserialisasikan putaran dalam sesi yang sama; setelah klien terputus, sesi tersebut diselesaikan oleh tugas asli. Penundaan otomatis hanya digunakan untuk operasi yang belum memasuki tahap pengiriman.

## Sesi: Satu pemetaan, satu kunci pintu masuk

SQLite `kv_state` dari `compat:sessions` masih merupakan objek JSON, dengan kunci internal `conversation_key`. Kunci catatan persisten diturunkan dari sidik jari kunci API dan ID logis; kunci `ephemeral:<nilai acak>` hanya digunakan untuk pemulihan setelah kegagalan pada putaran sementara. Struktur catatan adalah sebagai berikut (waktu UTC):

```json
{
  "<conversation_key>": {
    "conversation_key": "<conversation_key>",
    "conversation_id": "release-notes:2026-12",
    "owner": "<sidik jari kunci API>",
    "session_id": "<ID cabang Muse; null untuk obrolan utama>",
    "mode": "side",
    "owned": true,
    "title": "Langkah rilis",
    "client": "Claude Code",
    "model": "muse-side",
    "protocol": "anthropic",
    "created_at": "2026-12-10T00:00:00Z",
    "last_used_at": "2026-12-10T00:00:30Z",
    "expires_at": "2026-12-13T00:00:30Z",
    "turns": 1,
    "rebuilds": 0,
    "synced": 1,
    "prefix_hash": "<ringkasan pesan yang sudah disinkronkan klien>",
    "reply_hash": "<ringkasan balasan asisten>",
    "reply_count": 1,
    "tools_hash": "<ringkasan prompt alat putaran ini>",
    "system_hash": "<ringkasan prompt sistem>"
  }
}
```

- Ditambahkan `conversation_id`, `owner`, `rebuilds`, dan `expires_at`. `rebuilds` kini menunjukkan jumlah rekonstruksi pada cabang baru; `expires_at` adalah snapshot yang dihitung berdasarkan periode ketersediaan saat penulisan, dan saat pembacaan dihitung dengan menggabungkan `last_used_at` dan periode saat ini; pembaruan langsung segera berlaku. `0` jam sesuai dengan `null`. Teks riwayat tetap tersimpan di klien dan Muse, sedangkan indeks menyimpan ringkasan yang disinkronkan.
- Saat pertama kali menemukan catatan v0.6.0 yang cocok dengan sidik jari lama, ambil cabang asli di dalam kunci masuknya, lengkapi atribut kepemilikan, dan pindahkan kunci indeks. Permintaan yang mengabaikan ID logis tetap dicocokkan berdasarkan sidik jari lama, sedangkan ID yang diterbitkan oleh server dapat dikirimkan kembali secara eksplisit pada putaran berikutnya. Jika ID eksplisit sudah memiliki pemetaan, maka meskipun riwayat lengkapnya berubah, ID tersebut tetap dikirimkan dalam utas Muse yang sama.
- Kunci masuk dialokasikan berdasarkan kunci indeks sesi; antrian dengan kunci yang sama menggunakan urutan `asyncio.Lock` FIFO, dan jika kunci tidak diperoleh dalam batas waktu yang ditentukan, akan dikembalikan kode kesalahan 409. Pembuatan, pengiriman berulang, dan penghapusan semuanya memegang kunci masuk; saat menghapus atau mengikat cabang Muse yang sudah ada, kunci utas Muse tersebut juga dipegang. Pembersihan terjadwal akan melewati kunci masuk yang sudah terpakai. Kunci tulis penyimpanan hanya melindungi pembacaan dan penulisan ulang pada indeks.
- Sebelum permintaan mulai dikirim, tetapkan indeks tersebut ke status belum disinkronkan; setelah respons berhasil diurai, kirimkan ringkasan dan nomor putaran baru. HTTP Saat klien terputus, tugas putaran mandiri tetap dijalankan, catat statusnya, dan pada `finally` lepaskan kunci serta kuota koneksi. Jika dipastikan bahwa cabang pengulangan telah hilang atau menerima penolakan eksplisit dari utas pada tahap pengiriman, lakukan rekonstruksi paling banyak satu kali. Jika terjadi kesalahan pada tahap pembacaan respons, simpan fakta bahwa pengiriman telah dicoba pada putaran ini, dan serahkan keputusan langkah selanjutnya kepada klien.

## Dokumen: Pengukuran saat masuk, pengembalian setelah kedaluwarsa

`compat:files` adalah indeks tunggal JSON dalam basis data yang sama: `files` menyimpan kepemilikan, nama tampilan, jenis, tujuan penggunaan, jumlah byte yang diunggah, SHA-256, dan waktu berdasarkan ID. Saat masa berlaku habis, blob dan metadata file dihapus; hanya pemetaan ID ke sidik jari kunci yang disimpan di `expired`, untuk membedakan referensi yang sudah kadaluwarsa milik pengguna dengan ID lain yang tidak terlihat. Byte UTF-8 yang telah dinormalisasi terletak di `<data_dir>/compat_files/<id>.txt`; sistem dengan bit izin dibuat di `0600`; hash sesuai dengan byte-byte tersebut. Simulasi berjalan menggunakan indeks memori dan subdirektori `compat_files/mock/`, untuk menghindari penghapusan file secara tidak sengaja di lingkungan produksi saat startup.

multipart memeriksa kuota sisa untuk file tunggal dan kunci tersebut selama proses pembacaan, serta melakukan penghitungan berurutan untuk unggahan dengan kunci yang sama; file sementara yang berukuran besar ditampung oleh file sementara. Saat penyimpanan permanen, terlebih dahulu ditulis blob yang diberi nama berdasarkan ID yang diterbitkan oleh layanan, kemudian indeks diperbarui. Blob yang kedaluwarsa dan tersisa akan diproses saat sistem dimulai, selama pembersihan pembatasan sepuluh menit yang dipicu oleh permintaan otorisasi, serta saat pembersihan oleh administrator. Catatan aktivitas hanya mencatat ID file, ukuran, 12 digit pertama hash, dan protokol.

## Alat dan Batas Operasional

Ketiga protokol tersebut menggunakan alat validasi dan koreksi internal yang sama, serta memanfaatkan cabang Muse di dalam kunci. `jsonschema` telah diperkenalkan oleh `mcp`; referensi skema dibatasi pada definisi saat ini. Validasi parameter hanya menyerahkan nama aturan dan nomor urut panggilan ke petunjuk koreksi; klien telah menerima parameter lengkap yang telah lulus validasi sebelum menerima fragmen.

`tool_choice` Ini hanyalah permintaan yang dikirimkan berdasarkan kata kunci; tidak ada antarmuka yang mewajibkan eksekusi di hulu, sehingga situasi “meminta panggilan tetapi hanya mendapat teks” harus ditangani di sisi server. `required` Atau, saat nama ditentukan, jika tidak ada panggilan, kirim ulang pertanyaan sekali; jika masih tidak ada panggilan, laporkan `tool_call_required`, bukan menganggap kalimat pembuka sebagai hasil giliran. `auto` Jawaban teks yang jelas diakhiri seperti biasa, tetapi jika balasan hanya berupa kalimat pendek yang direncanakan seperti “Saya akan memeriksanya dulu…” atau “Checking for note.txt…”, dan setelah pertanyaan lanjutan tetap tidak ada panggilan, laporkan `tool_call_required`—teks yang direncanakan dianggap sebagai hasil putaran adalah penyebab kegagalan diam-diam di klien seperti yang dijelaskan dalam issue #6. Pengulangan beruntun dari alat yang sama dengan parameter yang sama dibatasi di dua tempat: hasil alat dilengkapi dengan peringatan `[pemutus sirkuit]`, dan ketika jumlah pengulangan beruntun dalam riwayat mencapai `API_TOOL_REPEAT_LIMIT`, pengiriman akan ditolak dan mengembalikan `tool_loop_detected`. Kedua pengaturan ini aktif secara default dan dapat disesuaikan di `/api/settings`. Ditambah dengan penyesuaian parameter, batas atas jumlah pengiriman hulu per permintaan adalah `1 + API_TOOL_REPAIR_RETRIES + 1`.

Pengukuran unggahan, jendela geser 60 detik berdasarkan kunci, jumlah putaran dalam eksekusi global, dan kunci masuk semuanya dikelola dalam proses layanan yang sama. Permintaan yang menunggu kunci masuk belum menggunakan kuota putaran global. Pembuatan cabang dan pembacaan sebelum pengiriman dapat ditunda dan dicoba ulang; waktu tunggu setelah pengiriman dan hasil yang tidak pasti ditangani oleh klien dengan mempertimbangkan status putaran sebelumnya. Untuk putaran cabang aliran yang masih mungkin dibangun kembali, header respons menunggu hingga utas aktual telah ditentukan, untuk menghindari pemberian ID lama kepada klien.

## Perbandingan Proyek Terbuka

| Proyek dan Lisensi | Pendekatan Antarmuka yang Diadopsi atau Ditinggalkan |
| --- | --- |
| Baru API, [README / AGPL-3.0 (termasuk ketentuan tambahan pada Bagian 7)](https://github.com/QuantumNous/new-api/blob/main/README.md), [Antarmuka Relai](https://github.com/QuantumNous/new-api-docs/blob/main/docs/en/api/index.md) | Mengadopsi model permintaan bersama dan pendekatan berlapis dalam mengeluarkan peristiwa sesuai protokol klien, sehingga memudahkan masing-masing SDK untuk menggunakan format panggilan alatnya sendiri. Tetap mempertahankan satu proses hulu Muse dan satu proses layanan saat ini, tanpa memperkenalkan perutean multi-penyedia atau status eksekusi lintas node. |
| LiteLLM, [Bagian Komunitas MIT, Lisensi terpisah untuk Direktori Perusahaan](https://github.com/BerriAI/litellm/blob/main/LICENSE), [Dokumentasi Titik Akhir](https://docs.litellm.ai/docs/supported_endpoints), [Referensi Kesalahan](https://github.com/BerriAI/litellm-docs/blob/main/docs/proxy/error_reference.md) | Mengadopsi pendekatan antarmuka yang menggunakan sumber daya Files terpisah dan mengembalikan kategori kesalahan yang stabil sesuai protokol. ID file dikelola secara lokal oleh Muse Connect, sedangkan ID sesi terikat pada percakapan Muse; fitur transmisi file asli dari penyedia, fallback lintas penyedia, dan percobaan ulang otomatis setelah pengiriman dihilangkan. |

Hanya dengan mengacu pada informasi yang dipublikasikan README dan dokumentasi antarmuka, implementasi dilakukan secara mandiri sesuai dengan perjanjian proyek ini, tanpa menyalin kode. Praktik-praktik seperti mengalihkan sebagian halaman web ke API sidik jari yang digunakan oleh proyek, atau TLS meniru, IP merotasi, serta menghindari audit hulu, semuanya berada di luar cakupan kali ini.


## Pemilik dan dukungan

Muse Connect dikelola oleh Wahyu Andika Putra melalui Andika Putra Dev. Identitas dan kontak resmi: [andikadev.com](https://andikadev.com), WhatsApp [+62 877-3013-9582](https://wa.me/6287730139582), email [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com), GitHub [github.com/andikaputradev](https://github.com/andikaputradev). Lokasi: Wonosobo dan Semarang, Jawa Tengah, Indonesia. Tautan repo atau image lama yang masih muncul pada konfigurasi pembaruan hanya berfungsi sebagai jalur rilis dan pembaruan, bukan identitas pemilik atau dukungan saat ini.
