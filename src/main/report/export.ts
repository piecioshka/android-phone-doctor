import { writeFile } from 'node:fs/promises';
import { BrowserWindow } from 'electron';

/**
 * Renders the report HTML to a PDF file in a hidden window that runs no
 * scripts and has no preload. No header or footer is printed, so the PDF never
 * carries a file path.
 */
export async function exportPdf(html: string, path: string): Promise<void> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      javascript: false,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await win.loadURL(
      `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
    );
    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      displayHeaderFooter: false,
    });
    await writeFile(path, pdf);
  } finally {
    win.destroy();
  }
}
