import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useEffect } from 'react'

type Toast = {
  title: unknown
  description: unknown
  action?: { label: string; onClick: () => void }
}

const toasts: Toast[] = []
const opened: string[] = []
// What each take sent to transcription, in order.
const sent: { pcm16k?: Float32Array }[] = []
let transcribe: () => Promise<{ text: string; language: string | null }> = async () => ({
  text: '',
  language: null,
})
// On-device Parakeet: Desktop runs it, model not yet on disk, unless a test turns it off
// (as `CERIN_E2E=1` does, where the bridge stays but reports `enabled: false`).
let onDevice = true
const parakeet = () => ({
  enabled: onDevice,
  ready: false,
  cached: false,
  downloading: false,
  model: 'parakeet-tdt-0.6b-v3-Q8_0.gguf',
})
let prewarms = 0

// The team's plan as the backend reports it: billing on, no subscription, unless a test changes it.
let subscribed = false

mock.module('../../../api', () => ({
  api: {
    voiceTranscribe: (_teamId: string, file: { pcm16k?: Float32Array }) => {
      sent.push(file)

      return transcribe()
    },
    voicePrewarm: async () => {
      prewarms++

      return parakeet()
    },
    voiceStatus: async () => parakeet(),
    boxUsage: async () => ({ billingUrl: 'https://billing.example', subscribed }),
  },
}))
// The viewer's role in the team: an administrator unless a test says otherwise.
let role: string | undefined = 'ADMINISTRATOR'

mock.module('../../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
mock.module('../../ui/toast', () => ({
  toast: {
    error: (title: unknown, description?: unknown, opts?: { action?: Toast['action'] }) =>
      toasts.push({ title, description, action: opts?.action }),
    apiError: (title: unknown, err: unknown) => toasts.push({ title, description: String(err) }),
    info: (title: unknown, description?: unknown, opts?: { action?: Toast['action'] }) =>
      toasts.push({ title, description, action: opts?.action }),
  },
}))

const dom = new Window()
let microphoneOpens = 0

class FakeRecorder {
  static readonly isTypeSupported = () => true
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['audio']) })
    this.onstop?.()
  }
}

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  MediaRecorder: FakeRecorder,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
Object.defineProperty(dom.navigator, 'mediaDevices', {
  configurable: true,
  value: {
    getUserMedia: async () => {
      microphoneOpens++

      return { getTracks: () => [{ stop: () => {} }] }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { useVoiceDictation } = await import('./useVoiceDictation')
const { markVoiceUnsubscribed } = await import('./voiceSubscription')

// The hook's latest return, for the test to drive.
const probe: { voice?: ReturnType<typeof useVoiceDictation> } = {}

function Probe({ teamId }: { teamId: string }) {
  const voice = useVoiceDictation({ teamId, onText: () => {} })

  useEffect(() => {
    probe.voice = voice
  })

  return null
}

/** The backend's refusal as it reaches the renderer: the atlas sentinel and its JSON. */
const subscriptionRequired = new Error(
  `__ATLAS_API_ERROR__${JSON.stringify({ code: 'subscription_required', message: 'Voice input is included with a Cerin subscription.' })}`,
)

test('without on-device voice, an administrator without a subscription is told so, with Subscribe, and is not asked to record again', async () => {
  onDevice = false
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() => root.render(createElement(Probe, { teamId: 't1' })))
  transcribe = () => Promise.reject(subscriptionRequired)
  await act(() => probe.voice?.start())
  assert.equal(microphoneOpens, 1)
  await act(async () => {
    probe.voice?.stop()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0].title, 'Voice input needs a subscription')
  assert.equal(toasts[0].description, "Your team doesn't have a subscription yet.")
  assert.equal(toasts[0].action?.label, 'Subscribe')
  toasts[0].action?.onClick()
  assert.deepEqual(opened, ['/teams/t1/settings/billing'])

  // Now that the app knows, the microphone does not open for a take that would be refused.
  await act(() => probe.voice?.start())
  assert.equal(microphoneOpens, 1, 'no second recording')
  assert.equal(probe.voice?.phase.kind, 'idle')
  assert.equal(toasts.length, 2)
  assert.equal(toasts[1].title, 'Voice input needs a subscription')
  await act(() => root.unmount())
  onDevice = true
})

test('a member who cannot subscribe, refused by the backend and on device, is told to ask an admin, with no button', async () => {
  role = 'EDITOR'
  toasts.length = 0
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() => root.render(createElement(Probe, { teamId: 't2' })))
  transcribe = () => Promise.reject(subscriptionRequired)
  await act(() => probe.voice?.start())
  await act(async () => {
    probe.voice?.stop()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.equal(toasts.length, 1)
  assert.equal(toasts[0].title, 'Voice input needs a subscription')
  assert.equal(toasts[0].description, 'Ask a team admin to subscribe.')
  assert.equal(toasts[0].action, undefined)
  await act(() => root.unmount())
})

test('without on-device voice, a team that has subscribed since may record again', async () => {
  onDevice = false
  role = 'ADMINISTRATOR'
  subscribed = false
  toasts.length = 0
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() => root.render(createElement(Probe, { teamId: 't3' })))
  transcribe = () => Promise.reject(subscriptionRequired)
  await act(() => probe.voice?.start())
  const opens = microphoneOpens

  await act(async () => {
    probe.voice?.stop()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  assert.equal(toasts.length, 1)

  // A teammate subscribes: the next press reads the plan and records instead of refusing.
  subscribed = true
  await act(() => probe.voice?.start())
  assert.equal(microphoneOpens, opens + 1)
  assert.equal(probe.voice?.phase.kind, 'recording')
  assert.equal(toasts.length, 1)
  await act(() => root.unmount())
  onDevice = true
})

test('a take warms the on-device model and sends it 16 kHz samples once decoded', async () => {
  toasts.length = 0
  const pcm = new Float32Array(16_000)

  class FakeAudioContext {
    decodeAudioData = async () => ({ duration: 1 })
    close = async () => {}
  }
  class FakeOfflineAudioContext {
    destination = {}
    createBufferSource() {
      return { buffer: null, connect: () => {}, start: () => {} }
    }
    startRendering = async () => ({ getChannelData: () => pcm })
  }
  const globals = { AudioContext: FakeAudioContext, OfflineAudioContext: FakeOfflineAudioContext }

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  sent.length = 0
  transcribe = async () => ({ text: 'hello', language: 'english' })
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  try {
    await act(() => root.render(createElement(Probe, { teamId: 't4' })))
    const warmed = prewarms

    await act(() => probe.voice?.start())
    assert.equal(prewarms, warmed + 1)
    await act(async () => {
      probe.voice?.stop()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    assert.equal(sent.length, 1)
    assert.equal(sent[0].pcm16k, pcm)
    assert.equal(toasts.length, 0)
  } finally {
    await act(() => root.unmount())
    for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key)
  }
})

test('a team known to be unsubscribed still records, downloading the on-device model', async () => {
  subscribed = false
  toasts.length = 0
  // Billing read the plan before any take: no subscription, and no model on disk yet.
  markVoiceUnsubscribed('t5')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

  await act(() => root.render(createElement(Probe, { teamId: 't5' })))
  const opens = microphoneOpens
  const warmed = prewarms

  await act(() => probe.voice?.start())
  assert.equal(microphoneOpens, opens + 1)
  assert.equal(prewarms, warmed + 1)
  assert.equal(probe.voice?.phase.kind, 'recording')
  assert.equal(toasts.length, 0)
  await act(() => root.unmount())
})
