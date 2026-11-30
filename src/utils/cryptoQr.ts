import type { ChainFamily, CryptoAssetId } from '../types/wallet.ts';

export interface ParsedCryptoQr {
  valid: boolean;
  chainFamily?: ChainFamily;
  address?: string;
  suggestedAssetId?: CryptoAssetId;
  amount?: number;
  label?: string;
  error?: string;
}

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_HEX_REGEX = /^0x[a-fA-F0-9]{40}$/;

function mapEvmChainIdToAsset(chainIdStr?: string): CryptoAssetId | undefined {
  switch (chainIdStr) {
    case '1':
      return 'ETH_MAINNET';
    case '42161':
      return 'ETH_ARBITRUM';
    case '8453':
      return 'ETH_BASE';
    case '10':
      return 'ETH_OPTIMISM';
    case '137':
      return 'POL_POLYGON';
    case '56':
      return 'BNB_BSC';
    case '43114':
      return 'AVAX_CCHAIN';
    default:
      return undefined;
  }
}

export function parseCryptoQrPayload(rawInput: string): ParsedCryptoQr {
  const raw = rawInput.trim();
  if (!raw) {
    return { valid: false, error: 'Kode QR kosong.' };
  }

  if (raw.startsWith('000201')) {
    return {
      valid: false,
      error: 'Ini adalah kode QRIS pembayaran rupiah, bukan alamat wallet kripto.',
    };
  }

  // Handle solana:<address>?amount=...&spl-token=...&label=...
  if (raw.toLowerCase().startsWith('solana:')) {
    const withoutScheme = raw.slice('solana:'.length);
    const [addrPart, queryPart] = withoutScheme.split('?');
    const address = addrPart.trim();
    if (!SOLANA_BASE58_REGEX.test(address)) {
      return { valid: false, error: 'Format alamat Solana pada kode QR tidak valid.' };
    }

    let suggestedAssetId: CryptoAssetId = 'SOL_MAINNET';
    let amount: number | undefined;
    let label: string | undefined;

    if (queryPart) {
      const params = new URLSearchParams(queryPart);
      const splToken = params.get('spl-token');
      if (splToken === 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') {
        suggestedAssetId = 'USDC_SOLANA';
      } else if (splToken === 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB') {
        suggestedAssetId = 'USDT_SOLANA';
      }
      const amtStr = params.get('amount');
      if (amtStr) {
        const parsed = Number.parseFloat(amtStr);
        if (Number.isFinite(parsed) && parsed > 0) {
          amount = parsed;
        }
      }
      const lbl = params.get('label');
      if (lbl) label = lbl;
    }

    return {
      valid: true,
      chainFamily: 'SOLANA',
      address,
      suggestedAssetId,
      amount,
      label,
    };
  }

  // Handle ethereum:<address>[@chainId][?value=...]
  if (raw.toLowerCase().startsWith('ethereum:')) {
    const withoutScheme = raw.slice('ethereum:'.length).replace(/^pay-/i, '');
    const [targetPart, queryPart] = withoutScheme.split('?');
    const [addrPart, chainIdPart] = targetPart.split('@');
    const address = addrPart.trim();

    if (!EVM_HEX_REGEX.test(address)) {
      return { valid: false, error: 'Format alamat EVM pada kode QR tidak valid.' };
    }

    let amount: number | undefined;
    if (queryPart) {
      const params = new URLSearchParams(queryPart);
      const valueStr = params.get('value') || params.get('amount');
      if (valueStr) {
        const parsed = Number.parseFloat(valueStr);
        if (Number.isFinite(parsed) && parsed > 0) {
          // If value looks like wei (> 1e12), convert from 1e18
          amount = parsed >= 1e12 ? parsed / 1e18 : parsed;
        }
      }
    }

    return {
      valid: true,
      chainFamily: 'EVM',
      address,
      suggestedAssetId: mapEvmChainIdToAsset(chainIdPart) ?? 'ETH_MAINNET',
      amount,
    };
  }

  // Plain EVM address
  if (EVM_HEX_REGEX.test(raw)) {
    return {
      valid: true,
      chainFamily: 'EVM',
      address: raw,
    };
  }

  // Plain Solana address
  if (SOLANA_BASE58_REGEX.test(raw)) {
    return {
      valid: true,
      chainFamily: 'SOLANA',
      address: raw,
    };
  }

  return {
    valid: false,
    error: 'Kode QR tidak dikenali sebagai alamat wallet Solana atau EVM (0x...).',
  };
}
