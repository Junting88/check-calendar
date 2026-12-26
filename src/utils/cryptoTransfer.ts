export interface TransferableConfig {
  geminiApiKey: string;
  googleClientId: string;
  googleSpreadsheetId: string;
  googleDriveRootFolderId: string;
}

const PAYLOAD_PREFIX = 'CC1:';
const PBKDF2_ITERATIONS = 120000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * 清理並標準化使用者貼上或掃描到的換機加密字串（高容錯防呆）：
 * - 自動去除 iPhone / LINE 複製夾帶的空白與換行
 * - 支援直接貼整段換機網址（https://.../#transfer=CC1:...）
 * - 支援全形冒號「：」與小寫「cc1:」
 * - 支援使用者漏複製「CC1:」前綴、只貼後面 Base64 密文的情況
 */
export function normalizeTransferPayload(rawInput: string): string {
  let text = rawInput.trim();
  if (!text) return '';

  // 若貼入的是完整換機連結（含 #transfer=...），自動取出密文本體
  const hashMatch = text.match(/[#?&]transfer=([^\s&]+)/i);
  if (hashMatch && hashMatch[1]) {
    try {
      text = decodeURIComponent(hashMatch[1]);
    } catch {
      text = hashMatch[1];
    }
  }

  // 移除所有空白與換行、將全形冒號轉為半形
  text = text.replace(/\s+/g, '').replace(/：/g, ':');

  // 統一前綴大小寫（cc1: -> CC1:）
  if (/^cc1:/i.test(text)) {
    return `${PAYLOAD_PREFIX}${text.slice(4)}`;
  }

  // 若使用者漏複製「CC1:」前綴，只貼了純 Base64 密文本體，自動補回前綴嘗試解密
  if (/^[A-Za-z0-9+/=_-]{40,}$/.test(text)) {
    const standardBase64 = text.replace(/-/g, '+').replace(/_/g, '/');
    return `${PAYLOAD_PREFIX}${standardBase64}`;
  }

  return text;
}

/**
 * 產生安全換機連結（使用 URL #hash，瀏覽器標準絕不會將 # 後內容傳送到伺服器，且本體已為 AES-256-GCM 密文）
 */
export function buildTransferLink(appUrl: string, encryptedPayload: string): string {
  const base = appUrl.split('#')[0];
  return `${base}#transfer=${encodeURIComponent(encryptedPayload)}`;
}

/**
 * 使用瀏覽器原生 Web Crypto API (PBKDF2 + AES-256-GCM) 將換機設定在本機離線加密。
 * 即使 QR Code 被旁人拍到，沒有臨時轉移密碼也完全無法還原任何金鑰。
 */
export async function encryptTransferConfig(
  config: TransferableConfig,
  passphrase: string
): Promise<string> {
  const trimmedPass = passphrase.trim();
  if (trimmedPass.length < 6) {
    throw new Error('臨時轉移密碼至少需 6 個字元，以確保加密強度');
  }

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveAesKey(trimmedPass, salt);

  const plaintext = new TextEncoder().encode(JSON.stringify(config));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext
  );
  const cipherBytes = new Uint8Array(cipherBuffer);

  const combined = new Uint8Array(SALT_BYTES + IV_BYTES + cipherBytes.length);
  combined.set(salt, 0);
  combined.set(iv, SALT_BYTES);
  combined.set(cipherBytes, SALT_BYTES + IV_BYTES);

  return `${PAYLOAD_PREFIX}${toBase64(combined)}`;
}

/**
 * 在新手機本機離線解密 AES-256-GCM 換機設定碼。
 * 若密碼錯誤或密文遭竄改，GCM 驗證標籤會自動攔截並拒絕解密。
 */
export async function decryptTransferConfig(
  encryptedPayload: string,
  passphrase: string
): Promise<TransferableConfig> {
  const cleaned = normalizeTransferPayload(encryptedPayload);
  if (!cleaned.startsWith(PAYLOAD_PREFIX)) {
    throw new Error(
      '換機加密碼格式不正確：請確認已完整複製「CC1:」開頭的整段加密字串（數字 1，不是英文字母），或直接用相機掃描舊機的加密 QR Code。'
    );
  }
  const trimmedPass = passphrase.trim();
  if (!trimmedPass) {
    throw new Error('請輸入舊手機設定的臨時轉移密碼');
  }

  let combined: Uint8Array;
  try {
    combined = fromBase64(cleaned.slice(PAYLOAD_PREFIX.length));
  } catch {
    throw new Error('換機加密碼不完整或含有多餘文字，請重新複製整段 CC1:... 字串（不要手打）');
  }

  if (combined.length <= SALT_BYTES + IV_BYTES + 16) {
    throw new Error('換機加密碼長度不足（可能只複製到一部分），請點「複製加密字串」重新貼上');
  }

  const salt = combined.slice(0, SALT_BYTES);
  const iv = combined.slice(SALT_BYTES, SALT_BYTES + IV_BYTES);
  const cipherBytes = combined.slice(SALT_BYTES + IV_BYTES);

  try {
    const key = await deriveAesKey(trimmedPass, salt);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherBytes
    );
    const jsonText = new TextDecoder().decode(plainBuffer);
    const parsed = JSON.parse(jsonText) as Partial<TransferableConfig>;

    return {
      geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
      googleClientId: typeof parsed.googleClientId === 'string' ? parsed.googleClientId : '',
      googleSpreadsheetId:
        typeof parsed.googleSpreadsheetId === 'string' ? parsed.googleSpreadsheetId : '',
      googleDriveRootFolderId:
        typeof parsed.googleDriveRootFolderId === 'string' ? parsed.googleDriveRootFolderId : ''
    };
  } catch {
    throw new Error('解密失敗：臨時轉移密碼錯誤（請注意大小寫與空白），或加密字串沒有複製完整');
  }
}
