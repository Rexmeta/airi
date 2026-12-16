import { BaseImageResource } from '@pixi/core'
import { Sprite } from '@pixi/sprite'

/** Tachie only needs two flat sprites. Keep their transforms and textures when WebGL is unavailable. */
export class CanvasStage {
  readonly view = document.createElement('canvas')
  readonly stage = new Sprite()
  readonly renderer = undefined
  private readonly context = this.view.getContext('2d')

  constructor(width: number, height: number) {
    if (!this.context)
      throw new Error('Tachie needs a 2D canvas or WebGL.')
    this.resize(width, height)
  }

  resize(width: number, height: number) {
    this.view.width = width
    this.view.height = height
  }

  render() {
    const ctx = this.context
    if (!ctx)
      return

    ctx.resetTransform()
    ctx.clearRect(0, 0, this.view.width, this.view.height)
    ctx.scale(this.stage.scale.x, this.stage.scale.y)
    for (const sprite of this.stage.children) {
      if (!(sprite instanceof Sprite) || !sprite.visible)
        continue
      const resource = sprite.texture.baseTexture.resource
      if (!(resource instanceof BaseImageResource))
        continue
      ctx.drawImage(
        resource.source,
        sprite.x - sprite.anchor.x * sprite.width,
        sprite.y - sprite.anchor.y * sprite.height,
        sprite.width,
        sprite.height,
      )
    }
  }

  destroy(removeView?: boolean) {
    this.stage.destroy()
    if (removeView)
      this.view.remove()
  }
}
