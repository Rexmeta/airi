import { expect, it } from 'vitest'

import { decodeSlide } from './powerpoint'

it('keeps the PowerPoint notes as plain Unicode data', () => {
  const state = { status: 'slide', slide: { index: 2, total: 5, text: '교육', notes: '첫 문장.\r다음 문장.' } }
  expect(decodeSlide(JSON.stringify(state))).toEqual(state)
})

it.each(['waiting', 'unavailable', 'multiple'])('reports %s without leaking notes', (status) => {
  expect(decodeSlide(JSON.stringify({ status, notes: 'discard' }))).toEqual({ status })
})

it('rejects invalid slide numbers and missing notes fields', () => {
  expect(() => decodeSlide('{"status":"slide","slide":{"index":2,"total":1,"notes":"","text":""}}')).toThrow()
  expect(() => decodeSlide('{"status":"slide","slide":{"index":1,"total":1}}')).toThrow()
})
