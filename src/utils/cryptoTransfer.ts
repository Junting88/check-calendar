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
  const cleaned = encryptedPayload.trim();
  if (!cleaned.startsWith(PAYLOAD_PREFIX)) {
    throw new Error('換機加密碼格式不正確（必須以 CC1: 開頭）');
  }
  const trimmedPass = passphrase.trim();
  if (!trimmedPass) {
    throw new Error('請輸入舊手機設定的臨時轉移密碼');
  }

  let combined: Uint8Array;
  try {
    combined = fromBase64(cleaned.slice(PAYLOAD_PREFIX.length));
  } catch {
    throw new Error('換機加密碼損毀或不完整，請重新複製或掃描');
  }

  if (combined.length <= SALT_BYTES + IV_BYTES + 16) {
    throw new Error('換機加密碼資料長度不足，請確認是否完整貼上');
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
    throw new Error('解密失敗：臨時轉移密碼錯誤，或加密內容已遭修改');
  }
}
