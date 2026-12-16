# `@proj-airi/stage-ui-tachie`

Tachie renders a rigged portrait or a set of static emotion images.

## What it does

- Loads `.tachie.zip` archives from local files, blob URLs, or HTTP(S) URLs.
- Selects images through AIRI's shared emotion vocabulary.
- Renders the active image with PixiJS on a transparent, responsive canvas. When WebGL is unavailable, Canvas 2D draws the same layers without the shadow filter.
- Persists scale, position, render scale, and theme-colored shadow settings.
- Exposes canvas capture for stage screenshots and theme-color extraction.

## Archive format

`neutral` is required. Every other image is optional, and missing emotions fall
back to `neutral`. File extensions are not part of the protocol; image content
only needs to be decodable by the browser.

```text
character.tachie.zip
├── neutral.png
├── happy.webp
└── surprised.jpg
```

A single wrapping directory is also accepted:

```text
character.tachie.zip
└── character/
    ├── neutral.png
    └── happy.webp
```

Supported names are `neutral`, `happy`, `sad`, `angry`, `think`, `surprised`,
`awkward`, `question`, and `curious`. Matching is case-insensitive. Every
recognized image must use the same pixel dimensions.

## How to use

```vue
<script setup lang="ts">
import { TachieScene } from '@proj-airi/stage-ui-tachie'
</script>

<template>
  <TachieScene :model-src="modelUrl" />
</template>
```

## Rig a portrait

1. On the web stage, choose **Image avatar** in the header. You can also choose **Import** and **Image avatar** in the model selector.
2. Choose a PNG, JPEG or WebP file up to 20 MiB. Use one front-facing character with a transparent background and a closed mouth.
3. Drag each ellipse over its feature. Adjust its width and height to include the outline.
4. Place the line below the chin. Test the motion and adjust the masks.
5. Choose **Download PNG layers** for separate head, torso, left eye, right eye and mouth images.
6. Choose **Add model**. The web header applies the model to the current character. In the model selector, pick the new model to apply it.

Use **Download model ZIP** in the web header to save a copy of the active Tachie file. You can import this file on another device.

The browser runs MediaPipe locally. If it finds no face, the editor estimates the positions from contrast and the visible silhouette.
The importer scales the longer side to at most 1536 pixels. Both sides must retain at least 64 pixels.

The model stores the image as `neutral.png` and the rig as `airi-portrait.json`.
Version 1 stores the neck height and three ellipses, each with a center and two radii.
All coordinates use fractions of the image width or height. The origin is the top left.
The renderer reconstructs the five layers on load. The PNG export is a separate editing aid.

The neck line splits the entire image. A painted background moves with the character.
Glasses, overlapping hair or a side view can interfere with the masks.
For independent hair strands, a full skeleton or separate phoneme shapes, use an authored Live2D, Spine or VRM model.
