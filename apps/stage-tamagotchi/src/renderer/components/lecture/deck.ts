import type { LessonSlide } from '../../../shared/eventa/lecture'

import { strFromU8, unzip } from 'fflate'

function entries(file: Uint8Array) {
  return new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    let budget = 32 * 1024 * 1024
    unzip(file, {
      filter(entry) {
        if (!/^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels)|notesSlides\/notesSlide\d+\.xml)$/.test(entry.name))
          return false
        budget -= entry.originalSize
        if (budget < 0 || entry.originalSize > 2 * 1024 * 1024)
          throw new Error('Presentation XML exceeds the size limit')
        return true
      },
    }, (error, data) => error ? reject(error) : resolve(data))
  })
}

function elements(root: Document | Element, name: string) {
  return Array.from(root.getElementsByTagNameNS('*', name))
}

function paragraphs(root: Document | Element) {
  return elements(root, 'p').map(p => elements(p, 't').map(t => t.textContent).join('')).join('\n').trim()
}

export async function loadDeck(file: File): Promise<LessonSlide[]> {
  if (file.size > 100 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.pptx'))
    throw new Error('Expected a PPTX file of at most 100 MiB')
  const files = await entries(new Uint8Array(await file.arrayBuffer()))
  function xml(path: string) {
    if (!files[path])
      throw new Error('Missing slide document')
    const source = strFromU8(files[path])
    if (/<!DOCTYPE/i.test(source))
      throw new Error('Unexpected XML declaration')
    const doc = new DOMParser().parseFromString(source, 'application/xml')
    if (elements(doc, 'parsererror').length)
      throw new Error('Invalid slide document')
    return doc
  }
  function links(path: string, type: 'slide' | 'notesSlide') {
    return elements(xml(path), 'Relationship').filter(rel =>
      rel.getAttribute('Type')?.endsWith(`/${type}`) && rel.getAttribute('TargetMode') !== 'External')
  }
  const targets = new Map(links('ppt/_rels/presentation.xml.rels', 'slide')
    .map(rel => [rel.getAttribute('Id'), rel.getAttribute('Target')]))
  const slides = elements(xml('ppt/presentation.xml'), 'sldId')
  if (!slides.length || slides.length > 500)
    throw new Error('Expected 1 to 500 slides')
  // Slide and notes filenames can both be out of order after edits. Follow both relationships.
  return slides.map((id, index) => {
    const key = Array.from(id.attributes).find(attr => attr.localName === 'id' && attr.namespaceURI)?.value
    const target = targets.get(key ?? '') ?? ''
    const name = /^(?:\/ppt\/)?slides\/(slide\d+\.xml)$/.exec(target)?.[1]
    if (!name)
      throw new Error('Missing slide relationship')
    const rels = `ppt/slides/_rels/${name}.rels`
    const notesTarget = files[rels] ? links(rels, 'notesSlide')[0]?.getAttribute('Target') : undefined
    const notesName = /^(?:\.\.\/|\/ppt\/)notesSlides\/(notesSlide\d+\.xml)$/.exec(notesTarget ?? '')?.[1]
    const notes = notesName
      ? elements(xml(`ppt/notesSlides/${notesName}`), 'sp')
          .filter(shape => elements(shape, 'ph').some(ph => ph.getAttribute('type') === 'body'))
          .map(paragraphs)
          .join('\n')
      : ''
    if (notes.length > 32768)
      throw new Error('Speaker notes exceed the size limit')
    return { index: index + 1, total: slides.length, text: paragraphs(xml(`ppt/slides/${name}`)).slice(0, 8192), notes }
  })
}
