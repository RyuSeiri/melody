import "dotenv/config";
import path from "path";
import { pathToFileURL } from "url";
import { app, BrowserWindow, dialog, ipcMain, session, shell } from "electron";
import {
  PROVIDER_NAMES,
  type AudioQuality,
  type Playlist,
  type ProviderId,
  type ProviderInfo,
  type Settings,
  type Song,
} from "../shared/types";
import { LocalLibrary, isInside } from "./local";
import type { MusicProvider, ProviderStorage } from "./providers/provider";
import { QQProvider } from "./providers/qq";
import { NeteaseProvider } from "./providers/netease";
import { KugouProvider } from "./providers/kugou";
import { BodianProvider } from "./providers/bodian";
import { SpotifyProvider } from "./providers/spotify";
import { AmazonProvider } from "./providers/amazon";
import { AppleProvider } from "./providers/apple";
import { YouTubeProvider } from "./providers/youtube";
import { DeezerProvider } from "./providers/deezer";
import { Store } from "./store";

let mainWindow: BrowserWindow | null = null;

// Development/test runs can use an isolated profile instead of the real %APPDATA%\Melody.
const isolatedUserData = process.env.MELODY_USER_DATA;
if (isolatedUserData) app.setPath("userData", path.resolve(isolatedUserData));

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: "Melody",
    backgroundColor: "#121214",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.setMenu(null);
  void mainWindow.loadFile(
    path.join(__dirname, "..", "web", "renderer", "index.html"),
  );
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

type Handler = (...args: never[]) => unknown;

/** Wraps results so error messages reach the renderer without Electron's "Error invoking remote method" prefix. */
function handle(channel: string, fn: Handler): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
    try {
      return {
        ok: true,
        value: await (fn as (...a: unknown[]) => unknown)(...args),
      };
    } catch (error) {
      return { ok: false, error: (error as Error)?.message ?? String(error) };
    }
  });
}

function registerIPC(store: Store): void {
  const storage = <T>(id: ProviderId): ProviderStorage<T> => ({
    load: () => store.account<T>(id),
    save: (value) => store.setAccount(id, value),
    device: (name, generate) => store.device(name, generate),
  });
  const providers: Record<ProviderId, MusicProvider> = {
    netease: new NeteaseProvider(storage("netease")),
    qq: new QQProvider(storage("qq")),
    kugou: new KugouProvider(storage("kugou")),
    bodian: new BodianProvider(storage("bodian")),
    spotify: new SpotifyProvider(storage("spotify")),
    amazon: new AmazonProvider(storage("amazon")),
    apple: new AppleProvider(storage("apple")),
    youtube: new YouTubeProvider(storage("youtube")),
    deezer: new DeezerProvider(storage("deezer")),
  };
  const provider = (id: unknown): MusicProvider => {
    if (typeof id !== "string" || !Object.hasOwn(providers, id))
      throw new Error("不支持的音乐平台");
    return providers[id as ProviderId];
  };
  const library = new LocalLibrary(
    path.join(app.getPath("userData"), "library-cache.json"),
  );

  const assertLibraryFile = (file: unknown): string => {
    if (
      typeof file !== "string" ||
      !store.libraryFolders.some((folder) => isInside(file, folder))
    ) {
      throw new Error("文件不在音乐库文件夹中，请重新添加该文件夹");
    }
    return file;
  };

  handle("providers", (): ProviderInfo[] =>
    (Object.keys(PROVIDER_NAMES) as ProviderId[]).map((id) => ({
      id,
      name: PROVIDER_NAMES[id],
      cookieLogin: providers[id].cookieLogin,
      qrHint: providers[id].qrHint,
      note: providers[id].note,
      account: providers[id].status(),
    })),
  );

  handle("music:search", (id: ProviderId, keyword: string, page: number) => {
    if (typeof keyword !== "string" || !keyword.trim()) return [];
    return provider(id).search(keyword.trim(), Number(page) || 1);
  });
  handle("music:playback", async (song: Song, quality: AudioQuality) => {
    if (song?.source === "local")
      return { url: pathToFileURL(assertLibraryFile(song.path)).toString() };
    return provider(song?.source).playback(song, quality);
  });
  handle("music:lyric", (song: Song) => {
    if (song?.source === "local")
      return library.lyric(assertLibraryFile(song.path));
    return provider(song?.source).lyric(song);
  });
  handle("music:playlists", (id: ProviderId) => provider(id).playlists());
  handle("music:playlistSongs", (playlist: Playlist) =>
    provider(playlist?.source).playlistSongs(playlist),
  );

  handle("auth:status", (id: ProviderId) => provider(id).status());
  handle("auth:qrcode", (id: ProviderId, method?: string) =>
    provider(id).qrcode(method),
  );
  handle("auth:poll", (id: ProviderId) => provider(id).poll());
  handle("auth:importCookie", (id: ProviderId, cookie: string) =>
    provider(id).importCookie(String(cookie ?? "")),
  );
  handle("auth:logout", (id: ProviderId) => provider(id).logout());

  handle("local:folders", () => store.libraryFolders);
  handle("local:addFolder", async () => {
    const options: Electron.OpenDialogOptions = {
      title: "选择音乐文件夹（将递归扫描所有子文件夹）",
      properties: ["openDirectory", "multiSelections"],
    };
    const picked = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    if (picked.canceled || !picked.filePaths.length)
      return library.cachedSongs(store.libraryFolders);
    store.libraryFolders = [...store.libraryFolders, ...picked.filePaths];
    return library.scan(store.libraryFolders);
  });
  handle("local:removeFolder", (folder: string) => {
    store.libraryFolders = store.libraryFolders.filter((f) => f !== folder);
    return library.scan(store.libraryFolders);
  });
  handle("local:songs", () => library.cachedSongs(store.libraryFolders));
  handle("local:rescan", () => library.scan(store.libraryFolders));
  handle("local:cover", (file: string) =>
    library.cover(assertLibraryFile(file)),
  );
  handle("local:fileURL", (file: string) =>
    pathToFileURL(assertLibraryFile(file)).toString(),
  );

  handle("playlists:list", () => store.listPlaylists());
  handle("playlists:create", (name: string) => store.createPlaylist(name));
  handle("playlists:remove", (id: string) => store.deletePlaylist(id));
  handle("playlists:rename", (id: string, name: string) =>
    store.renamePlaylist(id, name),
  );
  handle("playlists:songs", (id: string) => store.playlistSongs(id));
  handle("playlists:addSongs", (id: string, songs: Song[]) =>
    store.addSongs(id, songs),
  );
  handle("playlists:removeSong", (id: string, key: string) =>
    store.removeSong(id, key),
  );

  handle("settings:get", () => store.settings);
  handle("settings:set", (patch: Partial<Settings>) =>
    store.updateSettings(patch),
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    app.setAppUserModelId("wow.caicai.melody.windows");
    // QQ CDN nodes validate the Referer like the official web player.
    session.defaultSession.webRequest.onBeforeSendHeaders(
      {
        urls: [
          "*://*.qqmusic.qq.com/*",
          "*://*.music.tc.qq.com/*",
          "*://*.tc.qq.com/*",
        ],
      },
      (details, callback) => {
        details.requestHeaders.Referer = "https://y.qq.com/";
        callback({ requestHeaders: details.requestHeaders });
      },
    );
    registerIPC(new Store());
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
