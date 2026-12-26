import { describe, expect, it } from 'vitest';
import {
  buildTransferLink,
  decryptTransferConfig,
  encryptTransferConfig,
  type TransferableConfig
} from '../utils/cryptoTransfer';

const SAMPLE_CONFIG: TransferableConfig = {
  geminiApiKey: 'AIzaSyTestSecretKey1234567890',
  googleClientId: '1234567890-abc.apps.googleusercontent.com',
  googleSpreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
  googleDriveRootFolderId: '0BwwA4oUTeiV1TGRPeTVjaWRDY1E'
};

describe('AES-256-GCM 換機設定加密與防竄改驗證', () => {
  it('使用正確密碼可以完整加密並還原所有設定', async () => {
    const payload = await encryptTransferConfig(SAMPLE_CONFIG, 'MySafePass99');
    expect(payload.startsWith('CC1:')).toBe(true);
    // 確認密文中不含任何明文金鑰
    expect(payload).not.toContain('AIzaSyTestSecretKey');
    expect(payload).not.toContain('apps.googleusercontent.com');

    const restored = await decryptTransferConfig(payload, 'MySafePass99');
    expect(restored).toEqual(SAMPLE_CONFIG);
  });

  it('每次加密都會使用隨機 Salt 與 IV，相同輸入產生不同密文', async () => {
    const p1 = await encryptTransferConfig(SAMPLE_CONFIG, 'SamePass123');
    const p2 = await encryptTransferConfig(SAMPLE_CONFIG, 'SamePass123');
    expect(p1).not.toBe(p2);
  });

  it('密碼少於 6 碼時必須拒絕加密（防弱密碼防呆）', async () => {
    await expect(encryptTransferConfig(SAMPLE_CONFIG, '12345')).rejects.toThrow(/至少需 6 個字元/);
  });

  it('輸入錯誤密碼必須明確拒絕解密', async () => {
    const payload = await encryptTransferConfig(SAMPLE_CONFIG, 'RightPass888');
    await expect(decryptTransferConfig(payload, 'WrongPass888')).rejects.toThrow(/解密失敗/);
  });

  it('密文若遭駭客竄改任意字元，GCM 認證標籤必須立即攔截失敗', async () => {
    const payload = await encryptTransferConfig(SAMPLE_CONFIG, 'RightPass888');
    const lastChar = payload.slice(-1);
    const flippedChar = lastChar === 'A' ? 'B' : 'A';
    const tampered = payload.slice(0, -1) + flippedChar;
    await expect(decryptTransferConfig(tampered, 'RightPass888')).rejects.toThrow(/解密失敗/);
  });

  it('格式不正確或前綴錯誤的字串必須被防呆擋下', async () => {
    await expect(decryptTransferConfig('INVALID_DATA', 'RightPass888')).rejects.toThrow(/格式不正確/);
  });

  it('iPhone 貼上容錯：自動清除換行空白、全形冒號、小寫 cc1:、漏貼 CC1: 前綴、或整串換機連結', async () => {
    const payload = await encryptTransferConfig(SAMPLE_CONFIG, 'IphonePass99');
    const bodyOnly = payload.slice(4); // 模擬只複製到冒號後面、漏了 CC1:

    // 1. 漏貼 CC1: 前綴
    expect(await decryptTransferConfig(bodyOnly, 'IphonePass99')).toEqual(SAMPLE_CONFIG);

    // 2. 小寫 cc1 + 全形冒號 + 中間被聊天軟體自動斷行和空白
    const messy = `  cc1：\n${bodyOnly.slice(0, 20)} \n ${bodyOnly.slice(20)}  `;
    expect(await decryptTransferConfig(messy, 'IphonePass99')).toEqual(SAMPLE_CONFIG);

    // 3. 直接貼整串 #transfer= 換機連結
    const link = buildTransferLink('https://junting88.github.io/check-calendar/', payload);
    expect(await decryptTransferConfig(link, 'IphonePass99')).toEqual(SAMPLE_CONFIG);
  });
});
