import { contextBridge, ipcRenderer } from "electron";
import type { MelodyAPI } from "../shared/types";

type Result = { ok: true; value: unknown } | { ok: false; error: string };

function call<T>(channel: string) {
  return async (...args: unknown[]): Promise<T> => {
    const result = (await ipcRenderer.invoke(channel, ...args)) as Result;
    if (!result.ok) throw new Error(result.error);
    return result.value as T;
  };
}

const api: MelodyAPI = {
  providers: call("providers"),
  music: {
    search: call("music:search"),
    playback: call("music:playback"),
    lyric: call("music:lyric"),
    playlists: call("music:playlists"),
    playlistSongs: call("music:playlistSongs"),
  },
  auth: {
    status: call("auth:status"),
    qrcode: call("auth:qrcode"),
    poll: call("auth:poll"),
    importCookie: call("auth:importCookie"),
    logout: call("auth:logout"),
  },
  local: {
    folders: call("local:folders"),
    addFolder: call("local:addFolder"),
    removeFolder: call("local:removeFolder"),
    songs: call("local:songs"),
    rescan: call("local:rescan"),
    fileURL: call("local:fileURL"),
    cover: call("local:cover"),
  },
  playlists: {
    list: call("playlists:list"),
    create: call("playlists:create"),
    remove: call("playlists:remove"),
    rename: call("playlists:rename"),
    songs: call("playlists:songs"),
    addSongs: call("playlists:addSongs"),
    removeSong: call("playlists:removeSong"),
  },
  settings: {
    get: call("settings:get"),
    set: call("settings:set"),
  },
};

contextBridge.exposeInMainWorld("melody", api);
