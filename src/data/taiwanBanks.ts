export interface TaiwanBank {
  code: string;
  name: string;
  shortName: string;
}

export const TAIWAN_BANKS: TaiwanBank[] = [
  { code: '004', name: '臺灣銀行', shortName: '台銀' },
  { code: '005', name: '臺灣土地銀行', shortName: '土銀' },
  { code: '006', name: '合作金庫商業銀行', shortName: '合庫' },
  { code: '007', name: '第一商業銀行', shortName: '一銀' },
  { code: '008', name: '華南商業銀行', shortName: '華南' },
  { code: '009', name: '彰化商業銀行', shortName: '彰銀' },
  { code: '011', name: '上海商業儲蓄銀行', shortName: '上海商銀' },
  { code: '012', name: '台北富邦商業銀行', shortName: '富邦' },
  { code: '013', name: '國泰世華商業銀行', shortName: '國泰世華' },
  { code: '016', name: '高雄銀行', shortName: '高雄銀' },
  { code: '017', name: '兆豐國際商業銀行', shortName: '兆豐' },
  { code: '021', name: '花旗(台灣)商業銀行', shortName: '花旗' },
  { code: '048', name: '王道商業銀行', shortName: '王道' },
  { code: '050', name: '臺灣中小企業銀行', shortName: '臺企銀' },
  { code: '052', name: '渣打國際商業銀行', shortName: '渣打' },
  { code: '053', name: '台中商業銀行', shortName: '台中銀' },
  { code: '054', name: '京城商業銀行', shortName: '京城' },
  { code: '081', name: '滙豐(台灣)商業銀行', shortName: '滙豐' },
  { code: '101', name: '瑞興商業銀行', shortName: '瑞興' },
  { code: '102', name: '華泰商業銀行', shortName: '華泰' },
  { code: '103', name: '臺灣新光商業銀行', shortName: '新光' },
  { code: '108', name: '陽信商業銀行', shortName: '陽信' },
  { code: '118', name: '板信商業銀行', shortName: '板信' },
  { code: '147', name: '三信商業銀行', shortName: '三信' },
  { code: '700', name: '中華郵政', shortName: '郵局' },
  { code: '803', name: '聯邦商業銀行', shortName: '聯邦' },
  { code: '805', name: '遠東國際商業銀行', shortName: '遠東' },
  { code: '806', name: '元大商業銀行', shortName: '元大' },
  { code: '807', name: '永豐商業銀行', shortName: '永豐' },
  { code: '808', name: '玉山商業銀行', shortName: '玉山' },
  { code: '809', name: '凱基商業銀行', shortName: '凱基' },
  { code: '810', name: '星展(台灣)商業銀行', shortName: '星展' },
  { code: '812', name: '台新國際商業銀行', shortName: '台新' },
  { code: '816', name: '安泰商業銀行', shortName: '安泰' },
  { code: '822', name: '中國信託商業銀行', shortName: '中信' }
];

export function findBankByCode(code?: string): TaiwanBank | undefined {
  if (!code) return undefined;
  const cleaned = code.trim().padStart(3, '0');
  return TAIWAN_BANKS.find((b) => b.code === cleaned);
}

export function findBankByName(name?: string): TaiwanBank | undefined {
  if (!name) return undefined;
  const normalized = name.replace(/台/g, '臺').trim();
  const baseInput = normalized
    .split(/[\s(（]/)[0]
    .replace(/(國際商業銀行|商業儲蓄銀行|中小企業銀行|商業銀行|銀行)$/g, '');

  return TAIWAN_BANKS.find((b) => {
    const normName = b.name.replace(/台/g, '臺');
    const normShort = b.shortName.replace(/台/g, '臺');
    const baseBank = normName.replace(
      /(國際商業銀行|商業儲蓄銀行|中小企業銀行|商業銀行|銀行)$/g,
      ''
    );

    return (
      normName.includes(normalized) ||
      normalized.includes(normShort) ||
      (baseInput.length >= 2 && (normName.includes(baseInput) || baseInput.includes(baseBank)))
    );
  });
}
