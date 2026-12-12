import type {ElectronApplication} from '@playwright/test';

/** Keep both inspector connections alive until the renderer has saved its state
 * and the app has acknowledged the ordinary window-close handshake. */
export async function closeNativeApp(app:ElectronApplication):Promise<void>{
 const windows=app.windows().filter(window=>!window.isClosed());
 const closed=windows.map(window=>window.waitForEvent('close',{timeout:15000}));
 await Promise.all([
  ...closed,
  app.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.close();}),
 ]);
 await app.close();
}
