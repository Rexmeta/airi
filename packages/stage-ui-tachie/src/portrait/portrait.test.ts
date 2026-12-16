import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import { resolveTachieArchiveLayout, validateTachieZip } from '../utils/tachie-archive'
import { PortraitMotion } from './motion'
import { alignFeatures, estimatePortrait, fitLandmarks, parseRig } from './rig'

function drawing() {
  const data = new Uint8ClampedArray(100 * 100 * 4).fill(255)
  for (const [x, y] of [[36, 34], [64, 34], [50, 51]]) {
    for (let dx = -4; dx <= 4; dx++) {
      const offset = (y * 100 + x + dx) * 4
      data.fill(0, offset, offset + 3)
    }
  }
  return { width: 100, height: 100, data, colorSpace: 'srgb' } as const
}

describe('portrait placement', () => {
  it('uses visible marks when the drawing has no face landmarks', () => {
    const pixels = drawing()
    const masks = estimatePortrait(pixels)
    expect(masks.left.y).toBeCloseTo(0.34)
    expect(masks.right.y).toBeCloseTo(0.34)
    expect(masks.left.x).toBeLessThan(masks.right.x)
    expect(masks.mouth.y).toBeCloseTo(0.51)
    expect(parseRig(masks)).toEqual(masks)
    expect(fitLandmarks([])).toBeUndefined()
  })

  it('centers a misplaced mouth mask on a drawn lip line', () => {
    const pixels = drawing()
    const masks = estimatePortrait(pixels)
    masks.mouth.y = 0.55
    masks.mouth.ry = 0.06
    const result = alignFeatures(masks, pixels)
    expect(result.mouth.y).toBeCloseTo(0.515)
    expect(result.mouth.y).toBeLessThan(result.neck)
  })

  it('maps face contours and rejects a profile with overlapping eyes', () => {
    const points = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.4 }))
    for (const i of [33, 133, 159, 145, 160, 144])
      points[i].x = 0.3
    points[33].x = 0.2
    points[17].y = 0.8
    points[152].y = 0.9
    expect(fitLandmarks(points)?.left.x).toBeCloseTo(0.25)
    expect(fitLandmarks(points)?.neck).toBeGreaterThan(0.8)
    points[33].x = 0.7
    expect(fitLandmarks(points)).toBeUndefined()
  })

  it('rejects transparent images and unsafe rig dimensions', () => {
    const pixels = drawing()
    const rig = estimatePortrait(pixels)
    pixels.data.fill(0)
    expect(() => estimatePortrait(pixels)).toThrow()
    expect(() => parseRig({ ...rig, neck: 0 })).toThrow()
    expect(() => parseRig({ ...rig, mouth: { ...rig.mouth, rx: 0 } })).toThrow()
    expect(() => parseRig({ ...rig, version: 2 })).toThrow()
  })

  it('recognizes only a manifest next to the neutral image', () => {
    const layout = resolveTachieArchiveLayout(['a/neutral.png', 'a/airi-portrait.json', 'airi-portrait.json'])
    expect(layout.ignoredEntries).toEqual(['airi-portrait.json'])
  })

  it('rejects a corrupt rig before decoding images', async () => {
    const zip = zipSync({ 'neutral.png': new Uint8Array(), 'airi-portrait.json': strToU8('{}') })
    const report = await validateTachieZip(new File([Uint8Array.from(zip)], 'broken.tachie.zip'))
    expect(report.status).toBe('INVALID')
    expect(report.errors).toContain('Invalid portrait rig.')
  })
})

describe('portrait motion', () => {
  it('clamps large deltas and eases the head behind the eyes', () => {
    const motion = new PortraitMotion()
    const first = motion.sample(60, 100, -100, 10)
    expect(first).toEqual(new PortraitMotion().sample(0.05, 1, -1, 1))
    expect(first.turn).toBeLessThan(first.gazeX)
    expect(first.jaw).toBeGreaterThan(0)
    expect(motion.sample(0, 0, 0, 0)).toEqual(first)
    expect(motion.sample(0.05, 0, 0, 0).jaw).toBeLessThan(first.jaw)
  })

  it('closes and reopens the eyes on the frame clock', () => {
    const motion = new PortraitMotion()
    for (let i = 0; i < 49; i++)
      motion.sample(0.05, 0, 0, 0)
    expect(motion.sample(0.02, 0, 0, 0).openness).toBeCloseTo(0.07)
    for (let i = 0; i < 3; i++)
      motion.sample(0.05, 0, 0, 0)
    expect(motion.sample(0, 0, 0, 0).openness).toBe(1)
  })

  it('blends an expression into speech and releases it on neutral', () => {
    const motion = new PortraitMotion()
    motion.react('surprised', 1)
    const first = motion.sample(0.05, 0, 0, 0)
    expect(first.openness).toBeGreaterThan(1)
    expect(first.jaw).toBeGreaterThan(0)
    motion.react('neutral', 1)
    expect(motion.sample(0.05, 0, 0, 0).openness).toBeLessThan(first.openness)
  })
})
