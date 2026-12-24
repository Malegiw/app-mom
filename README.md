# Notula by YMD

Notula mencatat hasil rapat, baik rapat online (Microsoft Teams, Zoom, Google Meet) maupun tatap muka. Hasilnya berupa transkrip dan notulen yang berisi tulisan dan gambar, lalu bisa diekspor ke Word, Excel, dan PowerPoint.

Notula adalah aplikasi web yang bisa dipasang (PWA), jadi satu aplikasi yang sama berjalan di ponsel, iPad atau tablet, dan komputer. Untuk iPhone dan iPad ada juga aplikasi sendiri yang tetap merekam saat diminimalkan atau layar terkunci. Antarmukanya tersedia dalam bahasa Indonesia dan Inggris.

Buka aplikasinya: <https://malegiw.github.io/app-mom/>

Ada dua cara kerja, keduanya tanpa kunci API:

| | Tanpa komputer | Mesin di komputer |
| --- | --- | --- |
| Perangkat | Aplikasi Notula di iPhone atau iPad (iOS 26 ke atas) | Semua perangkat |
| Suara menjadi teks | Model suara Apple di perangkat itu | Whisper di komputer |
| Notulen | Aplikasi Claude di perangkat itu, lewat Pintasan | Claude Code di komputer |
| Gambar buatan Claude, foto ikut dibaca | Tidak | Ya |
| Komputer harus menyala | Tidak | Ya |

Di aplikasi iPhone dan iPad, pilih di **Pengaturan > Cara kerja**. Pilihan **Otomatis** memakai komputer bila terjangkau, dan bekerja sendiri bila tidak.

## Tanpa komputer: iPhone dan iPad bekerja sendiri

1. Pasang [aplikasi iPhone dan iPad](#aplikasi-iphone-dan-ipad), lalu buka **Pengaturan > Cara kerja**.
2. Di baris bahasa rapat, ketuk **Unduh**. Model suara diunduh sekali dari Apple, lalu bekerja tanpa internet.
3. Pasang aplikasi Claude dari App Store dan masuk dengan akun langganan Anda.
4. Ketuk **Buka Pintasan**. Bila daftar aksi belum tampil, ketuk **Edit** di kanan atas. Ketik **Claude** di kolom cari, lalu tambahkan tiga aksi berurutan:
   1. **Ambil transkrip untuk Claude** (dari Notula)
   2. **Tanya Claude** (dari Claude), diisi hasil aksi pertama. Matikan pilihan menampilkan jawaban saat dijalankan (Show When Run).
   3. **Simpan notulen dari Claude** (dari Notula). Isinya tersambung sendiri ke jawaban Claude. Bila kosong, ketuk lalu pilih jawaban itu.

   Terakhir, ketuk nama pintasan di bagian atas dan ganti menjadi **Notula**. iOS menamai pintasan menurut aksi terakhirnya, jadi nama ini diganti paling akhir.
5. Kembali ke Notula dan ketuk **Uji sambungan**.

Setelah itu notulen dibuat begitu rekaman selesai: Pintasan terbuka sebentar, Claude menulis, lalu Notula terbuka lagi. Pada perangkat berbahasa Inggris nama aksinya **Get transcript for Claude**, **Ask Claude**, dan **Save minutes from Claude**.

Kenapa lewat Pintasan: Anthropic [tidak mengizinkan](https://code.claude.com/docs/en/legal-and-compliance) aplikasi lain masuk dengan akun langganan Claude. Aksi [Tanya Claude](https://support.claude.com/en/articles/10263469-use-claude-app-intents-shortcuts-and-widgets-on-ios) adalah jalan resminya, dan Notula tidak pernah melihat akun Anda. Pemakaiannya terhitung di kuota langganan.

## Mesin Notula di komputer

Mesin memakai langganan Claude lewat Claude Code di komputer pemiliknya. Mesin Notula adalah program kecil yang berjalan di komputer itu dan mengerjakan tiga hal tanpa kunci API:

- **Mendengarkan dan menyalin**: suara dari mikrofon, Teams, Zoom, Meet, atau YouTube diubah menjadi teks oleh Whisper di komputer itu sendiri. Suara tidak dikirim ke layanan mana pun.
- **Menyusun notulen**: begitu selesai mendengarkan, Claude Code menyusun notulen dari transkrip, memakai langganan Claude Anda.
- **Menggambar**: Claude ikut membuat diagram dan infografik untuk notulen, yang masuk ke Word, Excel, dan PowerPoint.

Menjalankannya di Mac:

```bash
npm start
```

Lalu buka `http://localhost:8787`. Bisa juga dengan klik dua kali `Notula.command` di Finder.

Yang perlu ada di komputer: [Claude Code](https://code.claude.com) yang sudah masuk ke akun Claude, `whisper.cpp` dan `ffmpeg` (`brew install whisper-cpp ffmpeg`), serta model Whisper di `~/Library/Application Support/Notula/models/ggml-large-v3-turbo.bin`.

Untuk HP dan iPad di Wi-Fi yang sama, jalankan `npm run start:lan`. Alamat dan kode aksesnya tampil di halaman Pengaturan pada komputer. Browser di HP akan memperingatkan soal sertifikat buatan sendiri; pilih lanjutkan.

Mesin hanya menerima permintaan dari komputer itu sendiri, dari situs Notula yang terbit, dan (dalam mode Wi-Fi) dari perangkat yang tahu kode aksesnya. Claude dijalankan tanpa alat apa pun: ia hanya membaca transkrip dan gambar yang dikirim, lalu menjawab.

Pemakaian langganan mengikuti ketentuan Anthropic untuk pemakaian pribadi. Setiap orang memakai mesin dengan langganan Claude miliknya sendiri di komputernya sendiri.

## Memakai mesin dari mana saja (Tailscale)

Wi-Fi yang sama tidak selalu ada. Dengan [Tailscale](https://tailscale.com) (gratis untuk pemakaian pribadi), HP dan iPad bisa memakai mesin di Mac mini dari mana saja, tanpa membuka router dan tanpa kunci API.

1. Pasang Tailscale di Mac mini, HP, dan iPad, lalu masuk dengan akun yang sama.
2. Di Mac mini: `tailscale serve --bg 8787` (sekali saja). Ini memberi mesin alamat HTTPS pribadi.
3. Jalankan mesin dengan `npm run start:remote`, atau nyalakan otomatis dengan `./scripts/autostart.sh install`.
4. Di Pengaturan pada Mac mini, ketuk **Salin tautan**, lalu buka tautan itu di HP atau iPad dan ketuk **Sambungkan**. Alamat mesin terisi sendiri.

Lewat Tailscale, pemilik akun yang sama tidak perlu kode akses. Perangkat lain ditolak. Mac mini harus menyala, terhubung ke internet, dan Tailscale di sana harus aktif. Bila Tailscale mati, halaman Pengaturan di Mac mini mengatakannya. Mesin mencari Tailscale lagi setiap menit, jadi tidak perlu dijalankan ulang setelah komputer dinyalakan.

## Yang bisa dilakukan

**Merekam**

- Satu tombol **Rekam sekarang** di semua halaman. Rapatnya dibuat sendiri, judulnya diisi Claude setelah notulen jadi.
- Sumber suara: mikrofon perangkat, suara komputer (tab atau jendela Teams, Zoom, Meet), atau keduanya. Suara lawan bicara tetap terekam saat memakai headset.
- Transkrip langsung beberapa detik setelah ucapan terdengar, lalu seluruh rekaman dibaca ulang supaya lebih tepat.
- Empat tombol **tanda momen**: Penting, Keputusan, Tindak lanjut, Pertanyaan. Momen itu diberi bobot lebih di notulen.
- **Jendela mini** yang selalu di atas Teams atau Zoom (Chrome dan Edge di komputer).
- Peringatan bila mikrofon bisu atau diambil aplikasi lain.
- Rekaman disimpan sedikit demi sedikit. Bila browser tertutup atau baterai habis, rekaman diselamatkan saat Notula dibuka lagi dan transkripnya dilengkapi.

**Membaca dan menyaring**

- **Garis rapat**: seluruh rapat digambar menurut waktunya. Ketuk untuk melompat dan mendengarkan dari titik itu.
- Cari di semua rapat atau di satu transkrip, saring menurut pembicara atau bagian yang ditandai.
- **Tandai pembicara**: pilih nama, lalu ketuk bagian yang ia ucapkan.
- Pemutar suara dengan kecepatan 1 sampai 2 kali.

**Merangkum**

- Notulen disusun Claude lewat langganan: pembukaan, tujuan, pembahasan, keputusan, tindak lanjut, pertanyaan terbuka, dan rangkuman, dalam tiga tingkat rincian.
- Setiap butir membawa **waktu sumbernya**. Ketuk waktunya untuk membaca ucapan aslinya atau mendengarkannya.
- Hal yang meragukan diberi catatan "perlu dicek", bukan ditebak.
- Tindak lanjut yang belum selesai dari semua rapat terkumpul di halaman awal.
- Gambar: foto papan tulis, tangkapan layar, ringkasan visual, serta diagram buatan Claude.
- Ekspor ke Word, Excel, PowerPoint, atau salin sebagai teks untuk WhatsApp dan email.

**Lainnya**

- Impor transkrip Teams, Zoom, atau Meet (`.vtt`, `.docx`, `.srt`, `.txt`) dan rekaman audio atau video. Video dikecilkan menjadi audio lebih dulu.
- Tautan **YouTube**: Notula membuka videonya, Anda menyalin transkripnya dari halaman itu, lalu menempelkannya. Waktunya ikut dan bisa diketuk untuk membuka video di detik itu. Notula tidak mengunduh videonya, jadi video tanpa transkrip belum bisa dipakai.
- Bahasa Indonesia dan Inggris, mode terang dan gelap, enam tema warna, dan tiga ukuran teks bacaan.
- Cadangan satu berkas berisi semua rapat, rekaman, dan gambar.

## Aplikasi iPhone dan iPad

iOS menghentikan mikrofon halaman web begitu diminimalkan. Aplikasi di folder `ios/` merekam sendiri, jadi rekaman tetap berjalan saat aplikasi diminimalkan atau layar terkunci. Isinya tetap situs Notula yang sama, jadi pembaruan situs langsung ikut.

Memasangnya dari Mac:

1. Pasang Xcode dari App Store, buka sekali, dan setujui lisensinya.
2. Buka `ios/Notula.xcodeproj`. Di Xcode > Settings > Accounts, masuk dengan Apple ID.
3. Pilih proyek Notula, tab **Signing & Capabilities**, lalu pilih Team Anda. Bila nama `id.ymd.notula` ditolak, ganti dengan nama lain yang unik.
4. Sambungkan iPhone atau iPad dengan kabel dan ketuk Percayai. Nyalakan Pengaturan > Privasi & Keamanan > Mode Pengembang, lalu mulai ulang perangkat.
5. Pilih perangkat itu di bagian atas Xcode, lalu tekan Run.
6. Bila iOS menolak membuka aplikasinya: Pengaturan > Umum > VPN & Manajemen Perangkat, lalu percayai Apple ID Anda.

Dengan Apple ID gratis, aplikasi perlu dipasang ulang setiap 7 hari. Dengan Apple Developer Program, setiap 1 tahun. Memasang ulang tidak menghapus rapat.

Aplikasi ini punya penyimpanan sendiri, terpisah dari ikon Layar Utama Safari. Pindahkan rapat lama dengan **Simpan cadangan** di sana dan **Pulihkan cadangan** di sini.

iOS tidak mengizinkan aplikasi mana pun merekam suara panggilan aplikasi lain. Bila Teams atau Zoom dipakai di iPhone atau iPad yang sama, mikrofon diambil alih dan Notula menunggu sampai panggilan selesai. Untuk rapat online, jalankan rapatnya di komputer, atau letakkan perangkat Notula di dekat pengeras suara perangkat lain.

## Menjalankan

Butuh Node.js 20 atau lebih baru.

```bash
npm install
npm run dev
```

Buka `http://localhost:5173`. Untuk mencoba tanpa merekam, pilih **Buka rapat contoh** di halaman awal.

Perintah lain:

| Perintah | Kegunaan |
| --- | --- |
| `npm start` | Membangun aplikasi lalu menjalankan mesin di `http://localhost:8787` |
| `npm run start:lan` | Sama, dan membuka akses untuk HP dan iPad di Wi-Fi yang sama |
| `npm run build` | Memeriksa tipe lalu membuat versi siap pasang di `dist/` |
| `npm run preview` | Menjalankan hasil build secara lokal |
| `npm test` | Menjalankan pengujian |
| `npm run typecheck` | Memeriksa tipe TypeScript |
| `npm run icons` | Membuat ulang ikon aplikasi |

## Kunci API

Tidak diperlukan. Notulen disusun lewat langganan Claude, oleh mesin Notula di komputer atau aplikasi Claude di iPhone dan iPad. Bila keduanya belum terhubung, tab Notulen menawarkan salin dan tempel lewat claude.ai dengan langganan yang sama.

Bagi yang mau, kunci Claude (Anthropic) dan ElevenLabs bisa diisi di **Pengaturan** dan hanya tersimpan di perangkat itu. Pemakaiannya ditagih terpisah dari langganan.

## Cara pakai untuk tiap jenis rapat

**Rapat tatap muka.** Ketuk **Rekam sekarang** dan letakkan perangkat dekat para pembicara. Di iPhone dan iPad, pakai aplikasi dari folder `ios/` supaya layar boleh dikunci.

**Teams, Zoom, atau Meet di komputer.** Buka Notula di Chrome atau Edge, buat rapat, lalu pilih sumber suara komputer dan mikrofon. Pilih tab atau jendela rapat dan centang berbagi audio. Nyalakan jendela mini bila perlu. Bila Teams atau Zoom membuat transkrip sendiri, impor berkasnya untuk mendapat nama pembicara.

**Rapat online di ponsel atau tablet.** Suara panggilan di perangkat yang sama tidak bisa direkam. Pakai perangkat kedua untuk Notula dengan pengeras suara menyala, atau impor rekaman dan transkripnya setelah rapat.

## Privasi dan data

- Rapat, rekaman, dan gambar tersimpan di perangkat (IndexedDB). Tidak ada server Notula dan tidak ada sinkronisasi antar perangkat.
- Lewat mesin Notula, suara diolah di komputer Anda sendiri. Transkrip dan gambar dikirim ke Anthropic hanya saat notulen dibuat.
- Di aplikasi iPhone dan iPad tanpa komputer, suara diolah model Apple di perangkat itu sendiri. Transkripnya dikirim ke Anthropic lewat aplikasi Claude saat notulen dibuat.
- Di browser tanpa mesin, transkrip langsung memakai layanan suara bawaan browser. Di Chrome dan Edge, suara diproses di server pembuat browser.
- Menghapus data browser atau aplikasi ikut menghapus rapat. Simpan cadangan secara berkala.
- Minta persetujuan peserta sebelum merekam rapat.

## Batasan yang perlu diketahui

- Whisper dan model suara Apple tidak mengenali siapa yang berbicara. Pakai Tandai pembicara, impor transkrip Teams atau Zoom, atau ElevenLabs.
- Model suara Apple lebih sering salah menulis nama daripada Whisper. Isi daftar peserta sebelum merekam, karena nama di sana ikut diperhatikan. Untuk rapat penting, transkripsikan ulang saat komputer terjangkau.
- Anthropic tidak menyebut batas panjang untuk aksi Tanya Claude. Bila jawaban rapat yang sangat panjang terpotong, Notula mengatakannya; pilih rincian lebih singkat atau pakai salin dan tempel.
- Merekam suara komputer dan jendela mini hanya ada di Chrome dan Edge di komputer.
- Kunci API, bila diisi, tersimpan di browser tanpa enkripsi tambahan. Jangan isi kunci di perangkat bersama.

## Memasang di perangkat

Setelah aplikasi dipublikasikan di alamat HTTPS:

- iPhone dan iPad: buka di Safari, ketuk Bagikan, lalu Tambah ke Layar Utama. Supaya tetap merekam saat diminimalkan, pakai [aplikasi iPhone dan iPad](#aplikasi-iphone-dan-ipad).
- Android: buka di Chrome, ketuk menu, lalu Pasang aplikasi.
- Komputer: buka di Chrome atau Edge, lalu klik ikon pasang di bilah alamat.

## Publikasi ke GitHub Pages

Aplikasi terbit di <https://malegiw.github.io/app-mom/>. Setiap perubahan di cabang `main` dibangun dan diterbitkan otomatis oleh workflow `Deploy`.

Build memakai path relatif dan routing berbasis hash, jadi berjalan di alamat `https://<nama>.github.io/<repo>/` tanpa pengaturan tambahan. Untuk repo lain, nyalakan Pages lebih dulu di Settings > Pages dengan Source: GitHub Actions.

## Tampilan

Arahnya buku catatan notulis dan alat perekam: permukaan tenang, satu warna terang (oranye) yang selalu berarti suara, dan garis rapat sebagai tanda pengenalnya. Semua gaya ada di `src/styles/notula.css`.

Sebagian komponen antarmuka berasal dari [Arc](https://uiarc.dev) (`src/components/arc/`) dan [beUI](https://beui.dev) (`src/components/beui/`). Warna dasarnya mengacu ke Pantone, dan salinannya untuk ekspor ada di `src/lib/brand.ts`:

| Warna | Acuan Pantone | Hex |
| --- | --- | --- |
| Putih | 11-0601 TCX Bright White | `#F4F5F0` |
| Biru | 19-4052 TCX Classic Blue | `#0F4C81` |
| Oranye | Orange 021 C | `#FE5000` |

Nilai hex adalah pendekatan sRGB dari tiap warna. Tema warna lain (Laut, Hutan, Anggur, Kopi, Grafit) hanya mengganti warna biru.

## Susunan kode

```
engine/                Mesin di komputer: Whisper, Claude Code, Wi-Fi, Tailscale
ios/                   Aplikasi iPhone dan iPad: rekaman latar belakang, transkripsi, aksi Pintasan
src/
  components/recorder/ Perekam, jendela mini, tanda momen
  components/meeting/  Transkrip, notulen, peserta, gambar, ekspor, pemutar
  components/arc/      Komponen Arc (tombol, dialog, tab, dan lainnya)
  pages/               Beranda, rapat, pengaturan
  lib/
    recorder.ts        Perekaman mikrofon dan suara komputer
    native.ts          Penghubung ke perekam aplikasi iPhone dan iPad
    safeguard.ts       Menyimpan potongan rekaman selama merekam
    recovery.ts        Menyelamatkan rekaman yang terputus
    engine.ts          Sambungan ke mesin
    device.ts          Transkripsi di iPhone dan iPad
    transcribe.ts      Memilih mesin atau perangkat ini
    claudeApp.ts       Notulen lewat aplikasi Claude dan Pintasan
    minutesPrompt.ts   Petunjuk untuk Claude dan bentuk jawabannya
    timeline.ts        Garis rapat
    search.ts          Pencarian dan saringan
    backup.ts          Cadangan
    i18n.ts            Bahasa antarmuka
    export/            Pembuat berkas Word, Excel, PowerPoint, dan teks
    db.ts              Penyimpanan lokal (IndexedDB lewat Dexie)
tests/                 Pengujian
```

Teknologi: React, TypeScript, Vite, Dexie, `@anthropic-ai/sdk`, `docx`, `exceljs`, `pptxgenjs`, dan `vite-plugin-pwa`.
