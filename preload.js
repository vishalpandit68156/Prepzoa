const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,

  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  clearKey: () => ipcRenderer.invoke('settings:clearKey'),

  transcribe: (audio, mime) => ipcRenderer.invoke('ai:transcribe', { audio, mime }),
  questions: (count, focus, difficulty) => ipcRenderer.invoke('interview:questions', { count, focus, difficulty }),
  review: (requestId, question, answer) => ipcRenderer.invoke('interview:review', { requestId, question, answer }),
  hint: (requestId, question) => ipcRenderer.invoke('interview:hint', { requestId, question }),
  feedback: (requestId, transcript) => ipcRenderer.invoke('ai:feedback', { requestId, transcript }),
  cancel: (requestId) => ipcRenderer.invoke('ai:cancel', requestId),
  mcqGenerate: (topic, count, difficulty) => ipcRenderer.invoke('mcq:generate', { topic, count, difficulty }),

  saveSession: (s) => ipcRenderer.invoke('sessions:save', s),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  getSession: (id) => ipcRenderer.invoke('sessions:get', id),
  deleteSession: (id) => ipcRenderer.invoke('sessions:delete', id),

  minimize: () => ipcRenderer.invoke('win:minimize'),
  maximize: () => ipcRenderer.invoke('win:maximize'),
  close: () => ipcRenderer.invoke('win:close'),

  onDelta: on('ai:delta'),
  onDone: on('ai:done'),
  onError: on('ai:error')
});
