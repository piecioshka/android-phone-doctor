import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('phoneDoctor', {});
