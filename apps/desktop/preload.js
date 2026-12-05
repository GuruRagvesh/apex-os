/**
 * The only things the widget page may ask of the desktop app: size its window,
 * hide it, or open sign-in. main.js accepts them only from the widget page on
 * the configured Apex address.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('apexDesktop', {
  fit: (width, height) => ipcRenderer.send('apex:fit', Number(width), Number(height)),
  hide: () => ipcRenderer.send('apex:hide'),
  signIn: () => ipcRenderer.send('apex:sign-in'),
});
