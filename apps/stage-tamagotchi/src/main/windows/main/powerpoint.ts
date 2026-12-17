import type { SlideShowState } from '../../../shared/eventa/lecture'

import { Buffer } from 'node:buffer'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { env, platform } from 'node:process'
import { createInterface } from 'node:readline'

import * as v from 'valibot'

// A fixed command reads only the running slide show. No document or renderer text enters the command.
// PowerPoint uses placeholder type 2 for the notes body, alongside the slide image, date and footer.
const reader = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
function Read-Slide {
  $app = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
  if ($app.SlideShowWindows.Count -eq 0) { return @{status='waiting'} }
  if ($app.SlideShowWindows.Count -gt 1) { return @{status='multiple'} }
  $show = $app.SlideShowWindows.Item(1)
  if ($show.View.State -eq 5) { return @{status='waiting'} }
  $page = $show.View.Slide
  $notes = foreach ($shape in $page.NotesPage.Shapes) {
    if ($shape.Type -eq 14 -and $shape.PlaceholderFormat.Type -eq 2 -and $shape.HasTextFrame -and $shape.TextFrame.HasText) {
      $shape.TextFrame.TextRange.Text
    }
  }
  $content = foreach ($shape in $page.Shapes) {
    if ($shape.Visible -and $shape.HasTextFrame -and $shape.TextFrame.HasText) { $shape.TextFrame.TextRange.Text }
  }
  $body = $notes -join [Environment]::NewLine
  $text = $content -join [Environment]::NewLine
  if ($body.Length -gt 32768) { return @{status='unavailable'} }
  return @{status='slide'; slide=@{index=$page.SlideIndex; total=$show.Presentation.Slides.Count; text=$text.Substring(0,[Math]::Min(8192,$text.Length)); notes=$body}}
}
$misses = 0
while ($true) {
  try {
    $data = Read-Slide
    $misses = 0
  }
  catch {
    # PowerPoint can reject a COM call during a slide transition.
    $misses++
    if ($misses -lt 3) {
      Start-Sleep -Milliseconds 300
      continue
    }
    $data = @{status='waiting'}
  }
  [Console]::WriteLine(($data | ConvertTo-Json -Compress -Depth 4))
  Start-Sleep -Milliseconds 550
}
`

const positive = v.pipe(v.number(), v.integer(), v.minValue(1))
const stateSchema = v.union([
  v.object({ status: v.picklist(['waiting', 'multiple', 'unavailable']) }),
  v.object({
    status: v.literal('slide'),
    slide: v.object({ index: positive, total: positive, text: v.pipe(v.string(), v.maxLength(8192)), notes: v.pipe(v.string(), v.maxLength(32768)) }),
  }),
])

export function decodeSlide(line: string): SlideShowState {
  const result = v.parse(stateSchema, JSON.parse(line))
  if (result.status === 'slide' && result.slide.index > result.slide.total)
    throw new Error('Invalid slide number')
  return result
}

export function watchPowerPoint(publish: (state: SlideShowState) => void) {
  if (platform !== 'win32' || !env.SystemRoot) {
    publish({ status: 'unavailable' })
    return () => {}
  }
  const executable = join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(reader, 'utf16le').toString('base64')], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const lines = createInterface({ input: child.stdout })
  let previous = ''
  let started = false
  let stopped = false
  const timeout = setTimeout(fail, 10000)
  function stop() {
    if (stopped)
      return
    stopped = true
    clearTimeout(timeout)
    lines.close()
    child.kill()
  }
  function fail() {
    if (!stopped) {
      stop()
      publish({ status: 'unavailable' })
    }
  }
  child.on('error', fail)
  child.on('exit', fail)
  lines.on('line', (line) => {
    if (stopped)
      return
    timeout.refresh()
    if (previous === line)
      return
    previous = line
    try {
      const state = decodeSlide(line)
      if (started && state.status !== 'slide') {
        stop()
        publish(state.status === 'waiting' ? { status: 'ended' } : state)
        return
      }
      started = state.status === 'slide'
      publish(state)
    }
    catch {
      fail()
    }
  })
  return stop
}
