import re

import pytest

from muse_connect.channels.base import ChannelAdapter, ChannelRegistry
from muse_connect.config import Settings
from muse_connect.core.formatter import (
    format_for_channel,
    markdown_to_plain_text,
    split_message,
    strip_muse_placeholders,
)
from muse_connect.core.router import MessageRouter
from muse_connect.models import (
    ApprovalChoice,
    ApprovalRequest,
    ChannelStatus,
    ChannelType,
    ChatScope,
    MuseMessage,
    OutboundMessage,
)
from muse_connect.muse.mock import MockMuseGateway
from muse_connect.store import StateStore


def test_empty_and_short_messages() -> None:
    assert split_message("", 20) == []
    text = 'Penjelasan\n```sh\necho ok\n```\nLangkah berikutnya'
    assert split_message(text, len(text)) == [text]


@pytest.mark.parametrize(
    ("text", "limit", "first"),
    [
        ('A, B\n\nC, D\nE, F, G, H, I, J', 9, 'A, B\n\n'),
        ('Satu.\nIsi baris kedua cukup panjang.', 9, 'Satu.\n'),
        ('Satu. Kalimat kedua lebih panjang!', 7, 'Satu.'),
        ("Hello world. Next sentence.", 15, "Hello world."),
        ("ab cd efghijklmn", 8, "ab cd "),
        ("abcdefghij", 4, "abcd"),
    ],
)
def test_split_prefers_natural_boundaries(text: str, limit: int, first: str) -> None:
    chunks = split_message(text, limit)
    assert chunks[0] == first
    assert all(0 < len(chunk) <= limit for chunk in chunks)
    assert "".join(chunks) == text


def test_long_fence_keeps_language_and_complete_code_lines() -> None:
    lines = [f"print({n:02d})\n" for n in range(20)]
    text = 'Contoh:\n```python\n' + "".join(lines) + '```\nSelesai.'
    chunks = split_message(text, 65)
    assert chunks[0] == 'Contoh:\n'
    assert chunks[-1] == 'Selesai.'
    assert len(chunks) > 4
    for chunk in chunks[1:-1]:
        assert chunk.startswith("```python\n")
        assert chunk.endswith("\n```")
        assert len(chunk) <= 65
    assert "".join(
        chunk.removeprefix("```python\n").removesuffix("```") for chunk in chunks[1:-1]
    ) == "".join(lines)


def test_split_long_code_line_with_literal_backticks() -> None:
    body = "x" * 45 + "`````" + "y" * 45
    chunks = split_message("```js\n" + body + "\n```", 27)
    contents = []
    for chunk in chunks:
        match = re.fullmatch(r"(`{3,}|~{3,})js\n(.*)\n\1", chunk, re.DOTALL)
        assert match is not None
        assert len(chunk) <= 27
        contents.append(match[2])
    assert "".join(contents) == body


def test_longer_closer_crlf_and_indented_tilde_fence() -> None:
    first = "  ~~~python\r\nprint(1)\r\n  ~~~~\r\n"
    second = "```js\nx = 1\n```"
    assert split_message(first + second, 40) == [first, second]


def test_unclosed_fence_is_closed_and_inline_backticks_remain_text() -> None:
    assert split_message("```json\n{}", 30) == ["```json\n{}\n```"]
    assert split_message('Ini adalah `x` dan ```inline```.', 40) == ['Ini adalah `x` dan ```inline```.']


@pytest.mark.parametrize("limit", [0, -1])
def test_requires_positive_limit(limit: int) -> None:
    with pytest.raises(ValueError, match="positive"):
        split_message("x", limit)


def test_small_limit_that_cannot_fit_a_fence_has_a_clear_error() -> None:
    with pytest.raises(ValueError, match="too small"):
        split_message("```python\nhello\n```", 6)


@pytest.mark.parametrize(
    ("channel", "limit"),
    [(ChannelType.TELEGRAM, 3800), (ChannelType.QQ, 2800), (ChannelType.WEB, 8000)],
)
def test_channel_limits(channel: ChannelType, limit: int) -> None:
    chunks = format_for_channel('x' * (limit + 1), channel)
    assert [len(chunk) for chunk in chunks] == [limit, 1]


def test_qq_formats_proactive_markdown_and_strips_hatch_widget() -> None:
    raw = (
        '[Pesan Proaktif dari Muse]\n**📅 Tips 1: Atur sebuah tugas, dan aku akan terus mengikutinya**\n\nMinggu ini aku akan membagikan beberapa tips singkat tentang cara-cara lain yang bisa aku lakukan untuk membantumu. Pertama-tama: tugas terjadwal.\n\nAku bisa membantumu menangani tugas-tugas berulang sesuai jadwal, seperti menyiapkan ringkasan pagi sebelum kamu mulai berlatih trading, memantau diskon di Marketplace, atau membantumu membeli kembali barang-barang kebutuhan sehari-hari setiap bulan.\n\nMau mulai dengan laporan pagi? Aku bisa menyiapkannya untukmu besok, meow.\n\n[[hatch_widget:widget-a08d056c-4f72-8e3b-8f4e-cf46d4d15510]]'
    )
    chunks = format_for_channel(raw, ChannelType.QQ)
    assert chunks == [
        '[Pesan Proaktif dari Muse]\n📅 Tips 1: Atur sebuah tugas, dan aku akan terus mengikutinya\n\nMinggu ini aku akan membagikan beberapa tips singkat tentang cara-cara lain yang bisa aku lakukan untuk membantumu. Pertama-tama: tugas terjadwal.\n\nAku bisa membantumu menangani tugas-tugas berulang sesuai jadwal, seperti menyiapkan ringkasan pagi sebelum kamu mulai berlatih trading, memantau diskon di Marketplace, atau membantumu membeli kembali barang-barang kebutuhan sehari-hari setiap bulan.\n\nMau mulai dengan laporan pagi? Aku bisa menyiapkannya untukmu besok, meow.'
    ]


def test_markdown_to_plain_text_inline_and_safety() -> None:
    sample = (
        '### **Gambaran Umum Hari Ini** ###\n## 【Judul Sudah Ada】\n#tag bukanlah judul\nIni adalah **penekanan**, __tebal__, *miring*_, _miring dalam bahasa Inggris_, ***tebal miring***, **gabungan*miring***, dan ~~garis coret~~.\nPengidentifikasi muse_connect_mock dan ADMIN_TOKEN tetap seperti semula, ekspresi matematika 2 * 3 * 4 dan 2*3*4 serta a ** b tidak diubah.\nKode dalam baris `**not_bold**` dan `` `tick` `` menghapus tanda kutip balik tetapi mempertahankan isi teksnya.\nKarakter pelarian \\*tanda bintang\\* dan \\_garis bawah\\_ ditampilkan apa adanya, yang belum ditutup **tetap dipertahankan.\nTautan tanpa atribut https://example.com/_test_/a_b dan **https://example.com/foo_bar**normal.\nTautan berjudul [**Muse Connect**](https://github.com/andikaputradev/muse-connect) dan [https://example.com](https://example.com).\nGambar ![Gambar contoh](https://example.com/a.png) ![](https://example.com/b.png) ![Gambar internal](sandbox:///tmp/c.png).'
    )
    rendered = markdown_to_plain_text(sample)
    lines = rendered.splitlines()
    assert lines[0] == '【Gambaran Umum Hari Ini】'
    assert lines[1] == '【Judul Sudah Ada】'
    assert lines[2] == '#tag bukanlah judul'
    assert lines[3] == 'Ini adalah penekanan, tebal, miring, _miring dalam bahasa Inggris, tebal miring, **gabungan*miring***, dan garis coret.'
    assert (
        lines[4]
        == 'Pengidentifikasi muse_connect_mock dan ADMIN_TOKEN tetap seperti semula, ekspresi matematika 2 * 3 * 4 dan 2*3*4 serta a ** b tidak diubah.'
    )
    assert lines[5] == 'Kode dalam baris **not_bold** dan `tick` menghapus tanda kutip balik tetapi mempertahankan isi teksnya.'
    assert lines[6] == 'Karakter pelarian *tanda bintang* dan _garis bawah_ ditampilkan apa adanya, yang belum ditutup **tetap dipertahankan.'
    assert lines[7] == 'Tautan tanpa atribut https://example.com/_test_/a_b dan **https://example.com/foo_bar**normal.'
    assert (
        lines[8]
        == 'Tautan berjudul Muse Connect (https://github.com/andikaputradev/muse-connect) dan https://example.com.'
    )
    assert (
        lines[9]
        == 'Gambar [Gambar: Gambar contoh] (https://example.com/a.png) [Gambar] https://example.com/b.png [Gambar: Gambar internal].'
    )


def test_markdown_to_plain_text_blocks_lists_quotes_tables_and_code() -> None:
    sample = (
        '> **Judul kutipan**\n> > Kutipan tingkat dua\n\n- [ ] Tugas yang belum selesai\n- [x] Tugas **yang telah selesai**\n- Poin pertama\n  * Subpoin bersarang\n1. **Langkah pertama**: Memperbarui kode\n\n---\n\n| Platform | Mode | Status |\n| --- | --- | --- |\n| **QQ OneBot** | WS terbalik | Terhubung<br>Normal |\n| Telegram | Polling panjang | Terhubung |\n\n```python\ndef run(**kwargs):\n    # keep _snake_ and - bullet\n    return kwargs\n```\nSelesai.'
    )
    expected = (
        '▎ Judul kutipan\n▎ ▎ Kutipan tingkat dua\n\n☐ Tugas yang belum selesai\n☑ Tugas yang telah selesai\n• Poin pertama\n  • Subpoin bersarang\n1. Langkah pertama: Memperbarui kode\n\n────────\n\n• Platform: QQ OneBot · Mode: WS terbalik · Status: Terhubung / Normal\n• Platform: Telegram · Mode: Polling panjang · Status: Terhubung\n\n[python]\ndef run(**kwargs):\n    # keep _snake_ and - bullet\n    return kwargs\nSelesai.'
    )
    assert markdown_to_plain_text(sample) == expected


def test_format_for_channel_plain_vs_rich_channels() -> None:
    text = '**Poin Penting** Penjelasan\n\n[[hatch_widget:widget-999]]'
    for plain_channel in (ChannelType.QQ, ChannelType.QQ_BOT, ChannelType.FEISHU):
        assert format_for_channel(text, plain_channel) == ['Poin Penting Penjelasan']
    for rich_channel in (
        ChannelType.TELEGRAM,
        ChannelType.DINGTALK,
        ChannelType.DISCORD,
        ChannelType.WEB,
    ):
        assert format_for_channel(text, rich_channel) == ['**Poin Penting** Penjelasan']
    assert format_for_channel("[[hatch_widget:widget-only]]", ChannelType.QQ) == []
    assert strip_muse_placeholders('Teks biasa\n') == 'Teks biasa\n'


class _DummyPlainAdapter(ChannelAdapter):
    channel_type = ChannelType.QQ

    def __init__(self) -> None:
        super().__init__()
        self.sent: list[OutboundMessage] = []

    async def start(self) -> None:
        return None

    async def stop(self) -> None:
        return None

    async def send(self, message: OutboundMessage) -> str | None:
        self.sent.append(message)
        return "msg-1"

    def status(self) -> ChannelStatus:
        return ChannelStatus(channel=self.channel_type, enabled=True, connected=True)


async def test_router_proactive_and_approval_deliver_clean_plain_text_to_qq(tmp_path) -> None:
    settings = Settings(
        _env_file=None,
        MUSE_CONNECT_DATA_DIR=tmp_path,
        MUSE_CONNECT_MOCK=True,
        QQ_ADMIN_USERS="10001",
        QQ_ALLOWED_USERS="10001",
        PROACTIVE_PUSH_TARGETS="qq",
    )
    store = StateStore(settings.db_path)
    await store.initialize()
    try:
        muse = MockMuseGateway(settings)
        qq = _DummyPlainAdapter()
        channels = ChannelRegistry()
        channels.register(qq)
        router = MessageRouter(settings, muse, store, channels)
        await router.push_manager.update(store, {"include_source_prefix": True})

        await router.handle_proactive_message(
            MuseMessage(
                seq=10,
                text='**📅 Tips 1: Atur sebuah tugas**\n\n- Dukungan `tugas terjadwal`\n\n[[hatch_widget:widget-1]]',
            )
        )
        assert len(qq.sent) == 1
        assert qq.sent[0].text == '[Pesan Otomatis dari Muse]\n📅 Tips 1: Atur sebuah tugas\n\n• Dukungan tugas terjadwal'

        await qq.send_approval(
            "10001",
            ApprovalRequest(
                approval_id="ap-1",
                title='**Konfirmasi Pengiriman**',
                description='Lakukan operasi `send_email`',
                choices=[ApprovalChoice(id="allow_once", label='Hal ini diizinkan')],
            ),
            scope=ChatScope.PRIVATE,
        )
        assert len(qq.sent) == 2
        approval_text = qq.sent[1].text
        assert "**" not in approval_text
        assert "`" not in approval_text
        assert 'Konfirmasi Pengiriman' in approval_text
        assert 'Lakukan operasi send_email' in approval_text
        assert 'allow_once (Hal ini diizinkan)' in approval_text
    finally:
        await store.close()
