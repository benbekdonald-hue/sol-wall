export type TokenSymbol = 'USDC' | 'USDT';

export type AssetCategory = 'L1' | 'L2' | 'STABLECOIN';

export type ChainFamily = 'SOLANA' | 'EVM';

export type CryptoAssetId =
  | 'SOL_MAINNET'
  | 'ETH_MAINNET'
  | 'BNB_BSC'
  | 'AVAX_CCHAIN'
  | 'ETH_ARBITRUM'
  | 'ARB_ARBITRUM'
  | 'ETH_BASE'
  | 'ETH_OPTIMISM'
  | 'OP_OPTIMISM'
  | 'POL_POLYGON'
  | 'USDC_SOLANA'
  | 'USDT_SOLANA'
  | 'USDC_ARBITRUM'
  | 'USDC_BASE'
  | 'USDT_ETHEREUM';

export interface AssetDefinition {
  id: CryptoAssetId;
  symbol: string;
  name: string;
  category: AssetCategory;
  layerLabel: string;
  networkName: string;
  chainFamily: ChainFamily;
  coingeckoId: string;
  decimals: number;
  isNative: boolean;
  contractOrMint: string | null;
  rpcUrl: string;
  explorerAddressPrefix: string;
  explorerTxPrefix: string;
  qrisEligible?: boolean;
}

export interface AssetPrice {
  idr: number;
  usd: number;
}

export type PaymentPriority =
  | 'AUTO_USDC_FIRST'
  | 'AUTO_USDT_FIRST'
  | 'USDC_ONLY'
  | 'USDT_ONLY';

export type PowerSaverMode = 'AUTO' | 'ON' | 'OFF';

export type WalletMode = 'NONE' | 'HD_WALLET' | 'EXTENSION' | 'CUSTOM_ADDRESS';

export type FeeTier = 'low' | 'standard' | 'fast';
export type NetworkCongestionLevel = 'LOW' | 'MODERATE' | 'HIGH';

export interface FeeOptionEstimate {
  tier: FeeTier;
  label: string;
  description: string;
  gasPriceLabel: string;
  feeNative: number;
  feeSymbol: string;
  feeIdr: number;
  feeUsd: number;
  estimatedSecondsLabel: string;
  maxFeeGwei?: number;
  priorityMicroLamports?: number;
}

export interface FeeEstimateReport {
  assetId: CryptoAssetId;
  networkName: string;
  chainFamily: ChainFamily;
  congestionLevel: NetworkCongestionLevel;
  congestionLabel: string;
  utilizationPercent: number;
  metricSummary: string;
  source: string;
  updatedAt: string;
  recommendedTier: FeeTier;
  options: Record<FeeTier, FeeOptionEstimate>;
}

export interface EncryptedVaultBundle {
  vaultCiphertext: string;
  vaultIv: string;
  vaultSalt: string;
}

export interface SecretKeyBundle {
  mnemonic: string | null;
  evmPrivateKey: string | null;
  solanaSecretKey: number[] | null;
}

export interface WalletAuthStatus {
  passwordConfigured: boolean;
  unlocked: boolean;
  usingEnvPassword: boolean;
}

export type TransactionType = 'RECEIVE' | 'SEND' | 'QRIS_PAYMENT' | 'SWAP';

export type TransactionStatus = 'COMPLETED' | 'PENDING' | 'FAILED';

export interface AddressBookEntry {
  id: string;
  label: string;
  chainFamily: ChainFamily;
  address: string;
  notes?: string;
  createdAt: string;
}

export interface SwapDetails {
  fromAssetId: CryptoAssetId;
  fromSymbol: string;
  fromNetwork: string;
  fromAmount: number;
  toAssetId: CryptoAssetId;
  toSymbol: string;
  toNetwork: string;
  toAmount: number;
  protocol: string;
  routeLabel: string;
  poolFeePercent: number;
  priceImpactPercent: number;
  slippageBps: number;
  minReceived: number;
  executionMode: 'ONCHAIN_BROADCAST' | 'ONCHAIN_QUOTE';
  gasEstimate?: string;
}

export interface ExchangeRates {
  usdcIdr: number;
  usdtIdr: number;
  usdIdr: number;
  spreadPercent: number;
  updatedAt: string;
  source: string;
}

export interface QrisMerchantInfo {
  merchantName: string;
  merchantCity: string;
  nmid: string;
  acquirer: string;
  merchantCategoryCode: string;
  category?: string;
  isDynamic: boolean;
  presetAmountIdr: number | null;
  crcValid: boolean;
  rawPayload: string;
}

export interface TokenDeduction {
  token: TokenSymbol;
  amount: number;
  rateIdr: number;
  idrValue: number;
  mintAddress: string;
}

export interface ConversionBreakdown {
  totalIdr: number;
  deductions: TokenDeduction[];
  conversionFeeIdr: number;
  networkFeeSol: number;
  networkFeeIdr: number;
  effectiveRateIdr: number;
  priorityUsed: PaymentPriority;
}

export interface TransactionRecord {
  id: string;
  referenceCode: string;
  type: TransactionType;
  status: TransactionStatus;
  timestamp: string;
  assetId?: CryptoAssetId;
  assetSymbol?: string;
  networkName?: string;
  chainFamily?: ChainFamily;
  explorerUrl?: string;
  primaryToken: TokenSymbol | string;
  totalTokenAmount: number;
  amountIdr: number;
  rateAtExecution: number;
  solanaNetwork: string;
  solanaSignature: string;
  walletAddress: string;
  counterpartyAddress?: string;
  mintAddress: string;
  memo?: string;
  qris?: QrisMerchantInfo;
  swap?: SwapDetails;
  conversion: ConversionBreakdown;
}

export interface WalletState {
  walletMode: WalletMode;
  hasRecoveryPhrase: boolean;
  addresses: {
    solana: string | null;
    evm: string | null;
  };
  address: string | null;
  balances: {
    USDC: number;
    USDT: number;
    SOL: number;
  };
  assetBalances: Record<CryptoAssetId, number>;
  onChainBaseline?: Record<CryptoAssetId, number>;
  onChainBalances: {
    USDC: number;
    USDT: number;
    SOL: number;
    lastSyncedAt: string | null;
  };
  prices: Record<CryptoAssetId, AssetPrice>;
  priority: PaymentPriority;
  rates: ExchangeRates;
  addressBook: AddressBookEntry[];
  transactions: TransactionRecord[];
}
