import { capture } from '@proj-airi/pipelines-audio'
import { useHearingStore } from '@proj-airi/stage-ui/stores/modules/hearing'
import { useSettingsAudioDevice } from '@proj-airi/stage-ui/stores/settings'
import { useVoiceCaptureLeaseStore } from '@proj-airi/stage-ui/stores/voice-capture-lease'
import { onScopeDispose, ref, watch } from 'vue'

export function useQuestionMic(onText: (text: string) => void) {
  const hearing = useHearingStore()
  const devices = useSettingsAudioDevice()
  const lease = useVoiceCaptureLeaseStore()
  const mic = ref<'off' | 'recording' | 'finishing' | 'error'>('off')
  let current: AbortController | undefined
  let finish: (() => void) | undefined

  function cancelMic() {
    current?.abort()
    current = undefined
    finish = undefined
    mic.value = 'off'
  }

  async function toggleMic() {
    if (finish)
      return finish()
    if (devices.off || !hearing.configured || lease.held) {
      mic.value = 'error'
      return
    }
    const run = new AbortController()
    current = run
    mic.value = 'recording'
    const timer = setTimeout(() => finish?.(), 60000)
    try {
      const recording = capture(devices.input, { signal: run.signal })
      finish = () => {
        mic.value = 'finishing'
        void recording.finish()
      }
      let text = ''
      for await (const event of hearing.createTranscriber().transcribe({ audio: recording.stream, signal: run.signal })) {
        if (event.type === 'update')
          text = event.segments.map(segment => segment.text).join('').trim()
      }
      if (!text)
        throw new Error('No question recorded')
      if (!run.signal.aborted) {
        onText(text.slice(0, 1200))
        mic.value = 'off'
      }
    }
    catch {
      if (!run.signal.aborted)
        mic.value = 'error'
    }
    finally {
      clearTimeout(timer)
      run.abort()
      if (current === run) {
        current = undefined
        finish = undefined
      }
    }
  }

  watch(() => devices.off || !hearing.enabled || lease.held, (blocked) => {
    if (blocked)
      cancelMic()
  })
  onScopeDispose(cancelMic)
  return { mic, toggleMic, cancelMic }
}
