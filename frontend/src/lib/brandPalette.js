const asHex = (r, g, b) => `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

function scoreColour(r, g, b) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const saturation = max ? (max - min) / max : 0;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return saturation > 0.2 && luminance > 0.12 && luminance < 0.76 ? 1 : 0;
}

export function extractBrandPalette(imageUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Image colour sampling is unavailable in this browser.');
        context.drawImage(image, 0, 0, 48, 48);
        const pixels = context.getImageData(0, 0, 48, 48).data;
        const counts = new Map();
        for (let i = 0; i < pixels.length; i += 16) {
          const [r, g, b, a] = pixels.slice(i, i + 4);
          if (a < 160 || !scoreColour(r, g, b)) continue;
          const key = asHex(r >> 3 << 3, g >> 3 << 3, b >> 3 << 3);
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        const candidates = [...counts].sort((a, b) => b[1] - a[1]).map(([colour]) => colour);
        if (!candidates.length) throw new Error('No strong brand colours were found. Choose colours manually.');
        const primary = candidates[0];
        const rgb = (hex) => hex.slice(1).match(/../g).map((v) => parseInt(v, 16));
        const [pr, pg, pb] = rgb(primary);
        const accent = candidates.find((colour) => {
          const [r, g, b] = rgb(colour);
          return Math.hypot(r - pr, g - pg, b - pb) > 75;
        }) || primary;
        resolve({ primary, accent });
      } catch (error) { reject(error); }
    };
    image.onerror = () => reject(new Error('Could not load the organisation logo.'));
    image.src = imageUrl;
  });
}
