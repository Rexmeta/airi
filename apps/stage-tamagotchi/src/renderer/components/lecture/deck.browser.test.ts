import { strToU8, zipSync } from 'fflate'
import { expect, it } from 'vitest'

import { loadDeck } from './deck'

function presentation(target = '../notesSlides/notesSlide9.xml') {
  const bytes = zipSync({
    'ppt/presentation.xml': strToU8('<deck xmlns:r="urn:rel"><sldId id="7" r:id="a"/><sldId id="8" r:id="b"/></deck>'),
    'ppt/_rels/presentation.xml.rels': strToU8('<rels><Relationship Id="b" Type="urn:r/slide" Target="slides/slide1.xml"/><Relationship Id="a" Type="urn:r/slide" Target="slides/slide3.xml"/></rels>'),
    'ppt/slides/slide1.xml': strToU8('<slide/>'),
    'ppt/slides/slide3.xml': strToU8('<slide><p><t>Title</t></p></slide>'),
    'ppt/slides/_rels/slide3.xml.rels': strToU8(`<rels><Relationship Type="urn:r/notesSlide" Target="${target}"/></rels>`),
    'ppt/notesSlides/notesSlide9.xml': strToU8('<notes><sp><ph type="ftr"/><p><t>footer</t></p></sp><sp><ph type="body"/><p><t>발표자</t><t> 노트</t></p><p><t>둘</t></p></sp></notes>'),
  })
  return new File([new Uint8Array(bytes)], 'lesson.pptx')
}

it('follows slide and note relationships and skips footer placeholders', async () => {
  expect(await loadDeck(presentation())).toEqual([
    { index: 1, total: 2, text: 'Title', notes: '발표자 노트\n둘' },
    { index: 2, total: 2, text: '', notes: '' },
  ])
})

it('ignores remote note references and rejects invalid archives', async () => {
  expect((await loadDeck(presentation('https://example.com/notesSlide9.xml')))[0].notes).toBe('')
  await expect(loadDeck(new File(['invalid'], 'lesson.pptx'))).rejects.toThrow()
})
