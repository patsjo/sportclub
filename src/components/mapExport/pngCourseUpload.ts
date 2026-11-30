/**
 * A georeferenced course PNG is often 100 megapixels (0.5 m/pixel), too large for the memory of PHP. The browser cuts
 * it in pieces of 1024 x 1024 pixels (the empty ones are skipped) and makes a small overview for the preview.
 */

import { imageExtent, latOf, lngOf } from './mapExportHelper';

export const chunkSize = 1024;
const overviewMaxSize = 2048;

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('FileReader'));
    reader.readAsDataURL(blob);
  });

const canvasPng = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The image could not be made'))), 'image/png')
  );

export interface IPngCourseImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
}

/** The size of a PNG from its header, without decoding it */
export const pngSize = async (file: File) => {
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  return header.byteLength >= 24 ? { width: header.getUint32(16), height: header.getUint32(20) } : undefined;
};

/** Reads the PNG, an error when the browser can't (e.g. too large) */
export const readPng = async (file: File): Promise<IPngCourseImage> => {
  const bitmap = await createImageBitmap(file);
  return { bitmap, width: bitmap.width, height: bitmap.height };
};

/** The small image of the whole course, at most 2048 pixels, base64 PNG */
export const pngOverview = async (image: IPngCourseImage) => {
  const factor = Math.min(1, overviewMaxSize / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * factor));
  canvas.height = Math.max(1, Math.round(image.height * factor));
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image.bitmap, 0, 0, canvas.width, canvas.height);
  return blobToBase64(await canvasPng(canvas));
};

/** The box of the pixels that are not transparent (alpha over 8), x1/y1 after the last, undefined when none */
export const drawnBox = (pixels: Uint8ClampedArray, width: number, height: number) => {
  let x0 = width;
  let y0 = height;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++)
      if (pixels[row + x * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x >= x1) x1 = x + 1;
        if (y < y0) y0 = y;
        y1 = y + 1;
      }
  }
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : undefined;
};

export interface IPngChunk {
  x: number;
  y: number;
  /** base64 PNG */
  image: string;
}

/**
 * Every piece that has something drawn, one at a time (so only one piece is in memory). Returns the extent (lng/lat)
 * of what is drawn.
 */
export const forEachPngChunk = async (
  image: IPngCourseImage,
  georeference: { left: number; top: number; pixelSize: number },
  /** chunk is undefined for an empty piece (only the progress) */
  onChunk: (chunk: IPngChunk | undefined, done: number, count: number) => Promise<void>
) => {
  const cols = Math.ceil(image.width / chunkSize);
  const rows = Math.ceil(image.height / chunkSize);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  let drawn: { x0: number; y0: number; x1: number; y1: number } | undefined;
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const x = col * chunkSize;
      const y = row * chunkSize;
      const width = Math.min(chunkSize, image.width - x);
      const height = Math.min(chunkSize, image.height - y);
      canvas.width = width;
      canvas.height = height;
      context.clearRect(0, 0, width, height);
      context.drawImage(image.bitmap, x, y, width, height, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data;
      // The exact pixels that are drawn (not transparent), the pages are placed around them with a margin
      const box = drawnBox(pixels, width, height);
      if (box) {
        drawn = {
          x0: Math.min(drawn?.x0 ?? x + box.x0, x + box.x0),
          y0: Math.min(drawn?.y0 ?? y + box.y0, y + box.y0),
          x1: Math.max(drawn?.x1 ?? x + box.x1, x + box.x1),
          y1: Math.max(drawn?.y1 ?? y + box.y1, y + box.y1)
        };
        await onChunk({ x, y, image: await blobToBase64(await canvasPng(canvas)) }, row * cols + col + 1, cols * rows);
      } else {
        await onChunk(undefined, row * cols + col + 1, cols * rows);
      }
    }
  const { left, top, pixelSize } = georeference;
  return drawn
    ? {
        xmin: lngOf(left + drawn.x0 * pixelSize),
        ymin: latOf(top - drawn.y1 * pixelSize),
        xmax: lngOf(left + drawn.x1 * pixelSize),
        ymax: latOf(top - drawn.y0 * pixelSize)
      }
    : imageExtent({ left, top, pixelSize, width: image.width, height: image.height });
};
