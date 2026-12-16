import { FaceLandmarker } from '@mediapipe/tasks-vision'

/** Detects a single face in a still image without opening a camera or a video session. */
export async function detectPortrait(image: HTMLCanvasElement) {
  // Vite gives each production asset a different hash. Resolve both files individually.
  const detector = await FaceLandmarker.createFromOptions({
    wasmLoaderPath: new URL('../../tasks/assets/wasm/vision_wasm_internal.js', import.meta.url).href,
    wasmBinaryPath: new URL('../../tasks/assets/wasm/vision_wasm_internal.wasm', import.meta.url).href,
  }, {
    baseOptions: { modelAssetPath: new URL('../../tasks/assets/face_landmarker.task', import.meta.url).href },
    runningMode: 'IMAGE',
    numFaces: 1,
  })
  try {
    return detector.detect(image).faceLandmarks[0]
  }
  finally {
    detector.close()
  }
}
