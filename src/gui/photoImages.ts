import type { Pixels } from "../model/photoTexture";

// More than a texture needs, and what a phone can hold
const MAXIMUM_PHOTO_PX = 3200;
const TEXTURE_QUALITY = 0.82;

/** The pixels of a photo, the right way up. Throws if the browser can't read it. */
export const readPhoto = async (file: Blob): Promise<Pixels> => {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAXIMUM_PHOTO_PX / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data };
  } finally {
    image.close();
  }
};

/** Shows a picture in a canvas, which takes its size. */
export const drawPixels = (canvas: HTMLCanvasElement, { width, height, data }: Pixels) => {
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
};

const canvasOf = (pixels: Pixels) => {
  const canvas = document.createElement("canvas");
  drawPixels(canvas, pixels);
  return canvas;
};

/** A picture to show, with a colour where it is clear if it is anywhere. */
export const pictureUrl = (pixels: Pixels, background?: string) => {
  const canvas = canvasOf(pixels);
  if (background) {
    const context = canvas.getContext("2d")!;
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  return canvas.toDataURL("image/jpeg", 0.9);
};

/** The contents of a JPEG file of a texture, which has nothing in it about the photo. */
export const encodeTexture = async (pixels: Pixels) => {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvasOf(pixels).toBlob(resolve, "image/jpeg", TEXTURE_QUALITY),
  );
  if (!blob) throw new Error("The browser couldn't make a JPEG");
  return new Uint8Array(await blob.arrayBuffer());
};
