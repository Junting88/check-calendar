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
  { code: '114', name: '基隆第一信用合作社', shortName: '基隆一信' },
  { code: '115', name: '基隆市第二信用合作社', shortName: '基隆二信' },
  { code: '118', name: '板信商業銀行', shortName: '板信' },
  { code: '119', name: '淡水第一信用合作社', shortName: '淡水一信' },
  { code: '120', name: '新北市淡水信用合作社', shortName: '淡水信合社' },
  { code: '130', name: '新竹第一信用合作社', shortName: '新竹一信' },
  { code: '132', name: '新竹第三信用合作社', shortName: '新竹三信' },
  { code: '146', name: '台中市第二信用合作社', shortName: '台中二信' },
  { code: '147', name: '三信商業銀行', shortName: '三信' },
  { code: '158', name: '彰化第一信用合作社', shortName: '彰化一信' },
  { code: '161', name: '彰化第五信用合作社', shortName: '彰化五信' },
  { code: '162', name: '彰化第六信用合作社', shortName: '彰化六信' },
  { code: '163', name: '彰化第十信用合作社', shortName: '彰化十信' },
  { code: '165', name: '彰化縣鹿港信用合作社', shortName: '鹿港信合社' },
  { code: '178', name: '嘉義市第三信用合作社', shortName: '嘉義三信' },
  { code: '188', name: '臺南第三信用合作社', shortName: '台南三信' },
  { code: '204', name: '高雄市第三信用合作社', shortName: '高雄三信' },
  { code: '215', name: '花蓮第一信用合作社', shortName: '花蓮一信' },
  { code: '216', name: '花蓮第二信用合作社', shortName: '花蓮二信' },
  { code: '222', name: '澎湖縣第一信用合作社', shortName: '澎湖一信' },
  { code: '223', name: '澎湖第二信用合作社', shortName: '澎湖二信' },
  { code: '224', name: '金門縣信用合作社', shortName: '金門信合社' },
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
  const head = normalized.split(/[\s(（]/)[0];
  const baseInput = head.replace(
    /(國際商業銀行|商業儲蓄銀行|中小企業銀行|商業銀行|信用合作社|銀行)$/g,
    ''
  );

  // 1. 優先精準比對完整機構名稱（例如「花蓮第一信用合作社」不會被「第一商業銀行」搶走）
  const exactFull = TAIWAN_BANKS.find((b) => {
    const normName = b.name.replace(/台/g, '臺');
    return head === normName || normalized.startsWith(normName) || normName.includes(head);
  });
  if (exactFull) return exactFull;

  // 2. 次優先比對簡稱（依簡稱字數由長到短，避免短字搶匹配）
  const byShort = TAIWAN_BANKS.slice()
    .sort((a, b) => b.shortName.length - a.shortName.length)
    .find((b) => {
      const normShort = b.shortName.replace(/台/g, '臺');
      return head.includes(normShort);
    });
  if (byShort) return byShort;

  // 3. 最後比對去掉後綴後的核心名稱（嚴格相等，防「花蓮第一」誤中「第一」）
  if (baseInput.length >= 2) {
    return TAIWAN_BANKS.find((b) => {
      const normName = b.name.replace(/台/g, '臺');
      const baseBank = normName.replace(
        /(國際商業銀行|商業儲蓄銀行|中小企業銀行|商業銀行|信用合作社|銀行)$/g,
        ''
      );
      return baseInput === baseBank;
    });
  }

  return undefined;
}
