export interface CompressedImageResult {
  dataUrl: string;
  blob: Blob;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

/**
 * 將手機拍攝的支票照片在前端自動等比縮放與壓縮（預設最大寬度 1600px、JPEG 品質 0.78）
 * 兼顧文字與印章清晰度，同時將檔案從數 MB 壓至約 150~300 KB，方便長久存放 Google 雲端硬碟。
 */
export async function compressCheckPhoto(
  file: File,
  maxWidth = 1600,
  quality = 0.78
): Promise<CompressedImageResult> {
  const originalBytes = file.size;
  const imgUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('無法讀取圖片，請重新拍照或選擇有效圖檔'));
      image.src = imgUrl;
    });

    let targetWidth = img.naturalWidth;
    let targetHeight = img.naturalHeight;

    if (targetWidth > maxWidth) {
      const ratio = maxWidth / targetWidth;
      targetWidth = maxWidth;
      targetHeight = Math.round(targetHeight * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器不支援圖片壓縮畫布');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) resolve(b);
          else reject(new Error('圖片壓縮失敗'));
        },
        'image/jpeg',
        quality
      );
    });

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('讀取壓縮圖檔失敗'));
      reader.readAsDataURL(blob);
    });

    return {
      dataUrl,
      blob,
      originalBytes,
      compressedBytes: blob.size,
      width: targetWidth,
      height: targetHeight
    };
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
