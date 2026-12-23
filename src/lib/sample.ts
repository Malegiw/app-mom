import { BRAND, hex } from "./brand";
import { todayISO } from "./format";
import { t, uiLang } from "./i18n";
import { canvasToBlob } from "./images";
import { uid, type Meeting } from "./types";

/**
 * A made-up meeting, so the app can be explored (and the exports tried) before recording anything.
 * Every name and figure here is fictional.
 */
export function buildSampleMeeting(now = new Date()): Meeting {
  const stamp = now.getTime();
  const language = uiLang();
  const lines: [number, string, string][] = [
    [4, "Rina Wulandari", t("Selamat pagi semuanya, terima kasih sudah bergabung. Hari ini kita koordinasi persiapan peluncuran aplikasi pemesanan versi dua. Agenda kita tiga: status pengembangan, rencana uji coba pengguna, dan jadwal peluncuran.", "Good morning everyone, thanks for joining. Today we are coordinating the launch of version two of the ordering app. There are three items: development status, the user testing plan, and the launch date.")],
    [31, "Bagus Pratama", t("Dari tim pengembangan, fitur pembayaran dan riwayat pesanan sudah selesai. Yang masih berjalan adalah notifikasi, perkiraan saya selesai Rabu depan. Ada satu kendala, waktu muat halaman utama masih sekitar empat detik di ponsel kelas menengah.", "From the development team, payments and order history are finished. Notifications are still in progress, I expect them to be done next Wednesday. There is one problem, the home page still takes about four seconds to load on mid-range phones.")],
    [68, "Rina Wulandari", t("Empat detik terlalu lama. Targetnya berapa?", "Four seconds is too long. What is the target?")],
    [74, "Bagus Pratama", t("Target kita di bawah dua detik. Saya usul gambar produk dikompres dan daftar dimuat bertahap. Butuh kira-kira tiga hari kerja.", "Our target is under two seconds. I suggest we compress the product images and load the list in steps. It needs about three working days.")],
    [96, "Sari Dewi", t("Dari sisi desain saya setuju. Saya bisa siapkan ukuran gambar baru paling lambat Senin, supaya tim pengembangan tidak menunggu.", "I agree from the design side. I can have the new image sizes ready by Monday, so the development team does not have to wait.")],
    [118, "Andi Nugroho", t("Untuk uji coba pengguna, saya sudah dapat dua belas calon peserta dari pelanggan lama. Saya usul uji coba dua hari, Kamis dan Jumat minggu depan, masing-masing enam orang.", "For user testing, I have found twelve candidates among our existing customers. I suggest two days of testing, Thursday and Friday next week, six people each day.")],
    [149, "Rina Wulandari", t("Baik. Apakah dua belas orang cukup mewakili?", "Good. Are twelve people representative enough?")],
    [156, "Andi Nugroho", t("Cukup untuk menemukan masalah utama. Kalau hasilnya banyak temuan, kita tambah satu putaran lagi dengan peserta baru.", "Enough to find the main problems. If we find a lot, we add one more round with new participants.")],
    [178, "Sari Dewi", t("Saya minta skenario uji cobanya mencakup alur pembayaran, karena itu yang paling banyak berubah.", "I would like the test scenarios to cover the payment flow, because that changed the most.")],
    [192, "Rina Wulandari", t("Setuju, masukkan alur pembayaran. Sekarang soal jadwal. Rencana awal peluncuran tanggal satu, tapi dengan perbaikan kecepatan dan uji coba, saya khawatir terlalu mepet.", "Agreed, include the payment flow. Now the schedule. The original launch date is the first, but with the speed work and the testing I am worried that is too tight.")],
    [221, "Bagus Pratama", t("Saya usul mundur satu minggu. Dengan begitu ada waktu memperbaiki temuan uji coba sebelum rilis.", "I suggest we move it back one week. That gives us time to fix what the testing finds before the release.")],
    [238, "Andi Nugroho", t("Tim pemasaran bisa menyesuaikan, asal tanggal barunya pasti paling lambat akhir minggu ini karena materi promosi harus dicetak.", "Marketing can adjust, as long as the new date is settled by the end of this week, because the promotional material has to be printed.")],
    [259, "Rina Wulandari", t("Kalau begitu kita putuskan: peluncuran mundur satu minggu menjadi tanggal delapan. Perbaikan kecepatan jadi prioritas pertama, dan uji coba pengguna jalan Kamis dan Jumat minggu depan.", "Then we have decided: the launch moves back one week to the eighth. The speed work is the first priority, and user testing runs on Thursday and Friday next week.")],
    [287, "Rina Wulandari", t("Saya rangkum tindak lanjutnya. Bagus menyelesaikan notifikasi dan perbaikan kecepatan, Sari menyiapkan gambar hari Senin, Andi menyusun skenario dan mengundang peserta. Kita bertemu lagi Jumat depan untuk membahas hasil uji coba. Terima kasih semuanya.", "Let me sum up the follow-ups. Bagus finishes notifications and the speed work, Sari prepares the images on Monday, Andi writes the scenarios and invites the participants. We meet again next Friday to discuss the test results. Thank you, everyone.")],
  ];

  return {
    id: uid(),
    title: t("Koordinasi peluncuran aplikasi pemesanan versi 2", "Launch coordination for ordering app version 2"),
    date: todayISO(now),
    startTime: "09:00",
    endTime: "09:06",
    platform: "teams",
    location: t("Microsoft Teams, ruang Proyek Aplikasi", "Microsoft Teams, App Project channel"),
    organizer: "Rina Wulandari",
    notetaker: "Notula",
    attendees: [
      { id: uid(), name: "Rina Wulandari", role: t("Manajer produk", "Product manager"), org: t("Tim Produk", "Product team"), present: true },
      { id: uid(), name: "Bagus Pratama", role: t("Pimpinan pengembangan", "Development lead"), org: t("Tim Teknologi", "Technology team"), present: true },
      { id: uid(), name: "Sari Dewi", role: t("Desainer produk", "Product designer"), org: t("Tim Desain", "Design team"), present: true },
      { id: uid(), name: "Andi Nugroho", role: t("Riset dan pemasaran", "Research and marketing"), org: t("Tim Pemasaran", "Marketing team"), present: true },
      { id: uid(), name: "Dimas Saputra", role: t("Dukungan pelanggan", "Customer support"), org: t("Tim Layanan", "Service team"), present: false },
    ],
    segments: lines.map(([start, speaker, text]) => ({ id: uid(), start, speaker, text })),
    minutes: {
      topic: t("Koordinasi kesiapan peluncuran aplikasi pemesanan versi 2: status pengembangan, uji coba pengguna, dan jadwal rilis.", "Launch readiness of ordering app version 2: development status, user testing, and the release date."),
      opening:
        t("Rapat dibuka oleh Rina Wulandari selaku manajer produk. Ia menyampaikan tiga agenda: status pengembangan, rencana uji coba pengguna, dan jadwal peluncuran.", "Rina Wulandari, the product manager, opened the meeting and named three agenda items: development status, the user testing plan, and the launch date."),
      objectives: [
        t("Mengetahui status terakhir pengembangan dan kendala yang tersisa", "Hear the latest development status and the remaining problems"),
        t("Menyepakati rencana uji coba pengguna", "Agree on the user testing plan"),
        t("Memastikan jadwal peluncuran yang realistis", "Settle on a realistic launch date"),
      ],
      discussion: [
        {
          heading: t("Status pengembangan dan kecepatan aplikasi", "Development status and app speed"),
          at: 31,
          pointTimes: [74, 74, 96],
          summary:
            t("Fitur pembayaran dan riwayat pesanan sudah selesai, sedangkan notifikasi diperkirakan selesai Rabu depan. Kendala utama adalah waktu muat halaman utama yang masih sekitar empat detik di ponsel kelas menengah, dua kali lipat dari target.", "Payments and order history are finished, and notifications are expected next Wednesday. The main problem is the home page, which still takes about four seconds to load on mid-range phones, twice the target."),
          points: [
            t("Target waktu muat halaman utama di bawah dua detik", "The home page should load in under two seconds"),
            t("Bagus mengusulkan kompresi gambar produk dan pemuatan daftar secara bertahap, perkiraan tiga hari kerja", "Bagus suggested compressing the product images and loading the list in steps, about three working days"),
            t("Sari menyiapkan ukuran gambar baru paling lambat Senin agar pengembangan tidak tertunda", "Sari prepares the new image sizes by Monday so development is not held up"),
          ],
        },
        {
          heading: t("Rencana uji coba pengguna", "User testing plan"),
          at: 118,
          pointTimes: [118, 178, 156],
          summary:
            t("Andi sudah mendapatkan dua belas calon peserta dari pelanggan lama dan mengusulkan uji coba selama dua hari. Jumlah itu dinilai cukup untuk menemukan masalah utama, dengan opsi putaran tambahan bila temuannya banyak.", "Andi has found twelve candidates among existing customers and suggested two days of testing. That number was considered enough to find the main problems, with the option of another round if there are many findings."),
          points: [
            t("Uji coba Kamis dan Jumat minggu depan, enam peserta per hari", "Testing on Thursday and Friday next week, six participants per day"),
            t("Skenario wajib mencakup alur pembayaran karena paling banyak berubah", "The scenarios must cover the payment flow, because it changed the most"),
            t("Putaran tambahan dengan peserta baru bila temuan banyak", "Another round with new participants if there are many findings"),
          ],
        },
        {
          heading: t("Jadwal peluncuran", "Launch date"),
          at: 192,
          pointTimes: [221, 238],
          summary:
            t("Jadwal awal tanggal satu dinilai terlalu mepet karena ada perbaikan kecepatan dan uji coba. Bagus mengusulkan mundur satu minggu, dan tim pemasaran dapat menyesuaikan selama tanggal baru dipastikan paling lambat akhir minggu ini.", "The original date, the first, was considered too tight because of the speed work and the testing. Bagus suggested moving it back one week, and marketing can adjust as long as the new date is settled by the end of this week."),
          points: [
            t("Mundur satu minggu memberi waktu memperbaiki temuan uji coba sebelum rilis", "One more week gives time to fix what the testing finds before the release"),
            t("Materi promosi harus dicetak, sehingga tanggal perlu segera pasti", "Promotional material has to be printed, so the date must be settled soon"),
          ],
        },
      ],
      decisions: [
        t("Peluncuran mundur satu minggu menjadi tanggal 8", "The launch moves back one week to the 8th"),
        t("Perbaikan kecepatan halaman utama menjadi prioritas pertama", "The speed of the home page is the first priority"),
        t("Uji coba pengguna dilaksanakan Kamis dan Jumat minggu depan dengan 12 peserta", "User testing runs on Thursday and Friday next week with 12 participants"),
      ],
      decisionTimes: [259, 259, 259],
      actionItems: [
        { task: t("Menyelesaikan fitur notifikasi", "Finish the notifications feature"), owner: "Bagus Pratama", due: t("Rabu depan", "Next Wednesday"), at: 287 },
        { task: t("Memperbaiki waktu muat halaman utama hingga di bawah dua detik", "Bring the home page loading time under two seconds"), owner: "Bagus Pratama", due: t("Sebelum uji coba", "Before testing"), at: 287 },
        { task: t("Menyiapkan ukuran gambar produk yang baru", "Prepare the new product image sizes"), owner: "Sari Dewi", due: t("Senin", "Monday"), at: 96 },
        { task: t("Menyusun skenario uji coba, termasuk alur pembayaran", "Write the test scenarios, including the payment flow"), owner: "Andi Nugroho", due: t("Rabu depan", "Next Wednesday"), at: 287 },
        { task: t("Mengundang 12 peserta uji coba", "Invite the 12 test participants"), owner: "Andi Nugroho", due: t("Rabu depan", "Next Wednesday"), at: 287 },
        { task: t("Menginformasikan tanggal peluncuran baru ke tim pemasaran", "Tell the marketing team the new launch date"), owner: "Rina Wulandari", due: t("Akhir minggu ini", "End of this week"), at: 238 },
      ],
      openQuestions: [{ text: t("Apakah perlu putaran uji coba kedua dengan peserta baru, bergantung pada jumlah temuan di putaran pertama", "Whether a second round of testing with new participants is needed, depending on the findings of the first"), at: 156 }],
      summary:
        t("Pengembangan hampir selesai dengan satu kendala kecepatan yang akan diperbaiki lebih dulu. Uji coba pengguna berjalan minggu depan, dan peluncuran disepakati mundur satu minggu menjadi tanggal 8. Rapat berikutnya Jumat depan untuk membahas hasil uji coba.", "Development is nearly finished, with one speed problem to be fixed first. User testing runs next week, and the launch was moved back one week to the 8th. The next meeting is next Friday, to discuss the test results."),
      generatedAt: stamp,
      source: "manual",
      language,
    },
    marks: [
      { id: uid(), at: 74, kind: "important" },
      { id: uid(), at: 156, kind: "question" },
      { id: uid(), at: 262, kind: "decision" },
      { id: uid(), at: 290, kind: "action" },
    ],
    durationSec: 330,
    language,
    createdAt: stamp,
    updatedAt: stamp,
    isSample: true,
  };
}

export const sampleImageCaption = () => t("Sketsa jadwal di papan tulis: perbaikan kecepatan, uji coba pengguna, lalu peluncuran tanggal 8.", "Whiteboard sketch of the schedule: speed work, user testing, then the launch on the 8th.");

/** A small whiteboard-style sketch of the launch timeline, so the sample has a picture to show. */
export async function drawSampleImage(): Promise<{ blob: Blob; width: number; height: number }> {
  const width = 1200;
  const height = 675;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("Gambar contoh tidak bisa dibuat.", "The sample picture could not be made."));

  ctx.fillStyle = "#fbfbf8";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = hex(BRAND.border);
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, width - 10, height - 10);

  ctx.fillStyle = hex(BRAND.ink);
  ctx.font = '500 44px "Geist Variable", system-ui, sans-serif';
  ctx.fillText(t("Jadwal menuju peluncuran", "The way to launch"), 70, 110);

  const steps: [string, string, string][] = [
    [t("Senin", "Monday"), t("Gambar baru siap", "New images ready"), BRAND.blue],
    [t("Rabu", "Wednesday"), t("Notifikasi selesai", "Notifications done"), BRAND.blue],
    [t("Kamis, Jumat", "Thursday, Friday"), t("Uji coba pengguna", "User testing"), BRAND.orange],
    [t("Tanggal 8", "The 8th"), t("Peluncuran", "Launch"), BRAND.orange],
  ];
  const y = 330;
  const startX = 150;
  const stepGap = (width - startX * 2) / (steps.length - 1);
  ctx.strokeStyle = hex(BRAND.ink);
  ctx.lineWidth = 6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(startX, y);
  ctx.lineTo(width - startX, y);
  ctx.stroke();

  steps.forEach(([when, what, color], index) => {
    const x = startX + stepGap * index;
    ctx.beginPath();
    ctx.arc(x, y, 26, 0, Math.PI * 2);
    ctx.fillStyle = hex(color);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = hex(BRAND.ink);
    ctx.font = '500 30px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(when, x, y - 60);
    ctx.fillStyle = hex(BRAND.textSecondary);
    ctx.font = '400 26px "Inter Variable", system-ui, sans-serif';
    ctx.fillText(what, x, y + 80);
  });
  ctx.textAlign = "left";

  ctx.fillStyle = hex(BRAND.orangeStrong);
  ctx.font = '500 30px "Inter Variable", system-ui, sans-serif';
  ctx.fillText(t("Target waktu muat: di bawah 2 detik", "Loading time target: under 2 seconds"), 70, 560);

  const blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
  return { blob, width, height };
}
