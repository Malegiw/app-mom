import { listAssets } from "../db";
import { safeFileName } from "../format";
import { titleOf } from "../i18n";
import { blobToDataUrl } from "../images";
import { getSettings } from "../settings";
import type { Lang, Meeting } from "../types";
import { renderVisualSummary, VISUAL_HEIGHT, VISUAL_WIDTH } from "../visual";
import { EXPORT_INFO, labeler, type ExportBundle, type ExportImage, type ExportKind } from "./common";

export { EXPORT_INFO, exportDescription, type ExportKind } from "./common";

/** Files speak the language of the minutes. A meeting without minutes uses the language set for new ones. */
export const documentLanguage = (meeting: Meeting): Lang => (meeting.minutes ? (meeting.minutes.language ?? "id") : getSettings().language);

/** Collects the meeting, its pictures, and the visual summary into one bundle for the file builders. */
export async function gatherBundle(meeting: Meeting, organization: string): Promise<ExportBundle> {
  const assets = await listAssets(meeting.id, "image");
  const images: ExportImage[] = [];
  const drawings: ExportImage[] = [];
  for (const asset of assets) {
    (asset.generated ? drawings : images).push({
      name: asset.name,
      caption: asset.caption,
      dataUrl: await blobToDataUrl(asset.blob),
      width: asset.width,
      height: asset.height,
      type: asset.mime === "image/png" ? "png" : "jpg",
    });
  }
  const language = documentLanguage(meeting);
  const L = labeler(language);
  const visualBlob = await renderVisualSummary(meeting, language);
  const visual: ExportImage | null = visualBlob
    ? {
        name: L("Ringkasan visual", "Visual summary"),
        caption: L("Ringkasan visual rapat", "Visual summary of the meeting"),
        dataUrl: await blobToDataUrl(visualBlob),
        width: VISUAL_WIDTH,
        height: VISUAL_HEIGHT,
        type: "png",
      }
    : null;
  return { meeting: { ...meeting, title: titleOf(meeting, language) }, images, visual, drawings, organization, language };
}

/** Builds the file. Each format's library is loaded on first use so the app itself stays light. */
export async function buildExport(kind: ExportKind, bundle: ExportBundle): Promise<Blob> {
  const { mime } = EXPORT_INFO[kind];
  if (kind === "docx") {
    const [{ buildDocx }, { Packer }] = await Promise.all([import("./docx"), import("docx")]);
    const blob = await Packer.toBlob(buildDocx(bundle));
    return new Blob([blob], { type: mime });
  }
  if (kind === "xlsx") {
    const { buildWorkbook } = await import("./xlsx");
    const buffer = await buildWorkbook(bundle).xlsx.writeBuffer();
    return new Blob([buffer], { type: mime });
  }
  const { buildPptx } = await import("./pptx");
  const data = (await buildPptx(bundle).write({ outputType: "arraybuffer" })) as ArrayBuffer;
  return new Blob([data], { type: mime });
}

export function exportFileName(meeting: Meeting, kind: ExportKind): string {
  return `${labeler(documentLanguage(meeting))("Notulen", "Minutes")}-${safeFileName(titleOf(meeting, documentLanguage(meeting)))}-${meeting.date}.${EXPORT_INFO[kind].extension}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Safari needs the URL to outlive the click by a moment.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function exportMeeting(kind: ExportKind, meeting: Meeting, organization: string): Promise<string> {
  const bundle = await gatherBundle(meeting, organization);
  const blob = await buildExport(kind, bundle);
  const fileName = exportFileName(meeting, kind);
  downloadBlob(blob, fileName);
  return fileName;
}
