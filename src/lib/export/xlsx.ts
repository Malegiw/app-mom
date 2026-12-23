import ExcelJS from "exceljs";
import { APP_CREDIT, BRAND } from "../brand";
import { formatClock } from "../format";
import { fitBox } from "../images";
import { labeler, metaRows, namedAttendees, subtitleLine, withClock, type ExportBundle, type ExportImage } from "./common";

const argb = (value: string) => `FF${value}`;
const thin = { style: "thin" as const, color: { argb: argb(BRAND.border) } };
const allBorders = { top: thin, left: thin, bottom: thin, right: thin };
const FONT = "Calibri";

function styleHeader(row: ExcelJS.Row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { name: FONT, bold: true, color: { argb: argb(BRAND.white) }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(BRAND.blue) } };
    cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
    cell.border = allBorders;
  });
}

function styleBody(row: ExcelJS.Row, centerFirst = true) {
  row.eachCell({ includeEmpty: true }, (cell, column) => {
    cell.font = { name: FONT, size: 11, color: { argb: argb(BRAND.ink) } };
    cell.alignment = { vertical: "top", horizontal: centerFirst && column === 1 ? "center" : "left", wrapText: true };
    cell.border = allBorders;
  });
}

/** A plain data sheet: one header row, frozen and filterable, then the records. */
function addTableSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: { header: string; width: number }[],
  rows: (string | number)[][],
  emptyNote: string,
) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map((column) => ({ width: column.width }));
  styleHeader(sheet.addRow(columns.map((column) => column.header)));
  if (rows.length === 0) {
    const row = sheet.addRow([emptyNote]);
    row.getCell(1).font = { name: FONT, italic: true, color: { argb: argb(BRAND.textMuted) } };
    sheet.mergeCells(2, 1, 2, columns.length);
    return sheet;
  }
  rows.forEach((values) => styleBody(sheet.addRow(values)));
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return sheet;
}

function placeImage(workbook: ExcelJS.Workbook, sheet: ExcelJS.Worksheet, image: ExportImage, row: number, maxWidth: number, maxHeight: number): number {
  const size = fitBox(image.width, image.height, maxWidth, maxHeight);
  const id = workbook.addImage({ base64: image.dataUrl, extension: image.type === "png" ? "png" : "jpeg" });
  sheet.addImage(id, { tl: { col: 0, row: row - 1 }, ext: { width: Math.round(size.width), height: Math.round(size.height) } });
  // Default rows are 20 px tall: step past the picture, plus one row of air.
  return row + Math.ceil(size.height / 20) + 1;
}

export function buildWorkbook(bundle: ExportBundle): ExcelJS.Workbook {
  const { meeting, images, visual, drawings, organization } = bundle;
  const lang = bundle.language ?? "id";
  const L = labeler(lang);
  const clock = (at: number | null | undefined) => (at === null || at === undefined ? "" : formatClock(at));
  const minutes = meeting.minutes;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = APP_CREDIT;
  workbook.company = organization;
  workbook.title = `${L("Notulen rapat", "Meeting minutes")}: ${meeting.title}`;
  workbook.created = new Date(meeting.createdAt);
  workbook.modified = new Date(meeting.updatedAt);

  // Sheet 1: the minutes at a glance.
  const summary = workbook.addWorksheet(L("Ringkasan", "Summary"), { views: [{ showGridLines: false }] });
  summary.columns = [{ width: 26 }, { width: 96 }];

  const title = summary.addRow([meeting.title]);
  summary.mergeCells(title.number, 1, title.number, 2);
  title.height = 34;
  title.getCell(1).font = { name: FONT, size: 20, bold: true, color: { argb: argb(BRAND.blue) } };
  title.getCell(1).alignment = { vertical: "middle" };

  const subtitle = summary.addRow([`${L("Notulen rapat", "Meeting minutes")}  |  ${subtitleLine(meeting, lang)}${organization ? `  |  ${organization}` : ""}`]);
  summary.mergeCells(subtitle.number, 1, subtitle.number, 2);
  subtitle.getCell(1).font = { name: FONT, size: 11, color: { argb: argb(BRAND.textSecondary) } };
  subtitle.getCell(1).border = { bottom: { style: "medium", color: { argb: argb(BRAND.orange) } } };
  subtitle.getCell(2).border = { bottom: { style: "medium", color: { argb: argb(BRAND.orange) } } };
  summary.addRow([]);

  const pair = (label: string, value: string) => {
    const row = summary.addRow([label, value]);
    row.getCell(1).font = { name: FONT, bold: true, color: { argb: argb(BRAND.ink) } };
    row.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: argb(BRAND.blueSoft) } };
    row.getCell(2).font = { name: FONT, color: { argb: argb(BRAND.ink) } };
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { vertical: "top", wrapText: true };
      cell.border = allBorders;
    });
  };
  const section = (label: string) => {
    summary.addRow([]);
    const row = summary.addRow([label]);
    summary.mergeCells(row.number, 1, row.number, 2);
    row.getCell(1).font = { name: FONT, size: 13, bold: true, color: { argb: argb(BRAND.blue) } };
  };

  metaRows(meeting, lang).forEach(([label, value]) => pair(label, value));

  if (minutes) {
    section(L("Pembukaan", "Opening"));
    pair(L("Topik", "Topic"), minutes.topic || "-");
    pair(L("Pembukaan", "Opening"), minutes.opening || "-");
    section(L("Tujuan", "Objectives"));
    if (minutes.objectives.length === 0) pair(L("Tujuan", "Objectives"), "-");
    minutes.objectives.forEach((item, index) => pair(`${L("Tujuan", "Objective")} ${index + 1}`, item));
    const open = minutes.openQuestions ?? [];
    if (open.length > 0) section(L("Pertanyaan terbuka", "Open questions"));
    open.forEach((item, index) => pair(`${L("Pertanyaan", "Question")} ${index + 1}`, withClock(item.text, item.at)));
    section(L("Rangkuman", "Summary"));
    pair(L("Rangkuman", "Summary"), minutes.summary || "-");
    pair(L("Jumlah keputusan", "Decisions made"), String(minutes.decisions.length));
    pair(L("Jumlah tindak lanjut", "Follow-ups assigned"), String(minutes.actionItems.length));
  } else {
    section(L("Notulen", "Minutes"));
    pair("Status", L("Notulen belum dibuat untuk rapat ini.", "Minutes have not been written for this meeting yet."));
  }

  // Sheets 2 to 6: one record per row, ready to filter and sort.
  addTableSheet(
    workbook,
    L("Pembahasan", "Discussion"),
    [
      { header: L("No", "No."), width: 6 },
      { header: L("Topik", "Topic"), width: 34 },
      { header: L("Ringkasan", "Summary"), width: 70 },
      { header: L("Poin penting", "Key points"), width: 70 },
      { header: L("Waktu", "Time"), width: 12 },
    ],
    (minutes?.discussion ?? []).map((item, index) => [index + 1, item.heading, item.summary, item.points.map((point) => `• ${point}`).join("\n"), clock(item.at)]),
    L("Belum ada pembahasan.", "No discussion recorded."),
  );

  addTableSheet(
    workbook,
    L("Keputusan", "Decisions"),
    [
      { header: L("No", "No."), width: 6 },
      { header: L("Keputusan", "Decisions"), width: 110 },
      { header: L("Waktu", "Time"), width: 12 },
    ],
    (minutes?.decisions ?? []).map((item, index) => [index + 1, item, clock(minutes?.decisionTimes?.[index])]),
    L("Belum ada keputusan.", "No decisions recorded."),
  );

  const actions = addTableSheet(
    workbook,
    L("Tindak lanjut", "Follow-ups"),
    [
      { header: L("No", "No."), width: 6 },
      { header: L("Tugas", "Task"), width: 64 },
      { header: L("Penanggung jawab", "Owner"), width: 28 },
      { header: L("Tenggat", "Due"), width: 22 },
      { header: "Status", width: 18 },
      { header: L("Catatan", "Notes"), width: 36 },
      { header: L("Waktu", "Time"), width: 12 },
    ],
    (minutes?.actionItems ?? []).map((item, index) => [index + 1, item.task, item.owner || "-", item.due || "-", item.done ? L("Selesai", "Done") : L("Belum mulai", "Not started"), "", clock(item.at)]),
    L("Belum ada tindak lanjut.", "No follow-ups recorded."),
  );
  const actionCount = minutes?.actionItems.length ?? 0;
  for (let row = 2; row < 2 + actionCount; row += 1) {
    actions.getCell(row, 5).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [L('"Belum mulai,Berjalan,Selesai,Tertunda"', '"Not started,In progress,Done,On hold"')],
    };
  }

  addTableSheet(
    workbook,
    L("Daftar hadir", "Attendance"),
    [
      { header: L("No", "No."), width: 6 },
      { header: L("Nama", "Name"), width: 34 },
      { header: L("Jabatan atau peran", "Role"), width: 32 },
      { header: L("Instansi", "Organization"), width: 32 },
      { header: L("Kehadiran", "Attendance"), width: 16 },
    ],
    namedAttendees(meeting).map((attendee, index) => [index + 1, attendee.name, attendee.role || "-", attendee.org || "-", attendee.present ? L("Hadir", "Present") : L("Tidak hadir", "Absent")]),
    L("Daftar hadir belum diisi.", "Attendance has not been filled in."),
  );

  const transcript = workbook.addWorksheet(L("Transkrip", "Transcript"), { views: [{ state: "frozen", ySplit: 1 }] });
  transcript.columns = [{ width: 12 }, { width: 26 }, { width: 120 }];
  styleHeader(transcript.addRow([L("Waktu", "Time"), L("Pembicara", "Speaker"), L("Ucapan", "Words")]));
  meeting.segments.forEach((segment) => {
    styleBody(transcript.addRow([segment.start !== null ? formatClock(segment.start) : "", segment.speaker, segment.text]));
  });
  if (meeting.segments.length > 0) transcript.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 3 } };

  // Sheet 7: the pictures, each with its caption.
  if (visual || drawings.length > 0 || images.length > 0) {
    const gallery = workbook.addWorksheet(L("Gambar", "Pictures"), { views: [{ showGridLines: false }] });
    gallery.columns = [{ width: 120 }];
    let row = 1;
    const caption = (text: string, bold = false) => {
      const cell = gallery.getCell(row, 1);
      cell.value = text;
      cell.font = { name: FONT, size: bold ? 13 : 11, bold, italic: !bold, color: { argb: argb(bold ? BRAND.blue : BRAND.textSecondary) } };
      cell.alignment = { wrapText: true, vertical: "top" };
      row += 1;
    };
    if (visual) {
      caption(L("Ringkasan visual", "Visual summary"), true);
      row = placeImage(workbook, gallery, visual, row, 800, 450);
    }
    drawings.forEach((image, index) => {
      caption(`${L("Ilustrasi", "Illustration")} ${index + 1}. ${image.caption || image.name}`, false);
      row = placeImage(workbook, gallery, image, row, 800, 450);
    });
    images.forEach((image, index) => {
      caption(`${L("Gambar", "Picture")} ${index + 1}. ${image.caption || image.name}`, false);
      row = placeImage(workbook, gallery, image, row, 720, 480);
    });
  }

  return workbook;
}
