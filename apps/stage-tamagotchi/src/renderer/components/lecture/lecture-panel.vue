<script setup lang="ts">
import type { LessonSlide, SlideShowState } from '../../../shared/eventa/lecture'

import { useElectronEventaContext, useElectronEventaInvoke } from '@proj-airi/electron-vueuse'
import { isElectronWindow } from '@proj-airi/stage-shared'
import { useTextGeneration } from '@proj-airi/stage-ui/composables/text-generation'
import { useConsciousnessStore } from '@proj-airi/stage-ui/stores/modules/consciousness'
import { Button, Input } from '@proj-airi/ui'
import { useFileDialog } from '@vueuse/core'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { lectureMode, slideShowChanged } from '../../../shared/eventa/lecture'
import { useLesson } from './lesson'
import { useQuestionMic } from './question-mic'

const props = defineProps<{ speak: (text: string, signal: AbortSignal) => Promise<void> }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const windows = isElectronWindow(window) && window.platform === 'win32'
const setMode = useElectronEventaInvoke(lectureMode)
const model = useConsciousnessStore()
const { generateText } = useTextGeneration()
const mode = ref<'setup' | 'loading' | 'manual' | 'live'>('setup')
const status = ref<SlideShowState['status'] | 'invalid'>()
const deck = shallowRef<LessonSlide[]>([])
const collapsed = ref(false)
const questions = ref(false)
const question = ref('')
const { mic, toggleMic, cancelMic } = useQuestionMic(text => question.value = text)
const { slide, phase, position, parts, error, reply, show, ask, read, pause } = useLesson(props.speak, async (request, signal) => {
  if (!model.configured)
    throw new Error('Select a chat model')
  return generateText({ providerId: model.activeProvider, model: model.activeModel, maxTokens: 512 })(request, signal)
})
const compact = computed(() => slide.value && collapsed.value && !error.value)
const speaking = computed(() => ['reading', 'thinking', 'answering'].includes(phase.value))
const capturing = computed(() => mic.value === 'recording' || mic.value === 'finishing')
const fileDialog = useFileDialog({ accept: '.pptx', multiple: false, reset: true })
let disposed = false

function changeSlide(next?: LessonSlide) {
  cancelMic()
  question.value = ''
  questions.value = false
  show(next)
}

function reset() {
  collapsed.value = false
  mode.value = 'setup'
  status.value = undefined
  changeSlide()
  deck.value = []
  void setMode('off').catch(() => {})
}

const unsubscribe = useElectronEventaContext().value.on(slideShowChanged, ({ body }) => {
  if (!body || mode.value !== 'live')
    return
  if (body.status === 'slide')
    changeSlide(body.slide)
  else if (body.status !== 'waiting')
    reset()
  status.value = body.status
})

async function connect() {
  mode.value = 'live'
  status.value = 'waiting'
  try {
    await setMode('live')
  }
  catch {
    reset()
    status.value = 'unavailable'
  }
}

fileDialog.onChange(async (files) => {
  const file = files?.[0]
  if (!file || disposed || mode.value !== 'setup')
    return
  mode.value = 'loading'
  status.value = undefined
  try {
    const { loadDeck } = await import('./deck')
    const slides = await loadDeck(file)
    if (disposed)
      return
    await setMode('manual')
    if (disposed)
      return
    mode.value = 'manual'
    deck.value = slides
    changeSlide(slides[0])
  }
  catch {
    reset()
    status.value = 'invalid'
  }
})

function resume(restart = false) {
  cancelMic()
  questions.value = false
  void read(restart)
}

function enterQuestions() {
  collapsed.value = false
  pause()
  questions.value = true
}

function send() {
  if (capturing.value || speaking.value || !question.value.trim())
    return
  void ask(question.value)
}

onScopeDispose(() => {
  disposed = true
  unsubscribe()
  reset()
})
</script>

<template>
  <section
    :aria-label="t('tamagotchi.stage.lecture.title')"
    :class="[
      'absolute bottom-3 left-1/2 z-45 max-h-[75vh] w-[min(22rem,calc(100%-1.5rem))] -translate-x-1/2 overflow-y-auto',
      'flex flex-col gap-2.5 rounded-2xl p-3 shadow-lg backdrop-blur-xl',
      'bg-neutral-50/95 text-sm text-neutral-800 dark:bg-neutral-900/95 dark:text-neutral-100',
    ]"
  >
    <div v-if="!compact" :class="['flex flex-wrap items-center justify-between gap-2']">
      <strong :class="['flex items-center gap-1.5']">
        <span aria-hidden="true" :class="['i-solar:presentation-graph-linear size-5 text-primary-500']" />
        {{ t('tamagotchi.stage.lecture.title') }}
        <span v-if="slide" :class="['text-xs text-primary-600 tabular-nums dark:text-primary-300']">{{ slide.index }} / {{ slide.total }}</span>
      </strong>
      <Button v-if="slide && !questions && !error" size="sm" :class="['ml-auto']" @click="collapsed = true">
        {{ t('tamagotchi.stage.lecture.collapse') }}
      </Button>
      <Button size="sm" @click="emit('close')">
        {{ t('tamagotchi.stage.lecture.close') }}
      </Button>
    </div>
    <template v-if="!slide">
      <p v-if="mode === 'setup'" :class="['text-xs leading-relaxed']">
        {{ t('tamagotchi.stage.lecture.hint') }}
      </p>
      <p v-if="status === 'waiting'">
        {{ t('tamagotchi.stage.lecture.waiting') }}
      </p>
      <p v-if="status === 'ended'">
        {{ t('tamagotchi.stage.lecture.ended') }}
      </p>
      <p v-if="status === 'multiple'">
        {{ t('tamagotchi.stage.lecture.multiple') }}
      </p>
      <p v-if="status === 'invalid'" role="alert">
        {{ t('tamagotchi.stage.lecture.invalid') }}
      </p>
      <p v-if="status === 'unavailable'" role="alert">
        {{ t('tamagotchi.stage.lecture.unavailable') }}
      </p>
      <div :class="['flex flex-wrap gap-1.5']">
        <Button v-if="windows && mode === 'setup'" size="sm" color="primary" variant="primary" @click="connect">
          {{ t('tamagotchi.stage.lecture.connect') }}
        </Button>
        <Button v-if="mode !== 'live'" size="sm" :loading="mode === 'loading'" @click="fileDialog.open()">
          {{ t('tamagotchi.stage.lecture.file') }}
        </Button>
        <Button v-else size="sm" @click="reset">
          {{ t('tamagotchi.stage.lecture.cancel') }}
        </Button>
      </div>
    </template>
    <template v-else-if="!compact">
      <div v-if="mode === 'manual'" :class="['flex flex-wrap items-center gap-1.5']">
        <span :class="['text-xs']">{{ t('tamagotchi.stage.lecture.manual') }}</span>
        <Button size="sm" :disabled="slide.index === 1" @click="changeSlide(deck[slide.index - 2])">
          {{ t('tamagotchi.stage.lecture.previous') }}
        </Button>
        <Button size="sm" :disabled="slide.index === slide.total" @click="changeSlide(deck[slide.index])">
          {{ t('tamagotchi.stage.lecture.next') }}
        </Button>
      </div>
      <p v-if="!parts.length">
        {{ t('tamagotchi.stage.lecture.empty') }}
      </p>
      <p v-else-if="phase === 'reading'" aria-live="polite">
        {{ t('tamagotchi.stage.lecture.reading') }} · {{ position + 1 }} / {{ parts.length }}
      </p>
      <p v-if="phase === 'thinking'">
        {{ t('tamagotchi.stage.lecture.thinking') }}
      </p>
      <p v-if="reply" :class="['max-h-28 shrink-0 overflow-y-auto whitespace-pre-wrap break-words']">
        {{ reply }}
      </p>
      <p v-if="error === 'voice'" role="alert">
        {{ t('tamagotchi.stage.lecture.voice') }}
      </p>
      <p v-if="error === 'model'" role="alert">
        {{ t('tamagotchi.stage.lecture.model') }}
      </p>
      <template v-if="questions">
        <Input v-model="question" :placeholder="t('tamagotchi.stage.lecture.question')" :aria-label="t('tamagotchi.stage.lecture.question')" :disabled="capturing || speaking" maxlength="1200" @keydown.enter.prevent="!$event.isComposing && send()" />
        <p v-if="mic === 'error'" role="alert">
          {{ t('tamagotchi.stage.lecture.hearing') }}
        </p>
      </template>
    </template>
    <div v-if="slide" :class="['flex flex-wrap items-center gap-1.5', compact && 'justify-between']">
      <template v-if="compact">
        <span :class="['font-semibold tabular-nums']">{{ slide.index }} / {{ slide.total }}</span>
        <Button size="sm" @click="collapsed = false">
          {{ t('tamagotchi.stage.lecture.expand') }}
        </Button>
      </template>
      <Button v-if="speaking" size="sm" @click="pause">
        {{ t('tamagotchi.stage.lecture.pause') }}
      </Button>
      <Button v-else-if="parts.length && !capturing" size="sm" @click="resume()">
        {{ position >= parts.length ? t('tamagotchi.stage.lecture.replay') : t('tamagotchi.stage.lecture.resume') }}
      </Button>
      <Button v-if="!questions" size="sm" color="primary" variant="primary" @click="enterQuestions">
        {{ t('tamagotchi.stage.lecture.questions') }}
      </Button>
      <template v-else-if="!speaking">
        <Button size="sm" :loading="mic === 'finishing'" @click="toggleMic">
          {{ capturing ? t('tamagotchi.stage.lecture.stop') : t('tamagotchi.stage.lecture.record') }}
        </Button>
        <Button size="sm" color="primary" variant="primary" :disabled="capturing || !question.trim()" @click="send">
          {{ t('tamagotchi.stage.lecture.send') }}
        </Button>
        <Button v-if="!parts.length || capturing" size="sm" @click="cancelMic(); questions = false">
          {{ t('tamagotchi.stage.lecture.cancel') }}
        </Button>
      </template>
    </div>
  </section>
</template>
