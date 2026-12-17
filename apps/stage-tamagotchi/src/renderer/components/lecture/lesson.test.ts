import { expect, it, vi } from 'vitest'

import { passages, questionContext, useLesson } from './lesson'

const first = { index: 1, total: 2, text: 'First', notes: '첫 문장입니다.\r두 번째입니다.' }
const second = { ...first, index: 2, text: 'Second', notes: 'Next slide.' }

it('separates PowerPoint paragraphs and limits synthesis requests', () => {
  expect(passages(first.notes)).toEqual(['첫 문장입니다.', '두 번째입니다.'])
  expect(passages('  \n \v ')).toEqual([])
  expect(passages('a'.repeat(401)).map(s => s.length)).toEqual([400, 1])
})

it('interrupts at the active sentence, speaks a reply and resumes from that sentence', async () => {
  const speech = vi.fn(async (_text: string, _signal: AbortSignal) => {})
  const held = Promise.withResolvers<void>()
  speech.mockResolvedValueOnce(undefined).mockReturnValueOnce(held.promise)
  const answer = vi.fn(async () => 'A short answer.')
  const lesson = useLesson(speech, answer)
  lesson.show(first)
  await vi.waitFor(() => expect(lesson.position.value).toBe(1))
  await lesson.ask('Why?')
  expect(speech.mock.calls[1][1].aborted).toBe(true)
  held.resolve()
  await lesson.read()
  expect(speech.mock.calls.map(([text]) => text)).toEqual(['첫 문장입니다.', '두 번째입니다.', 'A short answer.', '두 번째입니다.'])
  expect(lesson.phase.value).toBe('done')
})

it('ignores a late answer after the slide changes and keeps reading paused', async () => {
  const answer = Promise.withResolvers<string>()
  const speech = vi.fn(async () => {})
  const lesson = useLesson(speech, () => answer.promise)
  lesson.show(first)
  const asking = lesson.ask('Question')
  lesson.show(second)
  answer.resolve('stale')
  await asking
  expect(lesson.reply.value).toBe('')
  expect(lesson.phase.value).toBe('paused')
  expect(speech).toHaveBeenCalledTimes(1)
  await lesson.read()
  expect(speech).toHaveBeenLastCalledWith(second.notes, expect.any(AbortSignal))
})

it('changes the narration immediately and never reads a blank slide', async () => {
  const speak = vi.fn(async (_text: string, _signal: AbortSignal) => {})
  const lesson = useLesson(speak, async () => '')
  lesson.show(first)
  lesson.show(second)
  expect(speak.mock.calls[0][1].aborted).toBe(true)
  expect(speak.mock.calls[1][0]).toBe(second.notes)
  lesson.show({ ...second, notes: '' })
  await Promise.resolve()
  expect(speak).toHaveBeenCalledTimes(2)
  expect(lesson.phase.value).toBe('done')
})

it('keeps the answer on screen if voice output fails', async () => {
  const lesson = useLesson(async () => {
    throw new Error('No voice')
  }, async () => 'Visible answer')
  lesson.show(second)
  await lesson.ask('Question')
  expect(lesson.error.value).toBe('voice')
  expect(lesson.reply.value).toBe('Visible answer')
  lesson.show()
  expect(lesson.reply.value).toBe('')
  expect(lesson.slide.value).toBeUndefined()
})

it('puts slide and question text in a data turn only', () => {
  const request = questionContext({ ...first, notes: 'secret note' }, 'hello')
  expect(request.turns.map(turn => turn.type)).toEqual(['system', 'user'])
  expect(JSON.stringify(request.turns[0])).not.toContain('secret note')
  expect(JSON.stringify(request.turns[1])).toContain('secret note')
})
