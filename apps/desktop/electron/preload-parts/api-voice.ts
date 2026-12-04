import { ipcRenderer } from 'electron'

export const voiceApi = {
  voiceTranscribe: (
    teamId: string,
    file: {
      filename: string
      bytes: Uint8Array
      contentType?: string
      pcm16k?: Float32Array | Uint8Array
    },
    prompt?: string,
  ) => ipcRenderer.invoke('voice:transcribe', teamId, file, prompt),
  voicePrewarm: () => ipcRenderer.invoke('voice:prewarm'),
  voiceStatus: () => ipcRenderer.invoke('voice:status'),
}
