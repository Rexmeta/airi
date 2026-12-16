<script setup lang="ts">
import type { Feature, PortraitRig } from '@proj-airi/stage-ui-tachie'

import { errorMessageFrom } from '@moeru/std'
import { alignFeatures, estimatePortrait, fitLandmarks, packPortrait, PortraitLayers, PortraitMotion, readPortrait } from '@proj-airi/stage-ui-tachie'
import { Alert, Button, Dialog, Range, Skeleton } from '@proj-airi/ui'
import { computed, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'

import { useDownload } from '../../../../composables/download'

const props = defineProps<{
  file: File
  save: (archive: File) => Promise<void>
}>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const image = shallowRef<HTMLCanvasElement>()
const canvas = useTemplateRef('canvas')
const rig = ref<PortraitRig>()
const initial = shallowRef<PortraitRig>()
const estimated = ref(false)
const preview = ref(false)
const failed = ref(false)
const action = ref<'save' | 'export'>()
const selected = ref<Feature | 'neck'>('left')
const features = ['left', 'right', 'mouth'] as const
const labels = computed(() => ({
  left: t('settings.model-select.portrait.left'),
  right: t('settings.model-select.portrait.right'),
  mouth: t('settings.model-select.portrait.mouth'),
  neck: t('settings.model-select.portrait.neck'),
}))
let disposed = false
let gazeX = 0
let gazeY = 0

onUnmounted(() => {
  disposed = true
})

onMounted(async () => {
  try {
    const source = await readPortrait(props.file)
    if (disposed)
      return
    const ctx = source.getContext('2d')!
    const pixels = ctx.getImageData(0, 0, source.width, source.height)
    const fallback = estimatePortrait(pixels)
    let detected: PortraitRig | undefined
    try {
      const { detectPortrait } = await import('@proj-airi/model-driver-mediapipe/portrait')
      if (!disposed)
        detected = fitLandmarks(await detectPortrait(source))
    }
    catch (error) {
      console.warn('[portrait] Face detector unavailable', errorMessageFrom(error))
    }
    if (disposed)
      return
    estimated.value = !detected
    initial.value = alignFeatures(detected ?? fallback, pixels)
    reset()
    image.value = source
  }
  catch (error) {
    console.error('[portrait] Cannot open image', errorMessageFrom(error))
    failed.value = true
  }
})

function reset() {
  if (initial.value)
    rig.value = structuredClone(initial.value)
}

function nudge(event: KeyboardEvent) {
  if (!rig.value || preview.value || action.value || selected.value === 'neck')
    return
  const feature = rig.value[selected.value]
  const step = event.shiftKey ? 0.01 : 0.002
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown')
    feature.y = Math.max(0, Math.min(rig.value.neck - 0.01, feature.y + (event.key === 'ArrowUp' ? -step : step)))
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    feature.x = Math.max(0, Math.min(1, feature.x + (event.key === 'ArrowLeft' ? -step : step)))
  else
    return
  event.preventDefault()
}

function move(event: PointerEvent) {
  const target = canvas.value
  const current = rig.value
  if (!target || !current || action.value)
    return
  const bounds = target.getBoundingClientRect()
  const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
  const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
  if (preview.value) {
    gazeX = 2 * x - 1
    gazeY = 2 * y - 1
    return
  }
  if (event.type === 'pointerdown') {
    target.setPointerCapture(event.pointerId)
    const hit = features.find((key) => {
      const part = current[key]
      return Math.hypot((part.x - x) / part.rx, (part.y - y) / part.ry) <= 1
    })
    if (hit)
      selected.value = hit
  }
  if (!target.hasPointerCapture(event.pointerId))
    return
  if (selected.value === 'neck') {
    current.neck = Math.max(y, ...features.map(key => current[key].y + 0.01))
  }
  else {
    const feature = current[selected.value]
    feature.x = x
    feature.y = Math.min(0.99, y)
    current.neck = Math.max(current.neck, feature.y + 0.01)
  }
}

watchEffect((cleanup) => {
  const target = canvas.value
  const source = image.value
  const current = rig.value
  const ctx = target?.getContext('2d')
  if (!target || !ctx || !source || !current)
    return
  const { width, height } = source
  target.width = width
  target.height = height
  if (!preview.value) {
    ctx.drawImage(source, 0, 0)
    const line = Math.max(width, height) / 210
    ctx.shadowColor = '#000'
    ctx.shadowBlur = line
    for (const key of [...features, 'neck'] as const) {
      ctx.beginPath()
      if (key === 'neck') {
        ctx.moveTo(0, current.neck * height)
        ctx.lineTo(width, current.neck * height)
      }
      else {
        const part = current[key]
        ctx.ellipse(part.x * width, part.y * height, part.rx * width, part.ry * height, 0, 0, Math.PI * 2)
      }
      ctx.lineWidth = key === selected.value ? line * 1.5 : line
      ctx.strokeStyle = key === selected.value ? getComputedStyle(target).color : 'white'
      ctx.stroke()
    }
    return
  }

  const layers = new PortraitLayers(source, current)
  const motion = new PortraitMotion()
  let lastMs: number | undefined
  let elapsedSeconds = 0
  let request = 0
  const animate = (nowMs: number) => {
    const dt = Math.min(0.05, (nowMs - (lastMs ?? nowMs)) / 1000)
    lastMs = nowMs
    elapsedSeconds += dt
    const speech = elapsedSeconds % 4 < 1.8 ? Math.abs(Math.sin(elapsedSeconds * 10)) * 0.8 : 0
    layers.draw(motion.sample(dt, gazeX, gazeY, speech))
    ctx.clearRect(0, 0, width, height)
    ctx.drawImage(layers.canvas, 0, 0)
    request = requestAnimationFrame(animate)
  }
  request = requestAnimationFrame(animate)
  cleanup(() => cancelAnimationFrame(request))
}, { flush: 'post' })

async function apply(mode: 'save' | 'export') {
  if (action.value || !image.value || !rig.value)
    return
  action.value = mode
  failed.value = false
  const name = props.file.name.replace(/\.[^.]+$/, '') || 'portrait'
  try {
    if (mode === 'export') {
      const file = await new PortraitLayers(image.value, rig.value).exportLayers(name)
      useDownload(file, file.name).download()
      return
    }
    await props.save(await packPortrait(image.value, rig.value, name))
    emit('close')
  }
  catch (error) {
    console.error('[portrait] Cannot save model', errorMessageFrom(error))
    failed.value = true
  }
  finally {
    action.value = undefined
  }
}
</script>

<template>
  <Dialog
    :model-value="true" :title="t('settings.model-select.portrait.title')" :hide-title="false"
    @update:model-value="open => !open && !action && emit('close')"
  >
    <div :class="['flex flex-col gap-3', 'min-h-0 overflow-y-auto p-1 text-sm']">
      <template v-if="rig && image">
        <div :class="['grid gap-2 sm:gap-4 sm:grid-cols-[1.2fr_1fr]', 'items-center']">
          <div :class="['flex items-center justify-center', 'h-[min(28dvh,15rem)] sm:h-88', 'rounded-xl bg-neutral-100 dark:bg-neutral-800']">
            <canvas
              ref="canvas"
              :class="['max-h-full max-w-full touch-none text-primary-400', preview ? 'cursor-default' : 'cursor-crosshair']"
              :aria-label="t('settings.model-select.portrait.title')"
              :tabindex="preview ? -1 : 0"
              @keydown="nudge" @pointerdown="move" @pointermove="move"
            />
          </div>
          <div class="flex flex-col gap-3">
            <p v-if="preview">
              {{ t('settings.model-select.portrait.test') }}
            </p>
            <template v-else>
              <p v-if="estimated" class="text-amber-700 dark:text-amber-300">
                {{ t('settings.model-select.portrait.estimated') }}
              </p>
              <p>{{ t('settings.model-select.portrait.hint') }}</p>
              <div class="grid grid-cols-2 gap-2">
                <Button
                  v-for="(key, part) in labels" :key="part" size="sm" :aria-pressed="selected === part"
                  :color="selected === part ? 'primary' : 'neutral'" :variant="selected === part ? 'primary' : 'secondary'"
                  @click="selected = part"
                >
                  {{ key }}
                </Button>
              </div>
              <template v-if="selected !== 'neck'">
                <label v-for="axis in (['rx', 'ry'] as const)" :key="axis" class="flex items-center gap-3">
                  <span>{{ axis === 'rx' ? t('settings.model-select.portrait.width') : t('settings.model-select.portrait.height') }}</span>
                  <Range v-model="rig[selected][axis]" :min="0.002" :step="0.001" :max="0.3" class="min-w-0 flex-1" />
                </label>
              </template>
              <label v-else class="flex flex-col">
                {{ t('settings.model-select.portrait.split') }}
                <Range v-model="rig.neck" :min="Math.max(rig.left.y, rig.right.y, rig.mouth.y) + 0.01" :max="1" :step="0.001" />
              </label>
            </template>
            <div class="flex flex-wrap gap-2">
              <Button size="sm" color="primary" @click="preview = !preview">
                {{ preview ? t('settings.model-select.portrait.edit') : t('settings.model-select.portrait.preview') }}
              </Button>
              <Button v-if="!preview" size="sm" @click="reset">
                {{ t('settings.model-select.portrait.reset') }}
              </Button>
            </div>
          </div>
        </div>
      </template>
      <Skeleton v-else-if="!failed" class="h-64 w-full" />
      <Alert v-if="failed" tone="danger" :title="image ? t('settings.model-select.portrait.save-error') : t('settings.model-select.portrait.file-error')" />
    </div>
    <div :class="['mt-3 flex flex-wrap justify-end gap-2', 'shrink-0']">
      <Button size="sm" :disabled="!!action" @click="emit('close')">
        {{ t('settings.model-select.portrait.cancel') }}
      </Button>
      <template v-if="rig && image">
        <Button size="sm" :disabled="!!action" :loading="action === 'export'" @click="apply('export')">
          {{ t('settings.model-select.portrait.export') }}
        </Button>
        <Button size="sm" color="primary" variant="primary" :disabled="!!action" :loading="action === 'save'" @click="apply('save')">
          {{ t('settings.model-select.portrait.save') }}
        </Button>
      </template>
    </div>
  </Dialog>
</template>
