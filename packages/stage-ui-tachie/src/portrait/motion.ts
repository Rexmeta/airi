import type { TachieEmotion } from '../constants/emotions'

function bounded(value: number) {
  return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0
}

/** One instance per portrait. The caller advances the clock only while the stage runs. */
export class PortraitMotion {
  private elapsedSeconds = 0
  private nextBlinkSeconds = 2.4
  private gazeX = 0
  private gazeY = 0
  private turn = 0
  private jaw = 0
  private expression = 0
  private surprise = 0
  private targetExpression = 0
  private targetSurprise = 0

  react(emotion: TachieEmotion, intensity: number) {
    const amount = Math.max(0, bounded(intensity))
    this.targetExpression = ({ happy: 1, sad: -1, angry: -0.7, awkward: -0.4, curious: 0.4, neutral: 0, surprised: 0, think: 0, question: 0 })[emotion] * amount
    this.targetSurprise = emotion === 'surprised' ? amount : 0
  }

  sample(deltaSeconds: number, x: number, y: number, speech: number) {
    const dt = Math.min(Math.max(deltaSeconds, 0), 0.05)
    this.elapsedSeconds += dt
    const follow = (current: number, target: number, speed: number) => current + (target - current) * (1 - Math.exp(-dt * speed))
    this.gazeX = follow(this.gazeX, bounded(x), 14)
    this.gazeY = follow(this.gazeY, bounded(y), 14)
    this.turn = follow(this.turn, this.gazeX, 6)
    this.jaw = follow(this.jaw, Math.max(0, bounded(speech)), 24)
    this.expression = follow(this.expression, this.targetExpression, 6)
    this.surprise = follow(this.surprise, this.targetSurprise, 6)

    // The lids close faster than they open. Vary the interval without a wall clock or a timer.
    const blinkSeconds = this.elapsedSeconds - this.nextBlinkSeconds
    const blink = Math.max(0, Math.min(blinkSeconds / 0.07, (0.21 - blinkSeconds) / 0.14))
    if (blinkSeconds > 0.21)
      this.nextBlinkSeconds += 3.8 + Math.sin(this.elapsedSeconds * 2.7)

    return {
      gazeX: this.gazeX,
      gazeY: this.gazeY,
      turn: this.turn,
      breath: Math.sin(this.elapsedSeconds * 1.55),
      openness: (1 - blink * 0.93) * (1 + this.surprise * 0.16 - Math.max(0, this.expression) * 0.18),
      jaw: Math.max(this.jaw, this.surprise * 0.38),
      expression: this.expression,
    }
  }
}
