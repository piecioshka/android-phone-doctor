import { app, Menu, nativeImage, Tray } from 'electron';
import { trayIconPath, type TrayStatus } from './lifecycle';

type Locale = 'pl' | 'en';

const LABELS: Record<Locale, Record<string, string>> = {
  en: {
    none: 'No phone connected',
    'unknown-device': 'Unknown device on the port',
    'controller-only': 'Port active, phone not talking',
    usb: 'Phone connected',
    copying: 'Copying',
    open: 'Open Android Phone Doctor',
    quit: 'Quit',
  },
  pl: {
    none: 'Brak podłączonego telefonu',
    'unknown-device': 'Nieznane urządzenie na porcie',
    'controller-only': 'Port aktywny, telefon milczy',
    usb: 'Telefon podłączony',
    copying: 'Kopiowanie',
    open: 'Otwórz Android Phone Doctor',
    quit: 'Zakończ',
  },
};

function localeOf(): Locale {
  return app.getLocale().startsWith('pl') ? 'pl' : 'en';
}

export function describeStatus(status: TrayStatus, locale: Locale): string {
  const labels = LABELS[locale];
  if (status.kind === 'copying') {
    return `${labels.copying}: ${status.copied}/${status.total}`;
  }
  return labels[status.kind] ?? '';
}

export interface TrayHandle {
  setStatus: (status: TrayStatus) => void;
}

export interface TrayOptions {
  onOpen: () => void;
  onQuit: () => void;
}

export function createTray(options: TrayOptions): TrayHandle {
  const icon = nativeImage.createFromPath(
    trayIconPath({
      packaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      root: app.getAppPath(),
    }),
  );
  icon.setTemplateImage(true);
  const tray = new Tray(icon);
  const labels = LABELS[localeOf()];
  let menu = Menu.buildFromTemplate([]);
  tray.on('click', options.onOpen);
  tray.on('right-click', () => tray.popUpContextMenu(menu));
  const setStatus = (status: TrayStatus): void => {
    const line = describeStatus(status, localeOf());
    tray.setToolTip(`Android Phone Doctor: ${line}`);
    menu = Menu.buildFromTemplate([
      { label: line, enabled: false },
      { type: 'separator' },
      { label: labels.open ?? '', click: options.onOpen },
      { label: labels.quit ?? '', click: options.onQuit },
    ]);
  };
  setStatus({ kind: 'none' });
  return { setStatus };
}
