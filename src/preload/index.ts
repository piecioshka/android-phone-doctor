import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS, type PhoneDoctorApi } from '../shared/api';
import type { AdbState } from '../shared/adb';
import type { CopyJobState } from '../shared/files';
import type { PortSnapshot } from '../shared/types';

const api: PhoneDoctorApi = {
  getSnapshot: () => ipcRenderer.invoke(CHANNELS.snapshot),
  getTimeline: (sinceMs) => ipcRenderer.invoke(CHANNELS.timeline, sinceMs),
  getVerdict: () => ipcRenderer.invoke(CHANNELS.verdict),
  importSystemLog: () => ipcRenderer.invoke(CHANNELS.importSystemLog),
  openExternal: (url) => ipcRenderer.invoke(CHANNELS.openExternal, url),
  getFilesContext: () => ipcRenderer.invoke(CHANNELS.filesContext),
  getStorage: () => ipcRenderer.invoke(CHANNELS.storage),
  listChildren: (storage, parent) =>
    ipcRenderer.invoke(CHANNELS.children, storage, parent),
  getThumb: (id) => ipcRenderer.invoke(CHANNELS.thumb, id),
  chooseDestination: () => ipcRenderer.invoke(CHANNELS.chooseDestination),
  revealDestination: () => ipcRenderer.invoke(CHANNELS.revealDestination),
  startCopy: (request) => ipcRenderer.invoke(CHANNELS.startCopy, request),
  cancelCopy: () => ipcRenderer.invoke(CHANNELS.cancelCopy),
  releasePhone: () => ipcRenderer.invoke(CHANNELS.releasePhone),
  getJob: () => ipcRenderer.invoke(CHANNELS.getJob),
  onJob: (callback) => {
    const listener = (_event: unknown, job: CopyJobState): void =>
      callback(job);
    ipcRenderer.on(CHANNELS.jobChanged, listener);
    return () => {
      ipcRenderer.removeListener(CHANNELS.jobChanged, listener);
    };
  },
  setRescue: (enabled) => ipcRenderer.invoke(CHANNELS.setRescue, enabled),
  getRescue: () => ipcRenderer.invoke(CHANNELS.getRescue),
  getDiskUsage: () => ipcRenderer.invoke(CHANNELS.diskUsage),
  getPhoneModel: () => ipcRenderer.invoke(CHANNELS.phoneModel),
  onPhoneModel: (callback) => {
    const listener = (_event: unknown, model: string | null): void =>
      callback(model);
    ipcRenderer.on(CHANNELS.phoneModelChanged, listener);
    return () => {
      ipcRenderer.removeListener(CHANNELS.phoneModelChanged, listener);
    };
  },
  getAdbState: () => ipcRenderer.invoke(CHANNELS.adbState),
  installAdb: () => ipcRenderer.invoke(CHANNELS.adbInstall),
  listCaptures: () => ipcRenderer.invoke(CHANNELS.captures),
  showCapture: (id) => ipcRenderer.invoke(CHANNELS.showCapture, id),
  setDefaultAction: (action) =>
    ipcRenderer.invoke(CHANNELS.setDefaultAction, action),
  clearHistory: () => ipcRenderer.invoke(CHANNELS.clearHistory),
  clearCaptures: () => ipcRenderer.invoke(CHANNELS.clearCaptures),
  getAppVersion: () => ipcRenderer.invoke(CHANNELS.appVersion),
  canUninstall: () => ipcRenderer.invoke(CHANNELS.canUninstall),
  canOpenAtLogin: () => ipcRenderer.invoke(CHANNELS.canOpenAtLogin),
  getOpenAtLogin: () => ipcRenderer.invoke(CHANNELS.openAtLogin),
  setOpenAtLogin: (enabled) =>
    ipcRenderer.invoke(CHANNELS.setOpenAtLogin, enabled),
  getLocations: () => ipcRenderer.invoke(CHANNELS.locations),
  revealLocation: (path) => ipcRenderer.invoke(CHANNELS.revealLocation, path),
  uninstall: (texts) => ipcRenderer.invoke(CHANNELS.uninstall, texts),
  exportReport: (request) => ipcRenderer.invoke(CHANNELS.exportReport, request),
  onAdb: (callback) => {
    const listener = (_event: unknown, state: AdbState): void =>
      callback(state);
    ipcRenderer.on(CHANNELS.adbChanged, listener);
    return () => {
      ipcRenderer.removeListener(CHANNELS.adbChanged, listener);
    };
  },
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
