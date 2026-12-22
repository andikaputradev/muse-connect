# Hubungkan Muse Connect ke klien LLM

[Bahasa Indonesia](API.md) | [English](API.en.md)

Pertama-tama, masuk ke Muse melalui bagian “Manajemen Akun” di konsol. Secara default, `/v1` menggunakan akun layanan. Tombol pengalihan di sudut kanan atas konsol hanya berlaku untuk tab saat ini.

Tetapkan satu kunci `API_KEYS` untuk klien. Beberapa kunci dapat dipisahkan dengan koma, spasi, atau baris baru; `ADMIN_TOKEN` juga dapat memanggil `/v1`. Jika keduanya tidak dikonfigurasi, hanya alamat loopback lokal yang diizinkan untuk mengakses. Gunakan HTTPS untuk akses jarak jauh.

Teks berikut ini menggunakan `http://127.0.0.1:8080` sebagai contoh, sedangkan `MUSE_API_KEY` adalah variabel lingkungan kunci yang Anda atur di terminal klien.

## Pilih Akun Berdasarkan Kunci

Di bagian “Manajemen Akun → Alokasi Akun”, pilih akun untuk API Key. Nomor tersebut sesuai dengan posisi konfigurasi `API_KEYS`; kunci yang berulang akan ditampilkan sesuai dengan posisi kemunculan pertamanya. Setelah disimpan, kunci akan terikat dengan akun; pengurutan ulang tidak akan mengubah ikatan tersebut. Menghapus kunci akan membatalkan alokasi. Permintaan yang menggunakan `ADMIN_TOKEN`, kunci yang tidak menentukan akun, serta akses lokal tanpa kunci akan mengikuti akun layanan.

Obrolan, sesi, dan permintaan file setelah otorisasi dialokasikan berdasarkan kunci; nilai `X-Muse-Account` yang dikirimkan oleh klien tidak ikut serta dalam proses pemilihan. Setelah pengalihan, sesi dan file dari akun asli tetap berada di bawah akun tersebut; jika ingin terus menggunakannya, kunci asli dapat dialokasikan kembali ke akun tersebut. Jika login tidak berlaku lagi, perbarui login untuk akun yang bersangkutan dari konsol.

Administrator dapat menggunakan `GET /api/account-routing` untuk membaca alokasi saat ini, lalu mengirimkan perubahan ke `PUT /api/account-routing`. Simpan hasil pembacaan di `revision`, gunakan kunci sementara yang dikembalikan di `keys[].id`, dan ID akun tujuan diambil dari `GET /api/accounts`. Contoh:

```json
{
  "revision": "<revision>",
  "service": "<ID akun>",
  "channels": { "telegram": "default" },
  "keys": { "<keys[].id>": null }
}
```

`default` mengacu pada akun awal, `null` membatalkan alokasi independen kanal atau kunci tersebut, sedangkan bidang yang diabaikan tetap mempertahankan nilai aslinya. Jika alokasi atau kunci telah berubah, layanan akan mengembalikan kode status 409; bacalah kembali data tersebut sebelum mengirimkannya kembali. Entri kunci hanya mengembalikan lokasi konfigurasi, ID sementara, dan ID akun yang terikat.

## Claude Code

Arahkan `ANTHROPIC_BASE_URL` ke alamat layanan, dan hilangkan `/v1` di bagian akhir. Permintaan model kecil di latar belakang menggunakan cabang sementara.

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8080
export ANTHROPIC_AUTH_TOKEN="$MUSE_API_KEY"
export ANTHROPIC_MODEL=muse-side
export ANTHROPIC_DEFAULT_HAIKU_MODEL=muse-ephemeral
claude
```

PowerShell menggunakan sintaks seperti `$env:ANTHROPIC_BASE_URL = 'http://127.0.0.1:8080'` untuk mengatur variabel dengan nama yang sama. Anda juga dapat menggunakan `ANTHROPIC_API_KEY` untuk mengirim `x-api-key`. Untuk pengaturan lebih lanjut, lihat [Claude Code Panduan Akses Gateway](https://code.claude.com/docs/en/llm-gateway-connect).

## OpenAI SDK dan Cherry Studio

OpenAI Nilai Base klien yang kompatibel URL adalah `http://127.0.0.1:8080/v1`, pilih model `muse-side`.

```python
import os
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key=os.environ["MUSE_API_KEY"])
reply = client.chat.completions.create(
    model="muse-side",
    messages=[{"role": "user", "content": "Jelaskan kemampuanmu dalam tiga kalimat."}],
)
print(reply.choices[0].message.content)
```

Gunakan curl untuk melihat satu putaran respons streaming (`-N` untuk menonaktifkan buffer keluaran curl):

```bash
curl -fsSN http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"muse-side","stream":true,"messages":[{"role":"user","content":"Halo"}]}'
```

## Codex CLI (kompatibel dengan Responses dasar)

Pilih penyedia khusus di [Profil Codex](https://learn.chatgpt.com/docs/config-file/config-reference):

```toml
model_provider = "muse-connect"
model = "muse-side"

[model_providers.muse-connect]
name = "Muse Connect"
base_url = "http://127.0.0.1:8080/v1"
env_key = "MUSE_API_KEY"
wire_api = "responses"
```

Responses Mendukung teks, pemanggilan fungsi, dan hasil fungsi. Jika `conversation_id` tidak dikirim, riwayat lengkap `input` dikirim pada setiap putaran; layanan mengabaikan `previous_response_id`. Alat dijalankan oleh klien, Responses hanya memproses alat `function`. Permintaan teks biasa OpenAI dan Anthropic juga dapat menggunakan gambar Base64 yang disisipkan; gambar jarak jauh URL akan ditandai sebagai dilewati dalam masukan. Penggunaan token merupakan perkiraan.

## Memilih mode percakapan

| Model | Lokasi penulisan |
| --- | --- |
| `muse-side` | Cabang samping. Saat riwayat berlanjut, hanya konten baru yang dikirimkan. Jika ID logis tidak disertakan, pengeditan atau pembatalan riwayat akan ditempatkan kembali ke cabang samping yang baru. |
| `muse-main` | Obrolan Utama Muse, berbagi riwayat obrolan dengan obrolan di versi web. |
| `muse-ephemeral` | Setiap kali cabang sementara dibuat, cabang tersebut akan didaur ulang setelah diproses. |
| `muse` | `API_DEFAULT_MODE`, nilai default `side`. Nama model lainnya juga menggunakan nilai ini; nama model yang mengandung `haiku` menggunakan cabang sementara. |

Nama model dalam permintaan dialog tidak diverifikasi berdasarkan daftar putih: nama yang salah akan diproses sebagai `API_DEFAULT_MODE`, dan respons akan menampilkan kembali nama asli yang dikirimkan oleh klien, yang akan ditampilkan sebagai “Model Kustom” dalam riwayat aktivitas konsol. Untuk memastikan apakah suatu nama didukung, gunakan `GET /v1/models/{id}`.

`X-Muse-Mode: side|main|ephemeral` Pola yang dapat digunakan untuk menggantikan model. `X-Muse-Session` Pemetaan dapat dibuat menggunakan cabang Muse yang ada; hal ini memiliki prioritas lebih tinggi daripada pemilihan pola; cabang ini akan dipertahankan saat pemetaan dibersihkan.

## Melanjutkan percakapan dengan ID yang sama

Putaran pertama dapat dilewati `conversation_id`, atau Anda juga dapat memilih satu ID untuk setiap percakapan. Dengan menyertakan ID tersebut, permintaan di bawah kunci yang sama akan menggunakan kembali percakapan Muse; Anda tetap dapat melanjutkan dengan mengganti alias model atau menyesuaikan petunjuk sistem. Riwayat yang telah dicocokkan hanya mengirimkan bagian yang baru ditambahkan; klien yang disederhanakan dapat hanya mengirimkan pesan terbaru. Jika riwayat yang dibawa oleh permintaan tidak dapat dicocokkan dengan putaran sebelumnya, layanan akan mengirimkan riwayat yang disediakan dalam percakapan asli, sementara pesan yang sudah ada di Muse tetap dipertahankan.

```json
{
  "model": "muse-side",
  "conversation_id": "release-notes:2026-12",
  "messages": [{"role": "user", "content": "Lanjutkan menyusun langkah rilis yang disebut sebelumnya."}]
}
```

Chat Completions, Responses, dan Messages semuanya mendukung bidang tingkat atas; Anthropic juga menerima `metadata.conversation_id`. Permintaan dipilih berdasarkan urutan bidang tingkat atas, Anthropic metadata, dan `X-Muse-Conversation` header permintaan. Panjang ID 1–128, dengan rentang karakter `[A-Za-z0-9_.:@-]`; ID yang diterbitkan oleh server adalah `conv_<32 digit heksadesimal>`. Alias model biasa mengikuti skema yang telah diikat; peralihan ke skema lain menggunakan `X-Muse-Mode` atau model skema eksplisit akan mengembalikan `conversation_mode_conflict`. ID eksplisit yang dipadukan dengan `ephemeral` akan membuat cabang persisten. Cabang sementara tanpa ID akan didaur ulang seperti biasa; setelah itu, ID putaran tersebut dikembalikan, dan proses akan dimulai dari cabang baru.

Header respons JSON dan `X-Muse-Conversation` yang berhasil keduanya menyertakan ID. Permintaan streaming diperoleh dari header respons atau frame penutup: blok penutup Chat (serta blok usage opsional), `response.completed.response` dari Responses, dan `message_stop` dari Anthropic. `X-Muse-Session-Id` adalah ID cabang Muse saat ini (percakapan utama kosong), sedangkan `X-Muse-Mode` adalah mode aktual.

Jika cabang Muse dalam pemetaan telah dihapus, layanan akan melakukan rekonstruksi paling banyak satu kali, dengan tetap menggunakan ID logis, serta meneruskan petunjuk sistem, alat, dan riwayat yang disertakan dalam permintaan ke cabang baru. `X-Muse-Rebuilt: 1` menunjukkan bahwa cabang yang ada telah diganti pada putaran ini. Saat klien ringkas hanya mengirimkan putaran terbaru, `X-Muse-Context-Lost: 1` menunjukkan bahwa riwayat sebelumnya tidak dipulihkan bersama rekonstruksi tersebut. Untuk pemulihan lengkap, klien harus menyimpan dan mengirimkan riwayat percakapan secara lengkap.

### Membuat, melihat, dan menghapus sesi

```bash
curl -fsS http://127.0.0.1:8080/v1/conversations \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"conversation_id":"release-notes:2026-12","mode":"side","title":"Langkah rilis"}'
```

```json
{
  "id": "release-notes:2026-12",
  "object": "conversation",
  "mode": "side",
  "session_id": "muse-side-id",
  "created_at": 1796860800,
  "last_used_at": 1796860800,
  "expires_at": 1797120000,
  "turns": 0
}
```

| Permintaan | Respons |
| --- | --- |
| `POST /v1/conversations` | Membuat sesi. `conversation_id`, `mode`, dan `title` dapat diabaikan. Mengirimkan kembali sesi yang valid dengan nama yang sama akan mengembalikan sesi semula. |
| `GET /v1/conversations` | `{"object":"list","data":[…],"has_more":false}`, hanya mencantumkan sesi yang masih berlaku untuk kunci saat ini. |
| `GET /v1/conversations/{id}` | Mitra percakapan seperti pada contoh sebelumnya. |
| `DELETE /v1/conversations/{id}` | `{"id":"release-notes:2026-12","object":"conversation","deleted":true}`. Pada saat yang sama, hapus cabang Muse yang dibuat oleh API dan masih dikelolanya. |

Waktu sesi menggunakan detik Unix; `expires_at: null` menandakan pemetaan yang dipertahankan. Setelah waktu idle berlalu, penggunaan ID logika yang sama akan membuka sesi baru. Setelah `API_CONVERSATIONS_ENABLED` dinonaktifkan, antarmuka administrasi dan ID eksplisit JSON akan mengembalikan kode status 404, namun pencocokan sidik jari yang ada dan nilai petunjuk header permintaan masih dapat digunakan.

## Gunakan `file_id` untuk mengutip teks panjang setelah mengunggah

Simpan kata kunci panjang atau daftar alat ke dalam berkas untuk menghindari penggunaan ruang JSON dan membatasi panjang baris perintah, serta memudahkan penggunaan ulang dalam beberapa permintaan. Saat menggunakan `curl -F 'file=@notes.md'`, baris perintah hanya berisi jalur, sedangkan isi berkas disimpan dalam badan permintaan. Muse pada akhirnya menerima teks yang telah diperluas dan menerapkan aturan pengendalian risiko hulu yang sama. Catatan log dan aktivitas lapisan kompatibilitas tidak ditulis ke dalam badan permintaan atau nama berkas klien.

```bash
curl -fsS http://127.0.0.1:8080/v1/files \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -F 'file=@notes.md' -F 'purpose=user_data'
```

```json
{
  "id": "file-0123456789abcdef01234567",
  "object": "file",
  "bytes": 1260,
  "created_at": 1796860800,
  "expires_at": 1796947200,
  "filename": "notes.md",
  "purpose": "user_data",
  "status": "processed"
}
```

Menerima UTF-8 dari `.txt`, `.md`, `.json`; jika tidak ada ekstensi, jenis file dapat ditandai dengan `text/plain`, `text/markdown`, `application/json`. Layanan ini menghapus UTF-8 BOM di bagian awal, menolak NUL, dan mengurai berkas JSON. `bytes` dan kuota dihitung berdasarkan jumlah byte yang diunggah, termasuk BOM. `purpose` memiliki panjang maksimal 64 karakter, dengan nilai default `user_data`. Waktu kedaluwarsa ditentukan saat pengunggahan, dan referensi tidak akan diperpanjang.

| Permintaan | Respons |
| --- | --- |
| `GET /v1/files` | `{"object":"list","data":[…],"has_more":false}`, hanya mencantumkan berkas yang kunci saat ini masih berlaku. |
| `GET /v1/files/{id}` | Objek file seperti pada contoh sebelumnya. |
| `GET /v1/files/{id}/content` | UTF-8 teks, `Content-Type: text/plain; charset=utf-8`. |
| `DELETE /v1/files/{id}` | `{"id":"file-0123456789abcdef01234567","object":"file","deleted":true}`。 |

Anda dapat menyimpan berkas di dalam array `content` pesan, lalu memilih satu blok konten sesuai protokol:

- Chat Completions：`{"type":"file","file":{"file_id":"file-0123456789abcdef01234567"}}`
- Responses：`{"type":"input_file","file_id":"file-0123456789abcdef01234567"}`
- Anthropic Messages：`{"type":"document","source":{"type":"file","file_id":"file-0123456789abcdef01234567"}}`

Anda juga dapat menggunakan `muse_files` yang digunakan bersama oleh ketiga antarmuka tersebut, dengan menempatkan file yang berbeda pada posisi masing-masing. Setiap bidang dapat diabaikan:

```json
{
  "model": "muse-side",
  "messages": [{"role": "user", "content": "Tulis ringkasan rilis berdasarkan data ini."}],
  "muse_files": {
    "system_prompt": "file-00112233445566778899aabb",
    "user_prompt": "file-112233445566778899aabbcc",
    "context": ["file-0123456789abcdef01234567"],
    "tools": "file-2233445566778899aabbccdd"
  }
}
```

`system_prompt` ditambahkan di awal prompt sistem; `user_prompt` menjadi pesan pengguna akhir, dan ditambahkan di akhir jika sudah ada pesan pengguna akhir; `context` disisipkan secara berurutan di depan pesan akhir. Berkas teks ditandai batasnya dengan `[File: nama-berkas]` dan `[/File]`. `tools` adalah berkas JSON yang berisi array definisi alat protokol saat ini; digabungkan dengan alat permintaan itu sendiri, alat dengan nama yang sama akan mengembalikan kode status 400.

### Hanya untuk mengunggah dalam satu permintaan

Ketiga titik akhir pembuat juga menerima `multipart/form-data`. `request` adalah string permintaan JSON biasa, yang dapat dihilangkan; jika dihilangkan, model defaultnya adalah `muse`, misalnya hanya menyediakan `user_prompt`. `context` dapat diulang; sedangkan bidang file lainnya masing-masing dikirimkan satu kali:

```bash
curl -fsS -i http://127.0.0.1:8080/v1/chat/completions \
  -H "Authorization: Bearer $MUSE_API_KEY" \
  -F 'request={"model":"muse-side","messages":[{"role":"user","content":"Buat ringkasan rilis"}]}' \
  -F 'system_prompt=@style.txt' \
  -F 'context=@notes.md' -F 'context=@changes.txt' \
  -F 'user_prompt=@question.txt' -F 'tools=@chat-tools.json' \
  -F 'store=true'
```

File sementara secara default akan dihapus setelah proses parsing kali ini selesai, dan respons tidak akan mengembalikan ID file. Saat menggunakan `store=true`, `X-Muse-File-Ids` akan mengembalikan ID yang dipisahkan dengan koma sesuai urutan pengunggahan formulir, yang dapat dirujuk di kemudian hari. Baik pengunggahan sementara maupun permanen akan diperhitungkan dalam pemeriksaan ukuran permintaan ini, dan kuota akan diverifikasi bersama dengan ruang file yang telah digunakan oleh kunci tersebut. Batas maksimum `request` dalam permintaan JSON atau multipart adalah 20 MiB; setelah semua file diurai, ukuran tersebut tetap tunduk pada batasan `API_MAX_PROMPT_CHARS`. Jika ukurannya terlalu besar, silakan pisahkan file atau persingkat input.

## Alat dijalankan oleh klien

Gunakan `tool_choice` untuk memilih strategi pada putaran ini: `auto` mengizinkan alat atau teks, `none` menonaktifkan alat, `required` (Anthropic berarti `any`) akan meminta Muse untuk memanggil alat; saat menentukan nama, hanya alat tersebut yang akan dianalisis. Chat dan Responses akan mengembalikan paling banyak satu panggilan saat `parallel_tool_calls: false` diatur; Anthropic mengatur `disable_parallel_tool_use: true` di `tool_choice`. Secara default, paralel diizinkan.

Muse mengembalikan panggilan dalam bentuk teks biasa, kemudian layanan menerjemahkannya menjadi bidang-bidang alat untuk berbagai protokol. Bentuk aslinya adalah sebagai berikut:

```text
<muse_tool name="weather">{"city":"Tokyo"}</muse_tool>
```

Tag harus ditulis pada baris tersendiri dan diletakkan di luar blok kode Markdown; nilai JSON di dalam tag harus sesuai dengan skema parameter alat tersebut; teks di luar tag dianggap sebagai isi dari putaran yang sama.

`required` dan nama yang ditentukan hanyalah permintaan yang dikirimkan ke Muse bersama kata kunci, bukan batasan wajib pada tingkat antarmuka: Muse mungkin tetap hanya merespons dengan rencana atau kalimat pembuka, tanpa menghasilkan panggilan apa pun. Layanan akan terlebih dahulu menambahkan pertanyaan lanjutan “Panggil alat secara langsung sekarang” (`API_TOOL_NUDGE`, aktif secara default): di bawah `required` atau nama yang ditentukan, jika setelah pertanyaan lanjutan tetap tidak ada panggilan, akan dikembalikan 502 `tool_call_required`; di bawah `auto`, jika balasannya hanya “Saya akan lihat dulu…” “Checking for note.txt…” atau kalimat singkat serupa yang bersifat perencanaan, dan jika setelah pertanyaan lanjutan tetap tidak ada panggilan, akan dikembalikan kode 502 `tool_call_required`, sedangkan jawaban teks yang jelas akan dikembalikan seperti biasa dengan kode `finish_reason: "stop"`. Oleh karena itu, saat fitur pertanyaan lanjutan dan pemutusan otomatis diaktifkan, satu permintaan dapat mengirimkan hingga `1 + API_TOOL_REPAIR_RETRIES + 1` kali (secara default 3 kali) ke Muse.

Contoh Pelengkapan Percakapan:

```json
{
  "model": "muse-side",
  "messages": [{"role":"user","content":"Cek cuaca di Tokyo."}],
  "tools": [{"type":"function","function":{"name":"weather","parameters":{
    "type":"object","properties":{"city":{"type":"string"}},"required":["city"]
  }}}],
  "tool_choice": {"type":"function","function":{"name":"weather"}},
  "parallel_tool_calls": false
}
```

Responses Di dalam `tools`, letakkan `name` dan `parameters` pada lapisan yang sama dengan `type: "function"`, dan tentukan alat `{"type":"function","name":"weather"}`. Anthropic Gunakan `{"name":"weather","input_schema":{…}}`, dan tentukan alat `{"type":"tool","name":"weather","disable_parallel_tool_use":true}`.

Saat menerima panggilan, jalankan alat lokal menggunakan ID panggilannya dan kirimkan hasilnya kembali: Chat mengirimkan `role: "tool"` dan `tool_call_id`, Responses mengirimkan `function_call_output` dan `call_id`, Anthropic mengirimkan `tool_result` dan `tool_use_id`. Klien streaming menggabungkan potongan-potongan parameter sesuai posisi panggilan, dan baru akan menjalankannya setelah mendapatkan JSON yang lengkap. Validasi mendukung Draft 2020-12 (default) dan Draft 7, serta hanya mengurai referensi lokal. Parameter yang salah akan dicoba diperbaiki secara internal oleh Muse; jika gagal, akan dikembalikan `invalid_tool_arguments`. Saat fungsi alat dinonaktifkan, permintaan biasa akan diproses dalam mode teks dan menerima `X-Muse-Tools: disabled`; permintaan yang menentukan alat yang wajib digunakan akan mengembalikan 400.

Pengulangan beruntun dengan alat dan parameter yang sama akan menghabiskan seluruh siklus tunggu tanpa menghasilkan informasi baru, sehingga layanan memberlakukan batasan pada dua titik. Saat hasil alat dikirim kembali, jika panggilan tersebut sudah muncul untuk kedua kalinya secara berturut-turut, baris `[pemutus sirkuit]` akan ditambahkan di akhir teks hasil sebagai peringatan, yang meminta Muse untuk mengganti parameter atau langsung menjelaskan titik hambatan. Saat permintaan baru masuk, jika jumlah pengulangan panggilan yang sama dalam riwayat telah mencapai `API_TOOL_REPEAT_LIMIT` (default 3), permintaan tersebut tidak akan dikirim pada putaran ini dan langsung mengembalikan kode status 409 `tool_loop_detected`; klien harus mengubah parameter, memperbaiki lingkungan alat lokal, atau membuat sesi baru. Atur nilai menjadi 0 untuk menonaktifkan kedua batasan tersebut. Kegagalan eksekusi alat merupakan masalah lingkungan yang tidak dapat diselesaikan oleh layanan atas nama klien; menyajikan teks kesalahan dalam bentuk petunjuk yang dapat ditindaklanjuti (apa yang kurang, bagaimana cara menginstalnya) lebih efektif daripada meminta model untuk mencoba ulang tanpa perubahan.

## Penanganan Saat Terjadi Kesalahan

OpenAI Antarmuka mengembalikan `type`, `code`, `message`, dan `muse_action`; kesalahan bidang juga dapat menyertakan `param`. Anthropic dicadangkan untuk `{"type":"error","error":{…}}`, dan `muse_action` ditambahkan ke objek kesalahan internal. Kesalahan yang telah dimulai dengan streaming diakhiri dengan peristiwa kesalahan SSE yang asli dari protokol.

```json
{
  "error": {
    "type": "rate_limit_error",
    "code": "server_busy",
    "message": "Kapasitas konkurensi API penuh. Coba lagi nanti.",
    "muse_action": "retry"
  }
}
```

| Kondisi | HTTP | OpenAI `type` / `code` | `muse_action` |
| --- | ---: | --- | --- |
| Kunci saat ini telah mencapai batas maksimum permintaan 60 detik | 429 | `rate_limit_error` / `rate_limit_exceeded` | `retry` |
| Putaran yang sedang dijalankan API telah mencapai batas maksimum global | 429 | `rate_limit_error` / `server_busy` | `retry` |
| Putaran sebelumnya dalam sesi yang sama belum selesai, waktu tunggu habis | 409 | `invalid_request_error` / `conversation_busy` | `retry` |
| Muse Batas Frekuensi | 429 | `rate_limit_error` / `muse_rate_limited` | `retry` |
| Kegagalan gateway Muse, layanan sementara tidak tersedia, waktu tunggu respons melebihi batas | 502 / 503 / 504 | `api_error` / `muse_gateway_error`, `muse_unavailable`, `muse_timeout` | `retry` |
| Sesi Muse kedaluwarsa, dan proses pemulihan pada putaran ini tidak berhasil | 502 | `api_error` / `muse_session_not_found` | `new_session` |
| Muse Cookie tidak berfungsi atau belum dikonfigurasi, silakan perbarui di konsol | 401 | `authentication_error` / `muse_auth_error` | `manual` |
| Proksi keluar dibatasi, konfigurasi hulu tidak kompatibel | 502 | `api_error` / `muse_proxy_error`, `muse_configuration_error` | `manual` |
| Definisi alat tidak valid, alat yang wajib disetel dinonaktifkan, konflik mode sesi | 400 | `invalid_request_error` / `invalid_tool_schema`, `tools_not_supported`, `conversation_mode_conflict` | `manual` |
| Gagal memperbaiki parameter alat | 502 | `api_error` / `invalid_tool_arguments` | `retry` |
| Setelah ditanyakan sekali lagi, responsnya tetap hanya berupa rencana, tanpa pemanggilan (`required`, alat yang ditentukan, atau kalimat pendek berformat rencana di bawah `auto`) | 502 | `api_error` / `tool_call_required` | `retry` |
| Panggilan berulang berturut-turut terhadap alat yang sama telah mencapai batas maksimum | 409 | `invalid_request_error` / `tool_loop_detected` | `manual` |
| Jenis file, pengkodean yang tidak sesuai, atau JSON | 400 | `invalid_request_error` / `unsupported_file_type`, `invalid_file_encoding`, `invalid_json_file` | `manual` |
| Ukuran file terlalu besar atau melebihi kuota | 413 | `invalid_request_error` / `file_too_large`, `file_quota_exceeded` | `manual` |
| File atau sesi tidak ditemukan, fitur dinonaktifkan | 404 | `invalid_request_error` / `file_not_found`, `conversation_not_found`, `api_files_disabled`, `api_conversations_disabled` | `manual` |
| Antarmuka kompatibel dinonaktifkan sepenuhnya | 404 | `not_found_error` / `api_disabled` | `manual` |
| `GET /v1/models/{id}` Mencari model yang tidak ada | 404 | `not_found_error` / `model_not_found` | `manual` |
| Permintaan dialog merujuk pada berkas yang sudah kedaluwarsa | 400 | `invalid_request_error` / `file_expired` | `manual` |
| Pesan pengguna terbaru itu sendiri melebihi batas maksimum prompt (berbeda dengan kode kesalahan 413 yang menunjukkan melebihi batas kuota file) | 400 | `invalid_request_error` / Tidak ada | `manual` |

HTTP 429 disertai `Retry-After` yang dihitung dalam detik. Layanan hanya melakukan percobaan ulang dengan penundaan yang bervariasi untuk gangguan sesaat sebelum pengiriman (misalnya, kegagalan pembuatan cabang atau kegagalan pembacaan daftar percakapan). Jika hasil pengiriman tidak pasti, klien harus terlebih dahulu memastikan apakah putaran sebelumnya telah sampai ke Muse, sebelum memutuskan apakah akan mengirim ulang. Jika terjadi `new_session`, dapat menggunakan ID yang berbeda dan menyertakan riwayat yang perlu dipulihkan.

Permintaan aliran biasa dapat memulai aliran sebelum respons selesai, dengan mengirimkan sinyal keep-alive setiap 8 detik. Jika perlu menyelesaikan verifikasi parameter alat terlebih dahulu atau memastikan apakah akan membangun cabang samping, kirimkan header HTTP setelah hasil layanan dan lainnya dipastikan, lalu keluarkan data secara bertahap sesuai protokol.

## Pengaturan Manajemen dan Operasional

Daftar model dan detailnya adalah `GET /v1/models`, `GET /v1/models/{id}`; Anthropic menggunakan `POST /v1/messages/count_tokens` untuk memperkirakan jumlah token masukan.

Administrator menggunakan `ADMIN_TOKEN` untuk mengakses `GET /api/compat/status`, melihat sesi, jumlah total file dan jumlah byte, batasan kecepatan global/jumlah penolakan koneksi bersamaan `rate_limited_total`, serta jumlah percobaan ulang sebelum pengiriman `retried_total`. Untuk menghapus pemetaan, gunakan `DELETE /api/compat/sessions/{conversation_key}`; nilainya diambil dari daftar status. `POST /api/compat/cleanup` mengembalikan `{"ok":true,"removed":2,"files_removed":1}`; secara default, pemetaan yang tidak terpakai, cabang sementara yang tersisa selama lebih dari sepuluh menit, file yang kedaluwarsa, dan file yang terisolasi akan didaur ulang. Jika `{"all":true}` dimasukkan, pemetaan persisten yang tidak terpakai juga akan dibersihkan, dengan tetap mempertahankan dialog utama Muse dan cabang yang ditentukan secara eksplisit.

Tombol “API Akses” di konsol digunakan untuk melihat dan membersihkan sesi berdasarkan akun yang dipilih di tab saat ini. Saat skrip memanggil antarmuka manajemen `/api/compat/*` di atas, gunakan `X-Muse-Account: <ID akun>` untuk menentukan akun; jika diabaikan, akun awal akan digunakan.

Edit variabel lingkungan yang tercantum di [`.env.example`](../.env.example), atau lakukan pembaruan panas pada bagian `api` di `/api/settings`. Bagian `enabled`, `keys`, `default_mode`, `tools_enabled`, `max_prompt_chars`, dan `side_idle_hours` juga mendukung pembaruan secara langsung. Jika prompt terlalu panjang, prioritaskan untuk mempertahankan pesan pengguna terbaru; jika pesan terbaru melebihi batas, perlu dipisahkan.

| Variabel lingkungan | Tombol `settings.api` | Nilai default / Rentang | Saran penyesuaian |
| --- | --- | --- | --- |
| `API_ENABLED` | `enabled` | `true` | Setelah ditutup `/v1` Semua mengembalikan 404 `api_disabled`. |
| `API_TOOLS_ENABLED` | `tools_enabled` | `true` | Setelah ditutup, permintaan biasa diturunkan ke mode teks dan disertai dengan `X-Muse-Tools: disabled`. |
| `API_MAX_PROMPT_CHARS` | `max_prompt_chars` | 200.000; 4.000–2.000.000 karakter | Batas maksimum kata kunci setelah diperluas, termasuk definisi berkas dan alat. |
| `API_SIDE_IDLE_HOURS` | `side_idle_hours` | 72; 0–8760 jam | 0 berarti pemetaan tidak akan pernah kedaluwarsa. |
| `API_FILES_ENABLED` | `files_enabled` | `true` | Dapat dinonaktifkan jika hanya ada JSON teks. |
| `API_FILE_MAX_BYTES` | `file_max_bytes` | 2097152; 1024–33554432 byte | Disetel sesuai ukuran file tunggal yang umum. |
| `API_FILE_TOTAL_BYTES` | `file_total_bytes` | 20971520; 1024–536870912 byte/kunci | Menyisakan ruang untuk berkas konteks dan alat yang digunakan bersama. |
| `API_FILE_TTL_HOURS` | `file_ttl_hours` | 24; 1–720 jam | Hanya berlaku untuk unggahan baru; tugas singkat dapat memperpendek waktu penyimpanan. |
| `API_CONVERSATIONS_ENABLED` | `conversations_enabled` | `true` | Setelah ditutup, pencocokan sidik jari yang sama akan tetap digunakan. |
| `API_LOCK_TIMEOUT_SEC` | `lock_timeout_sec` | 120; 1–900 detik | Biasanya ditingkatkan sesuai kebutuhan pada sesi tunggal yang memiliki balasan panjang. |
| `API_TOOL_VALIDATION` | `tool_validation` | `true` | Tetap aktif; klien hanya akan menerima panggilan yang lolos verifikasi. |
| `API_TOOL_REPAIR_RETRIES` | `tool_repair_retries` | 1; 0–3 kali | Jika diatur ke 0, pemeriksaan validasi akan gagal dan langsung mengembalikan kesalahan, sehingga mengurangi waktu tunggu tambahan. |
| `API_TOOL_NUDGE` | `tool_nudge` | `true` | Jika tidak ada pemanggilan di bawah alat yang wajib disetel, tanyakan sekali lagi; setelah ditutup, langsung kembali ke `tool_call_required`. |
| `API_TOOL_REPEAT_LIMIT` | `tool_repeat_limit` | 3; 0–20 kali | Ambang batas penolakan yang sama untuk panggilan yang berulang secara berturut-turut; 0 menonaktifkan peringatan dan penolakan. |
| `API_RATE_LIMIT_PER_MIN` | `rate_limit_per_min` | 0; 0–6000 kali/menit/kunci | 0 berarti mati; pintu masuk bersama diatur sesuai frekuensi permintaan normal. |
| `API_MAX_CONCURRENCY` | `max_concurrency` | 8; putaran 1–64 | Jika respons dari hulu lambat, kurangi terlebih dahulu jumlah koneksi simultan. |
| `API_RETRY_MAX` | `retry_max` | 2; 0–5 kali | Atur ke 0 untuk menonaktifkan upaya ulang otomatis, sehingga kegagalan dapat didiagnosis secara langsung. |

Waktu idle sesi tetap menggunakan `API_SIDE_IDLE_HOURS` (72 jam; angka 0 berarti tidak pernah kedaluwarsa); batas waktu file dihitung secara terpisah.


## Pemilik dan dukungan

Muse Connect dikelola oleh Wahyu Andika Putra melalui Andika Putra Dev. Identitas dan kontak resmi: [andikadev.com](https://andikadev.com), WhatsApp [+62 877-3013-9582](https://wa.me/6287730139582), email [wahyuandikaputra.co.id@gmail.com](mailto:wahyuandikaputra.co.id@gmail.com), GitHub [github.com/andikaputradev](https://github.com/andikaputradev). Lokasi: Wonosobo dan Semarang, Jawa Tengah, Indonesia. Tautan repo atau image lama yang masih muncul pada konfigurasi pembaruan hanya berfungsi sebagai jalur rilis dan pembaruan, bukan identitas pemilik atau dukungan saat ini.
