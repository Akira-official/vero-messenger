// Runs in an isolated, sandboxed context. Exposes only static, harmless facts;
// the web app never gets Node.js or Electron APIs.
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  'veroDesktop',
  Object.freeze({
    isDesktop: true,
    platform: process.platform,
    // Per-chat "Screenshot protection": hides the window from screenshots and screen recorders.
    setScreenProtection: (on) => ipcRenderer.send('vero:screen-protection', on === true),
  })
);
