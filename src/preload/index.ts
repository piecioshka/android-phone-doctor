import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, type PhoneDoctorApi } from '../shared/api';
import type { PortSnapshot } from '../shared/types';

const api: PhoneDoctorApi = {
  getSnapshot: () => ipcRenderer.invoke(CHANNELS.snapshot),
  getTimeline: (sinceMs) => ipcRenderer.invoke(CHANNELS.timeline, sinceMs),
  getVerdict: () => ipcRenderer.invoke(CHANNELS.verdict),
  importSystemLog: () => ipcRenderer.invoke(CHANNELS.importSystemLog),
  openExternal: (url) => ipcRenderer.invoke(CHANNELS.openExternal, url),
  onSnapshot: (callback) => {
    const listener = (_event: unknown, snapshot: PortSnapshot): void =>
      callback(snapshot);
    ipcRenderer.on(CHANNELS.snapshotChanged, listener);
    return () => {
      ipcRenderer.removeListener(CHANNELS.snapshotChanged, listener);
    };
  },
};

contextBridge.exposeInMainWorld('phoneDoctor', api);
