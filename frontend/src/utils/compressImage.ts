const MAX_IMAGE_DIMENSION = 1200;
const MIN_IMAGE_DIMENSION = 320;
const TARGET_IMAGE_SIZE = 450 * 1024;
const MAX_UPLOAD_SIZE = 5 * 1024 * 1024;
const JPEG_QUALITIES = [0.78, 0.68, 0.58, 0.48, 0.38];

const loadImage = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("This image format could not be opened. Choose a JPEG or PNG image."));
    };
    image.src = objectUrl;
  });

const canvasToJpeg = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not compress this image. Choose another image and try again."));
    }, "image/jpeg", quality);
  });

export const compressImageForUpload = async (file: File): Promise<File> => {
  if (!file.type.startsWith("image/")) {
    throw new Error("Choose an image file to upload.");
  }

  const image = await loadImage(file);
  const originalWidth = image.naturalWidth;
  const originalHeight = image.naturalHeight;
  if (!originalWidth || !originalHeight) {
    throw new Error("This image has invalid dimensions. Choose another image.");
  }

  let maxDimension = Math.min(MAX_IMAGE_DIMENSION, Math.max(originalWidth, originalHeight));
  let finalBlob: Blob | null = null;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image compression is unavailable on this device.");

  while (true) {
    const scale = Math.min(1, maxDimension / Math.max(originalWidth, originalHeight));
    canvas.width = Math.max(1, Math.round(originalWidth * scale));
    canvas.height = Math.max(1, Math.round(originalHeight * scale));
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    for (const quality of JPEG_QUALITIES) {
      finalBlob = await canvasToJpeg(canvas, quality);
      if (finalBlob.size <= TARGET_IMAGE_SIZE) {
        if (finalBlob.size > MAX_UPLOAD_SIZE) {
          throw new Error("Compressed image must be 5 MB or smaller.");
        }
        const jpegName = `${file.name.replace(/\.[^.]+$/, "") || "service-image"}.jpg`;
        return new File([finalBlob], jpegName, {
          type: "image/jpeg",
          lastModified: Date.now(),
        });
      }
    }

    if (maxDimension <= MIN_IMAGE_DIMENSION) break;
    maxDimension = Math.max(MIN_IMAGE_DIMENSION, Math.floor(maxDimension * 0.82));
  }

  if (finalBlob && finalBlob.size > MAX_UPLOAD_SIZE) {
    throw new Error("Compressed image must be 5 MB or smaller.");
  }
  throw new Error("Could not compress this image below 450 KB. Choose another image and try again.");
};
