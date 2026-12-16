import type { InferOutput } from 'valibot'

import { check, literal, maxValue, minValue, number, object, parse, pipe } from 'valibot'

const coordinate = pipe(number(), minValue(0), maxValue(1))
const radius = pipe(number(), minValue(0.002), maxValue(0.5))
const feature = object({ x: coordinate, y: coordinate, rx: radius, ry: radius })
const schema = pipe(object({
  version: literal(1),
  left: feature,
  right: feature,
  mouth: feature,
  neck: coordinate,
}), check(rig => rig.neck > Math.max(rig.left.y, rig.right.y, rig.mouth.y)))

/** Coordinates and radii are fractions of the image dimensions. Left and right follow the viewer. */
export type PortraitRig = InferOutput<typeof schema>
export type Feature = 'left' | 'right' | 'mouth'

interface Point {
  x: number
  y: number
}

export function parseRig(value: unknown) {
  return parse(schema, value)
}

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value))
}

/** Converts MediaPipe contours into padded masks. A profile with only one visible eye needs manual placement. */
export function fitLandmarks(points: Point[] | undefined): PortraitRig | undefined {
  if (!points || points.length < 468)
    return

  function bounds(indices: number[], padding: number) {
    const xs = indices.map(i => points![i].x)
    const ys = indices.map(i => points![i].y)
    const width = Math.max(...xs) - Math.min(...xs)
    const height = Math.max(...ys) - Math.min(...ys)
    return {
      x: clamp((Math.min(...xs) + Math.max(...xs)) / 2),
      y: clamp((Math.min(...ys) + Math.max(...ys)) / 2),
      rx: clamp(width * padding, 0.005, 0.5),
      ry: clamp(height * 0.85, 0.005, 0.5),
    }
  }

  const left = bounds([33, 133, 159, 145, 160, 144], 0.65)
  const right = bounds([362, 263, 386, 374, 387, 373], 0.65)
  const mouth = bounds([61, 291, 0, 17, 13, 14], 0.64)
  if (left.x + left.rx >= right.x - right.rx || mouth.y <= Math.max(left.y, right.y) || mouth.y >= 0.99)
    return
  return { version: 1, left, right, mouth, neck: clamp(Math.max(points[152].y, mouth.y + mouth.ry * 1.5)) }
}

/** Finds paired dark marks in the upper silhouette when the face detector misses a drawing. */
export function estimatePortrait({ width, height, data }: ImageData): PortraitRig {
  let x0 = width
  let y0 = height
  let x1 = 0
  let y1 = 0
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3] < 64)
      continue
    const x = i % width
    const y = Math.floor(i / width)
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (x1 <= x0 || y1 <= y0)
    throw new Error('Empty portrait')

  const size = Math.min(x1 - x0, (y1 - y0) * 0.85)
  const center = Math.round((x0 + x1) / 2)
  const offset = Math.max(1, Math.round(size * 0.09))
  const light = (x: number, y: number) => {
    const i = (y * width + x) * 4
    return data[i + 3] >= 64 ? (data[i] + data[i + 1] * 2 + data[i + 2]) / 4 : 0
  }
  const contrast = (x: number, y: number) =>
    Math.min(light(x, y - offset), light(x, y + offset)) - light(x, y)

  let gap = size * 0.16
  let eyeY = y0 + size * 0.44
  let best = 18
  for (let y = Math.ceil(y0 + size * 0.22); y < y0 + size * 0.65; y++) {
    for (let dx = Math.ceil(size * 0.08); dx < size * 0.26; dx++) {
      const score = Math.min(contrast(center - dx, y), contrast(center + dx, y))
        - Math.abs(y - y0 - size * 0.44) - Math.abs(dx - size * 0.16)
      if (score > best) {
        best = score
        eyeY = y
        gap = dx
      }
    }
  }
  let mouthY = eyeY + gap * 1.18
  best = 18
  for (let y = Math.ceil(eyeY + gap * 0.6); y < Math.min(y1 - offset, eyeY + gap * 1.8); y++) {
    const score = contrast(center, y) - Math.abs(y - eyeY - gap * 1.18)
    if (score > best) {
      best = score
      mouthY = y
    }
  }

  const eye = (x: number) => ({
    x: clamp(x / width),
    y: eyeY / height,
    rx: clamp(gap * 0.62 / width, 0.005),
    ry: clamp(gap * 0.48 / height, 0.005),
  })
  return {
    version: 1,
    left: eye(center - gap),
    right: eye(center + gap),
    mouth: { ...eye(center), y: clamp(mouthY / height, 0, 0.99), ry: clamp(gap * 0.29 / height, 0.005) },
    neck: clamp((mouthY + gap * 0.95) / height),
  }
}

/** Center each mask on the visible ink. Face landmarks often miss the lip line on stylized faces. */
export function alignFeatures(rig: PortraitRig, pixels: ImageData): PortraitRig {
  const { data, width, height } = pixels
  function align(key: Feature) {
    const mask = rig[key]
    const cx = mask.x * width
    const cy = mask.y * height
    const rx = mask.rx * width
    const ry = mask.ry * height
    const x0 = Math.max(0, Math.floor(cx - rx * 0.75))
    const x1 = Math.min(width, Math.ceil(cx + rx * 0.75))
    const y0 = Math.max(0, Math.floor(cy - ry * 1.25))
    const y1 = Math.min(height, Math.ceil(cy + ry * 1.25))

    let total = 0
    let sum = 0
    let squares = 0
    for (let x = x0; x < x1; x++) {
      const light = (y: number) => {
        const i = (y * width + x) * 4
        return data[i + 3] < 64 ? 0 : (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      }
      const background = Math.max(light(y0), light(y1 - 1))
      for (let y = y0; y < y1; y++) {
        const weight = Math.max(0, background - light(y) - 32)
        total += weight
        sum += weight * (y + 0.5)
        squares += weight * (y + 0.5) ** 2
      }
    }
    if (total < (x1 - x0) * (y1 - y0) * 2)
      return mask

    const mean = sum / total
    const spread = Math.sqrt(Math.max(0, squares / total - mean ** 2))
    return {
      ...mask,
      y: clamp(mean / height, 0, 0.99),
      rx: clamp(mask.rx * (key === 'mouth' ? 1 : 1.2), 0.002, 0.5),
      ry: clamp(Math.max(ry, spread * 2.9) / height, 0.002, 0.5),
    }
  }
  const left = align('left')
  const right = align('right')
  const mouth = align('mouth')
  const neck = clamp(Math.max(rig.neck, left.y + left.ry, right.y + right.ry, mouth.y + mouth.ry))
  return { version: 1, left, right, mouth, neck }
}
