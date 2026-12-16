import { useFileDialog } from '@vueuse/core'
import { defineAsyncComponent, shallowRef } from 'vue'

import { DisplayModelFormat, useDisplayModelsStore } from '../../../../stores/display-models'

export const PortraitImport = defineAsyncComponent(() => import('./portrait-import.vue'))

export function usePortraitImport(onImported: (id: string) => void | Promise<void>) {
  const models = useDisplayModelsStore()
  const portraitFile = shallowRef<File>()
  const portraitDialog = useFileDialog({ accept: 'image/png,image/jpeg,image/webp', multiple: false, reset: true })
  portraitDialog.onChange(files => portraitFile.value = files?.[0])

  async function savePortrait(file: File) {
    const model = await models.addDisplayModel(DisplayModelFormat.TachieZip, file)
    await onImported(model.id)
  }

  return { portraitFile, portraitDialog, savePortrait }
}
