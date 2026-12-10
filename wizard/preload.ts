// Factory Wizard preload: the only bridge between the sandboxed UI and the main process. It exposes send and onEvent, nothing else.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("wizard", {
  send: (event: { type: string }) => ipcRenderer.send("wizard:send", event),
  onEvent: (listener: (event: unknown) => void) => {
    ipcRenderer.removeAllListeners("wizard:event");
    ipcRenderer.on("wizard:event", (_e, event) => listener(event));
    ipcRenderer.send("wizard:ready");
  },
});
