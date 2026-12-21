import { defineEventa, defineInvokeEventa } from '@moeru/eventa'

export interface LessonSlide {
  index: number
  total: number
  text: string
  notes: string
}

export type SlideShowState = { status: 'waiting' | 'unavailable' | 'ended' | 'multiple' } | { status: 'slide', slide: LessonSlide }

export const lectureMode = defineInvokeEventa<void, 'live' | 'manual' | 'off'>('eventa:invoke:lecture:mode')
export const slideShowChanged = defineEventa<SlideShowState>('eventa:lecture:slide')
