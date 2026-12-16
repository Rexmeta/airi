<script setup lang="ts">
import { TachieScene } from '@proj-airi/stage-ui-tachie'
import { Button } from '@proj-airi/ui'
import { useFileDialog, useMouse, useObjectUrl } from '@vueuse/core'
import { computed, shallowRef } from 'vue'

import PortraitImport from './portrait-import.vue'

const file = shallowRef<File>()
const archive = shallowRef<File>()
const source = useObjectUrl(archive)
const dialog = useFileDialog({ accept: 'image/png,image/jpeg,image/webp', multiple: false, reset: true })
const { x, y } = useMouse()
const cursor = computed(() => ({ x: x.value, y: y.value }))
dialog.onChange(files => file.value = files?.[0])

async function save(model: File) {
  archive.value = model
}

function invalid() {
  file.value = new File(['broken'], 'broken.png', { type: 'image/png' })
}
</script>

<template>
  <Story title="Model selector / Image avatar">
    <div class="flex gap-3">
      <Button @click="dialog.open()">
        Choose portrait
      </Button>
      <Button @click="invalid">
        Invalid image
      </Button>
    </div>
    <PortraitImport v-if="file" :file="file" :save="save" @close="file = undefined" />
    <div v-if="source" class="h-96">
      <TachieScene :model-src="source" :cursor-position="cursor" />
    </div>
  </Story>
</template>
