import { app } from 'electron';

/**
 * "Open at login": only the installed app registers itself. A development
 * run uses Electron's own bundle, so it never touches the login items.
 * Off until the user turns it on in the settings.
 */
export function canOpenAtLogin(): boolean {
  return app.isPackaged;
}

export function isOpenAtLogin(): boolean {
  return canOpenAtLogin() && app.getLoginItemSettings().openAtLogin;
}

/** Gets the value from the renderer, unchecked; returns what the system reports. */
export function setOpenAtLogin(enabled: unknown): boolean {
  if (canOpenAtLogin()) {
    app.setLoginItemSettings({ openAtLogin: enabled === true });
  }
  return isOpenAtLogin();
}
