// Draws the red dot that marks the tray and taskbar icons while backups need
// attention. Works on raw BGRA bitmaps, the format nativeImage uses on Windows.

const RED = { b: 0x26, g: 0x26, r: 0xdc }; // #DC2626
const WHITE = { b: 0xff, g: 0xff, r: 0xff };

/**
 * Paints a dot with a white ring, centred at (cx, cy), onto a BGRA bitmap of the
 * given width. Pixels are blended at the edges so the dot looks round when small.
 */
export function paintDot(bitmap: Buffer, width: number, cx: number, cy: number, radius: number): Buffer {
  const out = Buffer.from(bitmap);
  const height = out.length / 4 / width;
  const ring = Math.max(1, radius * 0.25);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const distance = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const coverage = clamp(radius + ring - distance + 0.5); // Ring and dot together
      if (coverage <= 0) continue;
      const color = distance <= radius - 0.5 ? RED : distance <= radius + 0.5 ? mix(RED, WHITE, distance - radius + 0.5) : WHITE;
      const i = (y * width + x) * 4;
      const alpha = out[i + 3] / 255;
      const outAlpha = coverage + alpha * (1 - coverage);
      out[i] = Math.round((color.b * coverage + out[i] * alpha * (1 - coverage)) / outAlpha);
      out[i + 1] = Math.round((color.g * coverage + out[i + 1] * alpha * (1 - coverage)) / outAlpha);
      out[i + 2] = Math.round((color.r * coverage + out[i + 2] * alpha * (1 - coverage)) / outAlpha);
      out[i + 3] = Math.round(outAlpha * 255);
    }
  }
  return out;
}

/** A square bitmap holding only a dot, for the taskbar's overlay icon. */
export function dotBitmap(size: number): Buffer {
  const half = size / 2;
  return paintDot(Buffer.alloc(size * size * 4), size, half, half, half * 0.7);
}

/** Paints a dot in the bottom-right corner of an icon's bitmap. */
export function withCornerDot(bitmap: Buffer, width: number, height: number): Buffer {
  const radius = Math.min(width, height) * 0.24;
  return paintDot(bitmap, width, width - radius - 1, height - radius - 1, radius);
}

function clamp(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function mix(a: typeof RED, b: typeof RED, t: number): typeof RED {
  const k = clamp(t);
  return { b: a.b + (b.b - a.b) * k, g: a.g + (b.g - a.g) * k, r: a.r + (b.r - a.r) * k };
}
