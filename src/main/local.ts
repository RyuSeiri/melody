import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import type { LyricResult, Song } from "../shared/types";

export const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".flac",
  ".m4a",
  ".aac",
  ".ogg",
  ".oga",
  ".opus",
  ".wav",
  ".webm",
]);

interface CacheEntry {
  mtimeMs: number;
  size: number;
  song: Song;
}

type MusicMetadata = typeof import("music-metadata", {
  with: { "resolution-mode": "import" },
});
let metadataModule: Promise<MusicMetadata> | undefined;
// music-metadata is ESM-only; load it lazily through dynamic import from this CommonJS module.
const loadMetadata = (): Promise<MusicMetadata> =>
  (metadataModule ??= import("music-metadata"));

/** Decodes text files that may be UTF-8 (with/without BOM), UTF-16 or GBK (common for Chinese LRC). */
export function decodeText(buffer: Buffer): string {
  if (buffer[0] === 0xff && buffer[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(buffer.subarray(2));
  if (buffer[0] === 0xfe && buffer[1] === 0xff)
    return new TextDecoder("utf-16be").decode(buffer.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true })
      .decode(buffer)
      .replace(/^\uFEFF/, "");
  } catch {
    try {
      return new TextDecoder("gbk").decode(buffer);
    } catch {
      return buffer.toString("latin1");
    }
  }
}

function formatLRCTime(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
}

export async function walkAudioFiles(folder: string): Promise<string[]> {
  const result: string[] = [];
  const queue = [folder];
  const visited = new Set<string>();
  while (queue.length) {
    const dir = queue.pop()!;
    let identity: string;
    try {
      identity = await fs.promises.realpath(dir);
    } catch {
      continue;
    }
    if (visited.has(identity.toLowerCase())) continue;
    visited.add(identity.toLowerCase());
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      let isDirectory = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        try {
          isDirectory = (await fs.promises.stat(full)).isDirectory();
        } catch {
          continue;
        }
      }
      if (isDirectory) {
        queue.push(full);
      } else if (
        entry.isFile() &&
        AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
      ) {
        result.push(full);
      }
    }
  }
  return [...new Set(result)].sort((a, b) => a.localeCompare(b, "zh"));
}

export class LocalLibrary {
  private cache: Record<string, CacheEntry> = {};
  private songs: Song[] = [];

  constructor(private readonly cacheFile: string) {
    try {
      this.cache = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      this.songs = Object.values(this.cache).map((e) => e.song);
    } catch {
      this.cache = {};
    }
  }

  cachedSongs(folders: string[]): Song[] {
    return this.sorted(
      this.songs.filter((s) => folders.some((f) => isInside(s.path!, f))),
    );
  }

  async scan(folders: string[]): Promise<Song[]> {
    const files = (await Promise.all(folders.map(walkAudioFiles))).flat();
    const next: Record<string, CacheEntry> = {};
    let index = 0;
    const worker = async (): Promise<void> => {
      while (index < files.length) {
        const file = files[index++];
        try {
          const stat = await fs.promises.stat(file);
          const cached = this.cache[file];
          next[file] =
            cached &&
            cached.mtimeMs === stat.mtimeMs &&
            cached.size === stat.size
              ? cached
              : {
                  mtimeMs: stat.mtimeMs,
                  size: stat.size,
                  song: await this.readSong(file),
                };
        } catch {
          // unreadable file: skip
        }
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    this.cache = next;
    this.songs = Object.values(next).map((e) => e.song);
    await fs.promises
      .writeFile(this.cacheFile, JSON.stringify(next))
      .catch(() => undefined);
    return this.sorted(this.songs);
  }

  private sorted(songs: Song[]): Song[] {
    return [...songs].sort(
      (a, b) =>
        a.artist.localeCompare(b.artist, "zh") ||
        a.album.localeCompare(b.album, "zh") ||
        a.title.localeCompare(b.title, "zh"),
    );
  }

  private async readSong(file: string): Promise<Song> {
    const fallbackTitle = path.basename(file, path.extname(file));
    let title = fallbackTitle;
    let artist = "";
    let album = "";
    let duration = 0;
    try {
      const { parseFile } = await loadMetadata();
      const meta = await parseFile(file, { duration: false, skipCovers: true });
      title = meta.common.title?.trim() || fallbackTitle;
      artist = (
        meta.common.artists?.join(" / ") ||
        meta.common.artist ||
        ""
      ).trim();
      album = (meta.common.album || "").trim();
      duration = Math.round(meta.format.duration ?? 0);
    } catch {
      // keep filename-derived fields
    }
    if (!artist) {
      // "Artist - Title.mp3" naming convention.
      const match = /^(.+?)\s+-\s+(.+)$/.exec(fallbackTitle);
      if (match && title === fallbackTitle) {
        artist = match[1];
        title = match[2];
      }
    }
    return {
      key: `local:${file}`,
      source: "local",
      title,
      artist: artist || "未知歌手",
      album: album || "未知专辑",
      duration,
      path: file,
    };
  }

  async lyric(file: string): Promise<LyricResult> {
    const base = file.slice(0, file.length - path.extname(file).length);
    for (const candidate of [base + ".lrc", base + ".LRC"]) {
      try {
        const lyric = decodeText(await fs.promises.readFile(candidate));
        if (lyric.trim()) return { lyric };
      } catch {
        // try next
      }
    }
    try {
      const { parseFile } = await loadMetadata();
      const meta = await parseFile(file, { skipCovers: true });
      for (const tag of meta.common.lyrics ?? []) {
        const entry = tag as unknown as
          | { text?: string; syncText?: { text: string; timestamp?: number }[] }
          | string;
        if (typeof entry === "string") {
          if (entry.trim()) return { lyric: entry };
          continue;
        }
        if (entry.syncText?.length) {
          return {
            lyric: entry.syncText
              .map((l) => `[${formatLRCTime(l.timestamp ?? 0)}]${l.text}`)
              .join("\n"),
          };
        }
        if (entry.text?.trim()) return { lyric: entry.text };
      }
    } catch {
      // no embedded lyrics
    }
    return {};
  }

  async cover(file: string): Promise<string | null> {
    try {
      const { parseFile } = await loadMetadata();
      const meta = await parseFile(file, { duration: false });
      const picture = meta.common.picture?.[0];
      if (picture) {
        return `data:${picture.format};base64,${Buffer.from(picture.data).toString("base64")}`;
      }
    } catch {
      // fall back to folder art
    }
    const dir = path.dirname(file);
    for (const name of [
      "cover.jpg",
      "folder.jpg",
      "cover.png",
      "front.jpg",
      "Cover.jpg",
      "Folder.jpg",
    ]) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate)) return pathToFileURL(candidate).toString();
    }
    return null;
  }
}

export function isInside(file: string, folder: string): boolean {
  const rel = path.relative(folder, file);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}
