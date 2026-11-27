// The only bridge between the windows and the main process. No API keys pass through here.
const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => { const h = (_e, d) => fn(d); ipcRenderer.on(channel, h); return () => ipcRenderer.removeListener(channel, h); };

contextBridge.exposeInMainWorld('rm', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (patch) => ipcRenderer.invoke('settings:save', patch),
  setKey: (name, value) => ipcRenderer.invoke('key:set', name, value),
  keyStatus: () => ipcRenderer.invoke('key:status'),
  startCall: () => ipcRenderer.invoke('call:start'),
  stopCall: () => ipcRenderer.invoke('call:stop'),
  audio: (speaker, buf) => ipcRenderer.send('audio', speaker, buf),
  trigger: () => ipcRenderer.send('trigger'),
  overlayMouse: (inside) => ipcRenderer.send('overlay:mouse', inside),
  saveOverlay: (patch) => ipcRenderer.send('overlay:save', patch),
  dismiss: () => ipcRenderer.send('overlay:dismiss'),
  listKnowledge: () => ipcRenderer.invoke('knowledge:list'),
  addKnowledge: () => ipcRenderer.invoke('knowledge:add'),
  removeKnowledge: (name) => ipcRenderer.invoke('knowledge:remove', name),
  modelStatus: () => ipcRenderer.invoke('model:status'),
  downloadModel: () => ipcRenderer.invoke('model:download'),
  lib: {
    catalog: () => ipcRenderer.invoke('lib:catalog'),
    importExport: () => ipcRenderer.invoke('lib:importExport'),
    addFolder: (kind) => ipcRenderer.invoke('lib:addFolder', kind),
    removeFolder: (p) => ipcRenderer.invoke('lib:removeFolder', p),
    savePack: (pack) => ipcRenderer.invoke('lib:savePack', pack),
    deletePack: (id) => ipcRenderer.invoke('lib:deletePack', id),
    setActive: (id) => ipcRenderer.invoke('lib:setActive', id),
    test: (q) => ipcRenderer.invoke('lib:test', q),
  },
  onAnswer: on('answer'),
  onHeard: on('heard'),
  onNudge: on('nudge'),
  onTranscript: on('transcript'),
  onStats: on('stats'),
  onStatus: on('status'),
  onSettings: on('settings'),
  onReport: on('report'),
  onCapture: on('capture'),
});
