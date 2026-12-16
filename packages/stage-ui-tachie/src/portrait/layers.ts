import type { PortraitMotion } from './motion'
import type { Feature, PortraitRig } from './rig'

import { strToU8, zipSync } from 'fflate'

import { parseRig } from './rig'

/** Limit both the texture upload per frame and the working set of transparent layers. */
export const portraitSize = 1536

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context)
    throw new Error('Canvas unavailable')
  return context
}

/** Decode one raster frame, bake EXIF orientation into the pixels and discard metadata. */
export async function readPortrait(file: File) {
  if (file.size > 20 * 1024 * 1024 || !['image/png', 'image/webp', 'image/jpeg'].includes(file.type))
    throw new Error('Unsupported portrait')
  const source = await createImageBitmap(file)
  try {
    const scale = Math.min(1, portraitSize / Math.max(source.width, source.height))
    const width = Math.round(source.width * scale)
    const height = Math.round(source.height * scale)
    if (Math.min(width, height) < 64)
      throw new Error('Portrait too small')
    const image = surface(width, height)
    image.drawImage(source, 0, 0, width, height)
    return image.canvas
  }
  finally {
    source.close()
  }
}

function extract(base: CanvasRenderingContext2D, mask: PortraitRig[Feature]) {
  const { width, height } = base.canvas
  const cx = width * mask.x
  const cy = height * mask.y
  const rx = Math.max(width * mask.rx, 1)
  const ry = Math.max(height * mask.ry, 1)
  const x = Math.max(0, Math.floor(cx - rx))
  const y = Math.max(0, Math.floor(cy - ry))
  const w = Math.min(width - x, Math.ceil(cx + rx) - x)
  const h = Math.min(height - y, Math.ceil(cy + ry) - y)
  const layer = surface(w, h)
  const patch = base.getImageData(x, y, w, h)
  const fill = base.getImageData(x, y, w, h)

  // Replace the area behind the moving feature with skin sampled above and below it.
  // Feather the last 15% of the mask so gaze and blink never expose a hard cut.
  for (let row = 0; row < h; row++) {
    const v = (row + 0.5) / h
    for (let col = 0; col < w; col++) {
      const i = (row * w + col) * 4
      const distance = Math.hypot((x + col + 0.5 - cx) / rx, (y + row + 0.5 - cy) / ry)
      const alpha = Math.max(0, Math.min(1, (1 - distance) / 0.15))
      for (let channel = 0; channel < 3; channel++) {
        const top = patch.data[col * 4 + channel]
        const bottom = patch.data[((h - 1) * w + col) * 4 + channel]
        const skin = top * (1 - v) + bottom * v
        fill.data[i + channel] += (skin - fill.data[i + channel]) * alpha
      }
      patch.data[i + 3] *= alpha
    }
  }
  layer.putImageData(patch, 0, 0)
  base.putImageData(fill, x, y)
  return { canvas: layer.canvas, x, y, cx, cy, rx, ry }
}

type Pose = ReturnType<PortraitMotion['sample']>

/** The editor and the stage share the same masks, neutral fill, pivots and draw order. */
export class PortraitLayers {
  readonly canvas: HTMLCanvasElement
  private readonly context: CanvasRenderingContext2D
  private readonly neck: number
  private readonly head: HTMLCanvasElement
  private readonly body: HTMLCanvasElement
  private readonly features: Record<Feature, ReturnType<typeof extract>>

  constructor(source: HTMLCanvasElement | ImageBitmap | HTMLImageElement, rig: PortraitRig) {
    const { width, height } = source
    this.canvas = document.createElement('canvas')
    this.canvas.width = width
    this.canvas.height = height
    const context = this.canvas.getContext('2d')
    if (!context)
      throw new Error('Canvas unavailable')
    this.context = context
    this.neck = Math.max(1, Math.min(height - 1, Math.round(rig.neck * height)))
    const base = surface(width, height)
    base.drawImage(source, 0, 0)
    this.features = {
      left: extract(base, rig.left),
      right: extract(base, rig.right),
      mouth: extract(base, rig.mouth),
    }
    const head = surface(width, this.neck)
    const body = surface(width, height - this.neck)
    head.drawImage(base.canvas, 0, 0)
    body.drawImage(base.canvas, 0, -this.neck)
    this.head = head.canvas
    this.body = body.canvas
  }

  draw(pose: Pose) {
    const ctx = this.context
    const { width, height } = this.canvas
    const { left, right, mouth } = this.features
    const lift = pose.breath * this.body.height * 0.009
    const joint = this.neck - lift
    ctx.clearRect(0, 0, width, height)
    // Both transforms keep the neck line fixed. Breathing stretches the torso from its base.
    // Overlap one row to cover subpixel seams at the shared edge.
    ctx.drawImage(this.body, 0, joint - 1, width, height - joint + 1)
    ctx.save()
    ctx.translate(0, joint)
    ctx.transform(1, 0, -pose.turn * 0.024, 1 - pose.gazeY * 0.009, 0, 0)
    ctx.translate(0, -this.neck)
    ctx.drawImage(this.head, 0, 0)

    for (const eye of [left, right]) {
      ctx.save()
      ctx.translate(eye.cx + pose.gazeX * eye.rx * 0.11, eye.cy + (pose.gazeY * 0.08 + (1 - pose.openness) * 0.24) * eye.ry)
      ctx.scale(1, pose.openness)
      ctx.drawImage(eye.canvas, eye.x - eye.cx, eye.y - eye.cy)
      ctx.restore()
    }

    ctx.translate(mouth.cx, mouth.cy + pose.jaw * mouth.ry * 0.12)
    ctx.scale(1 + pose.expression * 0.12 - pose.jaw * 0.08, 1 + pose.jaw * 0.45)
    ctx.drawImage(mouth.canvas, mouth.x - mouth.cx, mouth.y - mouth.cy)
    // A closed lip line has no interior to stretch. Reveal a tapered opening as speech starts.
    if (pose.jaw > 0.02) {
      const halfWidth = mouth.rx * 0.58 * Math.sqrt(pose.jaw)
      const depth = mouth.ry * pose.jaw
      ctx.beginPath()
      ctx.moveTo(-halfWidth, 0)
      ctx.quadraticCurveTo(0, -depth * 0.52, halfWidth, 0)
      ctx.quadraticCurveTo(0, depth * 1.18, -halfWidth, 0)
      ctx.fillStyle = '#572637'
      ctx.fill()
    }
    ctx.restore()
  }

  /** Export full-size transparent PNGs so every layer lines up in an image editor. */
  async exportLayers(name: string) {
    const files: Record<string, Uint8Array> = {}
    const { width, height } = this.canvas
    const output = surface(width, height)
    const layers = {
      body: { canvas: this.body, x: 0, y: this.neck },
      head: { canvas: this.head, x: 0, y: 0 },
      ...this.features,
    }
    for (const [key, layer] of Object.entries(layers)) {
      output.clearRect(0, 0, width, height)
      output.drawImage(layer.canvas, layer.x, layer.y)
      files[`${key}.png`] = await pngBytes(output.canvas)
    }
    return archive(files, `${name}.layers.zip`)
  }
}

async function pngBytes(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob)
    throw new Error('Cannot encode portrait')
  return new Uint8Array(await blob.arrayBuffer())
}

function archive(files: Record<string, Uint8Array>, name: string) {
  const data = zipSync(files, { level: 0 })
  return new File([Uint8Array.from(data)], name, { type: 'application/zip' })
}

/** Store only the neutral pixels and masks. Rebuild the layers on each model load. */
export async function packPortrait(image: HTMLCanvasElement, rig: PortraitRig, name: string) {
  return archive({
    'airi-portrait.json': strToU8(JSON.stringify(parseRig(rig))),
    'neutral.png': await pngBytes(image),
  }, `${name}.tachie.zip`)
}
