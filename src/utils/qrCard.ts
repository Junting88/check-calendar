import QRCode from 'qrcode';

export const OFFICIAL_APP_URL = 'https://junting88.github.io/check-calendar/';

/**
 * 純本機離線生成 QR Code Data URL（絕不呼叫外部第三方 QR 產生服務，防止資料外洩）
 */
export async function generateOfflineQrDataUrl(
  content: string,
  width = 320
): Promise<string> {
  return QRCode.toDataURL(content, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f2540',
      light: '#ffffff'
    }
  });
}

/**
 * 離線繪製一張高解析度「換手機安裝與還原說明 QR 卡片」PNG，
 * 可自動存進 Google 雲端硬碟「票曆_支票管理系統」資料夾。
 * 即使舊手機遺失，打開 Google 雲端硬碟掃這張圖就能裝回 App（不含任何明文金鑰，絕對安全）。
 */
export async function generateInstallQrCardBlob(
  appUrl = OFFICIAL_APP_URL
): Promise<Blob> {
  const qrDataUrl = await generateOfflineQrDataUrl(appUrl, 480);

  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入 QR Code 圖像'));
    img.src = qrDataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 1220;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('無法建立畫布');

  // 背景底色
  ctx.fillStyle = '#f6f7f9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 頂部深藍橫幅
  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(0, 0, canvas.width, 210);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('票曆 CheckCalendar', 480, 96);

  ctx.fillStyle = '#bfdbfe';
  ctx.font = '28px "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.fillText('換新手機・掃描 QR Code 快速安裝與資料還原', 480, 155);

  // 中央白卡片與 QR Code
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(190, 250, 580, 580);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.strokeRect(190, 250, 580, 580);
  ctx.drawImage(qrImg, 240, 285, 480, 480);

  ctx.fillStyle = '#334155';
  ctx.font = '22px monospace';
  ctx.fillText(appUrl, 480, 800);

  // 底部 3 步驟說明
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 30px "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.fillText('新手機 3 步驟無痛還原：', 90, 900);

  ctx.fillStyle = '#334155';
  ctx.font = '25px "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.fillText('1. 用新手機相機掃描上方 QR Code 開啟「票曆」網頁。', 90, 955);
  ctx.fillText('2. iPhone（Safari 分享 → 加入主畫面）／Android（安裝應用程式）。', 90, 1005);
  ctx.fillText('3. 打開「雲端設定」登入同一個 Google 帳號 → 按「智慧同步」，', 90, 1055);
  ctx.fillText('   系統將自動找回你的試算表與所有支票資料！', 90, 1098);

  ctx.fillStyle = '#059669';
  ctx.font = 'bold 22px "Microsoft JhengHei", "PingFang TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('安全聲明：本卡片僅含官方 HTTPS 網址，絕不含任何 API 金鑰或個人支票資料', 480, 1170);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('產出 QR 卡片 PNG 失敗'))),
      'image/png'
    );
  });
}
