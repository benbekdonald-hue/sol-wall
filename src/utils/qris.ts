import type { QrisMerchantInfo } from '../types/wallet.ts';

interface TlvEntry {
  tag: string;
  length: number;
  value: string;
}

export function getQrisCategory(mcc: string, merchantName = ''): string {
  const name = merchantName.toUpperCase();
  if (
    name.includes('KOPI') ||
    name.includes('CAFE') ||
    name.includes('WARUNG') ||
    name.includes('RESTO') ||
    name.includes('BAKMI') ||
    name.includes('SATE')
  ) {
    return 'Kuliner & Kafe';
  }
  if (
    name.includes('INDOMARET') ||
    name.includes('ALFAMART') ||
    name.includes('MART') ||
    name.includes('SUPERMARKET') ||
    name.includes('APOTEK')
  ) {
    return 'Minimarket & Belanja';
  }
  if (
    name.includes('SPBU') ||
    name.includes('PERTAMINA') ||
    name.includes('SHELL') ||
    name.includes('PARKIR') ||
    name.includes('TRANS') ||
    name.includes('GOJEK') ||
    name.includes('GRAB')
  ) {
    return 'Transportasi & BBM';
  }
  if (
    name.includes('PLN') ||
    name.includes('PDAM') ||
    name.includes('PULSA') ||
    name.includes('INTERNET') ||
    name.includes('TELKOM')
  ) {
    return 'Tagihan & Digital';
  }

  const code = mcc.trim();
  if (['5811', '5812', '5813', '5814', '5462'].includes(code)) {
    return 'Kuliner & Kafe';
  }
  if (['5411', '5499', '5311', '5331', '5912', '5651'].includes(code)) {
    return 'Minimarket & Belanja';
  }
  if (['4111', '4121', '4131', '4789', '5541', '5542', '7523'].includes(code)) {
    return 'Transportasi & BBM';
  }
  if (['4814', '4899', '4900', '4816'].includes(code)) {
    return 'Tagihan & Digital';
  }
  return 'Layanan & Lainnya';
}

export function computeCrc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTlv(payload: string): TlvEntry[] {
  const entries: TlvEntry[] = [];
  let index = 0;

  while (index + 4 <= payload.length) {
    const tag = payload.slice(index, index + 2);
    const lenStr = payload.slice(index + 2, index + 4);
    const length = Number.parseInt(lenStr, 10);

    if (Number.isNaN(length) || length < 0 || index + 4 + length > payload.length) {
      break;
    }

    const value = payload.slice(index + 4, index + 4 + length);
    entries.push({ tag, length, value });
    index += 4 + length;
  }

  return entries;
}

function formatAcquirerName(domain: string): string {
  const upper = domain.toUpperCase();
  if (upper.includes('GOPAY')) return 'GoPay QRIS';
  if (upper.includes('OVO')) return 'OVO QRIS';
  if (upper.includes('DANA')) return 'DANA QRIS';
  if (upper.includes('SHOPEE') || upper.includes('AIRPAY')) return 'ShopeePay QRIS';
  if (upper.includes('BCA')) return 'BCA QRIS';
  if (upper.includes('BRI')) return 'BRI QRIS';
  if (upper.includes('MANDIRI')) return 'Livin Mandiri QRIS';
  if (upper.includes('BNI')) return 'BNI QRIS';
  if (upper.includes('NOBU')) return 'Nobu Bank QRIS';
  if (upper.includes('LINKAJA')) return 'LinkAja QRIS';
  return domain || 'QRIS Nasional';
}

export function parseQrisPayload(rawInput: string): {
  valid: boolean;
  error?: string;
  info?: QrisMerchantInfo;
} {
  const raw = rawInput.trim();
  if (!raw) {
    return { valid: false, error: 'Kode QRIS kosong.' };
  }

  if (!raw.startsWith('000201')) {
    return {
      valid: false,
      error: 'Format tidak dikenali sebagai standar QRIS EMVCo (harus diawali 000201).',
    };
  }

  const topLevel = parseTlv(raw);
  if (topLevel.length < 4) {
    return { valid: false, error: 'Struktur TLV QRIS tidak lengkap.' };
  }

  const tagMap = new Map<string, string>();
  for (const item of topLevel) {
    tagMap.set(item.tag, item.value);
  }

  const country = tagMap.get('58');
  const currency = tagMap.get('53');
  if (country && country !== 'ID') {
    return { valid: false, error: `Kode negara QRIS (${country}) bukan Indonesia (ID).` };
  }
  if (currency && currency !== '360') {
    return { valid: false, error: `Mata uang QRIS (${currency}) bukan IDR (360).` };
  }

  const crcTagIndex = raw.lastIndexOf('6304');
  let crcValid = false;
  if (crcTagIndex !== -1 && crcTagIndex + 8 === raw.length) {
    const payloadWithoutCrc = raw.slice(0, crcTagIndex + 4);
    const providedCrc = raw.slice(crcTagIndex + 4).toUpperCase();
    const expectedCrc = computeCrc16Ccitt(payloadWithoutCrc);
    crcValid = providedCrc === expectedCrc;
  }

  let acquirer = 'QRIS Nasional';
  let nmid = '-';

  for (const entry of topLevel) {
    const tagNum = Number.parseInt(entry.tag, 10);
    if (tagNum >= 26 && tagNum <= 51) {
      const subEntries = parseTlv(entry.value);
      const subMap = new Map<string, string>();
      for (const sub of subEntries) {
        subMap.set(sub.tag, sub.value);
      }
      if (tagNum === 51 && subMap.get('02')) {
        nmid = subMap.get('02') ?? nmid;
      }
      if (subMap.get('00')) {
        const domain = subMap.get('00') ?? '';
        if (!domain.includes('QRIS.WWW') || acquirer === 'QRIS Nasional') {
          acquirer = formatAcquirerName(domain);
        }
      }
      if (nmid === '-' && subMap.get('01')) {
        nmid = subMap.get('01') ?? '-';
      }
    }
  }

  const merchantName = (tagMap.get('59') ?? 'Merchant QRIS').trim();
  const merchantCity = (tagMap.get('60') ?? 'Indonesia').trim();
  const mcc = tagMap.get('52') ?? '5999';
  const category = getQrisCategory(mcc, merchantName);
  const poi = tagMap.get('01') ?? '11';
  const rawAmount = tagMap.get('54');
  const parsedAmount = rawAmount ? Number.parseFloat(rawAmount) : null;
  const presetAmountIdr =
    parsedAmount !== null && !Number.isNaN(parsedAmount) && parsedAmount > 0
      ? Math.round(parsedAmount)
      : null;

  return {
    valid: true,
    info: {
      merchantName,
      merchantCity,
      nmid,
      acquirer,
      merchantCategoryCode: mcc,
      category,
      isDynamic: poi === '12' || presetAmountIdr !== null,
      presetAmountIdr,
      crcValid,
      rawPayload: raw,
    },
  };
}

function encodeTlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function generateSampleQris(params: {
  merchantName: string;
  merchantCity: string;
  amountIdr?: number;
  nmid: string;
  acquirerDomain: string;
  mcc?: string;
}): string {
  const poi = params.amountIdr && params.amountIdr > 0 ? '12' : '11';
  const tag26 =
    encodeTlv('00', params.acquirerDomain) +
    encodeTlv('01', '936009143' + params.nmid.slice(-8)) +
    encodeTlv('02', params.nmid) +
    encodeTlv('03', 'UMI');
  const tag51 =
    encodeTlv('00', 'ID.CO.QRIS.WWW') +
    encodeTlv('02', params.nmid) +
    encodeTlv('03', 'UMI');

  const parts = [
    encodeTlv('00', '01'),
    encodeTlv('01', poi),
    encodeTlv('26', tag26),
    encodeTlv('51', tag51),
    encodeTlv('52', params.mcc ?? '5812'),
    encodeTlv('53', '360'),
  ];

  if (params.amountIdr && params.amountIdr > 0) {
    parts.push(encodeTlv('54', Math.round(params.amountIdr).toString()));
  }

  parts.push(
    encodeTlv('58', 'ID'),
    encodeTlv('59', params.merchantName.slice(0, 25)),
    encodeTlv('60', params.merchantCity.slice(0, 15)),
    encodeTlv('61', '12190'),
    encodeTlv('62', encodeTlv('07', 'A01'))
  );

  const withoutCrc = parts.join('') + '6304';
  const crc = computeCrc16Ccitt(withoutCrc);
  return withoutCrc + crc;
}

export const SAMPLE_QRIS_MERCHANTS = [
  {
    label: 'Kopi Kenangan · Rp 38.000',
    description: 'Kuliner & Kafe · Dinamis',
    payload: generateSampleQris({
      merchantName: 'KOPI KENANGAN SCBD',
      merchantCity: 'JAKARTA SELATAN',
      amountIdr: 38000,
      nmid: 'ID1020048192011',
      acquirerDomain: 'ID.CO.GOPAY.WWW',
      mcc: '5814',
    }),
  },
  {
    label: 'Indomaret Sudirman · Rp 74.500',
    description: 'Minimarket & Belanja · Dinamis',
    payload: generateSampleQris({
      merchantName: 'INDOMARET SUDIRMAN 42',
      merchantCity: 'JAKARTA PUSAT',
      amountIdr: 74500,
      nmid: 'ID1021093847102',
      acquirerDomain: 'ID.CO.BCA.WWW',
      mcc: '5411',
    }),
  },
  {
    label: 'SPBU Pertamina · Rp 50.000',
    description: 'Transportasi & BBM · Dinamis',
    payload: generateSampleQris({
      merchantName: 'SPBU PERTAMINA GATSU',
      merchantCity: 'JAKARTA SELATAN',
      amountIdr: 50000,
      nmid: 'ID1022039481203',
      acquirerDomain: 'ID.CO.MANDIRI.WWW',
      mcc: '5541',
    }),
  },
  {
    label: 'Warung Nusantara · Statis',
    description: 'Kuliner & Kafe · Input Nominal',
    payload: generateSampleQris({
      merchantName: 'WARUNG NUSANTARA JAYA',
      merchantCity: 'BANDUNG',
      nmid: 'ID1019028374651',
      acquirerDomain: 'COM.NOBUBANK.WWW',
      mcc: '5812',
    }),
  },
];
