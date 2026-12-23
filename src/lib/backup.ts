import { db } from "./db";
import { t } from "./i18n";
import type { Asset, Meeting } from "./types";

/**
 * One file with every meeting, recording, and picture on this device, to move to another device or
 * keep safe. Settings, access codes, and keys are left out on purpose.
 */
const FORMAT = "notula-backup";
const VERSION = 1;

export type AssetRecord = Omit<Asset, "blob">;

export interface BackupManifest {
  format: typeof FORMAT;
  version: number;
  savedAt: string;
  meetings: Meeting[];
  assets: AssetRecord[];
}

export async function packBackup(meetings: Meeting[], assets: Asset[], onProgress?: (percent: number) => void): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const manifest: BackupManifest = {
    format: FORMAT,
    version: VERSION,
    savedAt: new Date().toISOString(),
    meetings,
    assets: assets.map(({ blob: _blob, ...record }) => record),
  };
  zip.file("notula.json", JSON.stringify(manifest));
  // Sound and pictures are already compressed, so they are stored as they are.
  for (const asset of assets) zip.file(`assets/${asset.id}`, asset.blob, { compression: "STORE", binary: true });
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", streamFiles: true, mimeType: "application/zip" }, (state) => onProgress?.(Math.round(state.percent)));
}

export async function readBackup(file: Blob): Promise<{ manifest: BackupManifest; blobOf: (record: AssetRecord) => Promise<Blob | null> }> {
  const { default: JSZip } = await import("jszip");
  const notBackup = () => new Error(t("Berkas ini bukan cadangan Notula.", "This file is not a Notula backup."));
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => {
    throw notBackup();
  });
  const text = await zip.file("notula.json")?.async("string");
  if (!text) throw notBackup();
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(text) as BackupManifest;
  } catch {
    throw notBackup();
  }
  if (manifest.format !== FORMAT || !Array.isArray(manifest.meetings) || !Array.isArray(manifest.assets)) throw notBackup();
  if (manifest.version > VERSION) throw new Error(t("Cadangan ini dibuat oleh versi Notula yang lebih baru. Perbarui Notula di perangkat ini dulu.", "This backup was made by a newer version of Notula. Update Notula on this device first."));
  return {
    manifest,
    blobOf: async (record) => {
      const bytes = await zip.file(`assets/${record.id}`)?.async("arraybuffer");
      return bytes ? new Blob([bytes], { type: record.mime }) : null;
    },
  };
}

export async function exportBackup(onProgress?: (percent: number) => void): Promise<{ blob: Blob; meetings: number }> {
  const [meetings, assets] = await Promise.all([db.meetings.toArray(), db.assets.toArray()]);
  return { blob: await packBackup(meetings, assets, onProgress), meetings: meetings.length };
}

export interface RestoreResult {
  added: number;
  updated: number;
  /** Meetings left alone because this device already has the same or a newer version. */
  kept: number;
}

/** Adds what this device does not have yet. A meeting that is newer here is never overwritten. */
export async function restoreBackup(file: Blob): Promise<RestoreResult> {
  const { manifest, blobOf } = await readBackup(file);
  const result: RestoreResult = { added: 0, updated: 0, kept: 0 };
  for (const meeting of manifest.meetings) {
    const existing = await db.meetings.get(meeting.id);
    if (existing && existing.updatedAt >= meeting.updatedAt) {
      result.kept += 1;
      continue;
    }
    const assets: Asset[] = [];
    for (const record of manifest.assets.filter((item) => item.meetingId === meeting.id)) {
      if (await db.assets.get(record.id)) continue;
      const blob = await blobOf(record);
      if (blob) assets.push({ ...record, blob });
    }
    await db.transaction("rw", db.meetings, db.assets, async () => {
      await db.meetings.put(meeting);
      await db.assets.bulkPut(assets);
    });
    if (existing) result.updated += 1;
    else result.added += 1;
  }
  return result;
}
