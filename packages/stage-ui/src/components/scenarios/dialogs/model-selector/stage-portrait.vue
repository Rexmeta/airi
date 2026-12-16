<script setup lang="ts">
import { BasicButton, Button } from '@proj-airi/ui'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { useDownload } from '../../../../composables/download'
import { DisplayModelFormat } from '../../../../stores/display-models'
import { useAiriCardStore } from '../../../../stores/modules/airi-card'
import { useSettingsStageModel } from '../../../../stores/settings/stage-model'
import { PortraitImport, usePortraitImport } from './use-portrait-import'

const { t } = useI18n()
const cards = useAiriCardStore()
const stage = useSettingsStageModel()
const archive = computed(() => {
  const model = stage.stageModelSelectedDisplayModel
  return model?.type === 'file' && model.format === DisplayModelFormat.TachieZip ? model.file : undefined
})

let targetCardId: string | undefined
const { portraitFile, portraitDialog, savePortrait } = usePortraitImport(async (id) => {
  if (cards.activeCardId !== targetCardId || !await cards.setActiveCardDefaultAvatarModel(id))
    throw new Error('Cannot apply the image avatar to the selected character')
})

function chooseImage() {
  targetCardId = cards.activeCardId
  portraitDialog.open()
}

function downloadModel() {
  if (archive.value)
    useDownload(archive.value, archive.value.name).download()
}
</script>

<template>
  <div v-if="cards.activeCard" :class="['pointer-events-auto flex items-center gap-2']">
    <Button size="sm" color="primary" variant="primary" :aria-label="t('settings.model-select.portrait.menu')" :title="t('settings.model-select.portrait.menu')" @click="chooseImage">
      <span :class="['flex items-center gap-1.5']">
        <span aria-hidden="true" :class="['i-solar:gallery-add-linear size-5']" />
        <span :class="['hidden md:inline']">{{ t('settings.model-select.portrait.menu') }}</span>
      </span>
    </Button>
    <BasicButton
      v-if="archive"
      size="unset"
      :class="['size-9 flex items-center justify-center rounded-full bg-neutral-50/80 text-neutral-600 dark:bg-neutral-900/80 dark:text-neutral-200']"
      :aria-label="t('settings.model-select.portrait.download')"
      :title="t('settings.model-select.portrait.download')"
      @click="downloadModel"
    >
      <span aria-hidden="true" :class="['i-solar:download-linear size-5']" />
    </BasicButton>
    <PortraitImport v-if="portraitFile" :file="portraitFile" :save="savePortrait" @close="portraitFile = undefined" />
  </div>
</template>
