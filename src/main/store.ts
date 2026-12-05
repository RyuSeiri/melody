import { app, safeStorage } from "electron";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { Playlist, ProviderId, Settings, Song } from "../shared/types";

interface LocalPlaylist {
  id: string;
  name: string;
  songs: Song[];
}

interface SealedValue {
  encrypted: boolean;
  payload: string;
}

interface StoreData {
  settings: Settings;
  /** Per-platform login credentials, sealed with Windows DPAPI via safeStorage when available. */
  accounts: Partial<Record<ProviderId, SealedValue>>;
  devices: Record<string, string>;
  libraryFolders: string[];
  playlists: LocalPlaylist[];
}

const DEFAULTS: StoreData = {
  settings: {
    volume: 0.8,
    quality: "exhigh",
    repeat: "list",
    searchProvider: "netease",
    theme: "dark",
    language: "en",
  },
  accounts: {},
  devices: {},
  libraryFolders: [],
  playlists: [],
};

/** Songs saved by the QQ-only 0.1.0 build carried `qqMid`/`qqMediaMid` fields. */
function migrateSong(
  song: Song & {
    qqMid?: string;
    qqMediaMid?: string;
    qqId?: number;
    fee?: number;
  },
): Song {
  if (song.source !== "qq" || song.id || !song.qqMid) return song;
  const { qqMid, qqMediaMid, qqId, fee, ...rest } = song;
  return {
    ...rest,
    id: qqMid,
    vip: fee === 1,
    extra: { mediaMid: qqMediaMid, songId: qqId },
  };
}

/** JSON file store in the per-user app data folder, written atomically. */
export class Store {
  private data: StoreData;
  private readonly file: string;

  constructor(file = path.join(app.getPath("userData"), "melody.json")) {
    this.file = file;
    this.data = structuredClone(DEFAULTS);
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      this.data = {
        ...this.data,
        ...parsed,
        settings: { ...DEFAULTS.settings, ...parsed.settings },
        accounts: { ...parsed.accounts },
        devices: { ...parsed.devices },
      };
      // 0.1.0 stored a single QQ account and GUID at the top level.
      if (parsed.qqAccount && !this.data.accounts.qq)
        this.data.accounts.qq = parsed.qqAccount;
      if (parsed.qqGuid && !this.data.devices.qqGuid)
        this.data.devices.qqGuid = parsed.qqGuid;
      delete (this.data as unknown as Record<string, unknown>).qqAccount;
      delete (this.data as unknown as Record<string, unknown>).qqGuid;
      this.data.playlists = (this.data.playlists ?? []).map((p) => ({
        ...p,
        songs: p.songs.map(migrateSong),
      }));
    } catch {
      // first launch or unreadable file: start from defaults
    }
  }

  private save(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get settings(): Settings {
    return { ...this.data.settings };
  }

  updateSettings(patch: Partial<Settings>): Settings {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
    return this.settings;
  }

  device(name: string, generate: () => string): string {
    if (!this.data.devices[name]) {
      this.data.devices[name] = generate();
      this.save();
    }
    return this.data.devices[name];
  }

  account<T>(provider: ProviderId): T | undefined {
    const stored = this.data.accounts[provider];
    if (!stored) return undefined;
    try {
      const json = stored.encrypted
        ? safeStorage.decryptString(Buffer.from(stored.payload, "base64"))
        : stored.payload;
      return JSON.parse(json);
    } catch {
      return undefined;
    }
  }

  setAccount(provider: ProviderId, value: unknown): void {
    if (value === undefined) {
      delete this.data.accounts[provider];
    } else {
      const json = JSON.stringify(value);
      this.data.accounts[provider] = safeStorage.isEncryptionAvailable()
        ? {
            encrypted: true,
            payload: safeStorage.encryptString(json).toString("base64"),
          }
        : { encrypted: false, payload: json };
    }
    this.save();
  }

  get libraryFolders(): string[] {
    return [...this.data.libraryFolders];
  }

  set libraryFolders(folders: string[]) {
    this.data.libraryFolders = [...new Set(folders)];
    this.save();
  }

  // MARK: local playlists

  listPlaylists(): Playlist[] {
    return this.data.playlists.map((p) => ({
      id: p.id,
      name: p.name,
      source: "local",
      count: p.songs.length,
      cover: p.songs.find((s) => s.cover)?.cover,
      owned: true,
    }));
  }

  private playlist(id: string): LocalPlaylist {
    const found = this.data.playlists.find((p) => p.id === id);
    if (!found) throw new Error("歌单不存在");
    return found;
  }

  createPlaylist(name: string): Playlist {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("歌单名称不能为空");
    const playlist: LocalPlaylist = {
      id: `local:${crypto.randomUUID()}`,
      name: trimmed,
      songs: [],
    };
    this.data.playlists.push(playlist);
    this.save();
    return {
      id: playlist.id,
      name: playlist.name,
      source: "local",
      count: 0,
      owned: true,
    };
  }

  renamePlaylist(id: string, name: string): void {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("歌单名称不能为空");
    this.playlist(id).name = trimmed;
    this.save();
  }

  deletePlaylist(id: string): void {
    this.data.playlists = this.data.playlists.filter((p) => p.id !== id);
    this.save();
  }

  playlistSongs(id: string): Song[] {
    return [...this.playlist(id).songs];
  }

  /** Returns how many songs were newly added (duplicates are skipped). */
  addSongs(id: string, songs: Song[]): number {
    const playlist = this.playlist(id);
    const keys = new Set(playlist.songs.map((s) => s.key));
    const fresh = songs.filter((s) => !keys.has(s.key) && keys.add(s.key));
    playlist.songs.push(...fresh);
    this.save();
    return fresh.length;
  }

  removeSong(id: string, key: string): void {
    const playlist = this.playlist(id);
    playlist.songs = playlist.songs.filter((s) => s.key !== key);
    this.save();
  }
}
