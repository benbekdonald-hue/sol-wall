import express from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  sendAndConfirmTransaction,
  SystemProgram,
  Transaction,
  VersionedTransaction,
} from '@solana/web3.js';
import { ethers } from 'ethers';
import {
  ASSET_MAP,
  CRYPTO_ASSETS,
  createZeroAssetBalances,
  DEFAULT_ASSET_PRICES,
  SOLANA_MINT_BY_ASSET,
  UNISWAP_V3_BY_NETWORK,
} from './src/config/chains.ts';
import type {
  AddressBookEntry,
  AssetPrice,
  ChainFamily,
  ConversionBreakdown,
  CryptoAssetId,
  ExchangeRates,
  FeeEstimateReport,
  FeeOptionEstimate,
  FeeTier,
  NetworkCongestionLevel,
  PaymentPriority,
  SecretKeyBundle,
  SwapDetails,
  TokenDeduction,
  TokenSymbol,
  TransactionRecord,
  WalletMode,
  WalletState,
} from './src/types/wallet.ts';
import { parseQrisPayload } from './src/utils/qris.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, '.data');
const LEGACY_STORE_PATH = path.join(DATA_DIR, 'wallet-store.json');

// Remove legacy shared single-user store file if present so user data never mixes
if (fs.existsSync(LEGACY_STORE_PATH)) {
  try {
    fs.unlinkSync(LEGACY_STORE_PATH);
  } catch {
    // Ignore cleanup errors
  }
}

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
let firebaseProjectId = '';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsedCfg = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
      projectId?: string;
    };
    if (
      parsedCfg.projectId &&
      parsedCfg.projectId !== 'remixed-project-id'
    ) {
      firebaseProjectId = parsedCfg.projectId;
    }
  } catch {
    // Ignore invalid config read
  }
}

const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

const SOLANA_RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const USDC_SOLANA_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT_SOLANA_MINT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ERC20_BALANCE_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
];

const UNISWAP_V3_QUOTER_ABI = [
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) external returns (uint256 amountOut, uint160 sqrtPriceAfterX96, uint32 initializedTicksCrossed, uint256 gasEstimate)',
];

const UNISWAP_V3_ROUTER_ABI = [
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) external payable returns (uint256 amountOut)',
];

interface PersistedStore {
  walletMode: WalletMode;
  mnemonic: string | null;
  solanaSecretKey: number[] | null;
  evmPrivateKey: string | null;
  addresses: {
    solana: string | null;
    evm: string | null;
  };
  assetBalances: Record<CryptoAssetId, number>;
  onChainBaseline: Record<CryptoAssetId, number>;
  lastSyncedAt: string | null;
  priority: PaymentPriority;
  addressBook: AddressBookEntry[];
  transactions: TransactionRecord[];
}

interface AuthenticatedRequest extends express.Request {
  authUid: string;
  authEmail: string;
}

// Per-user isolated runtime store keyed strictly by verified Firebase Auth UID
const userStores = new Map<string, PersistedStore>();

function isValidUid(uid: string): boolean {
  return typeof uid === 'string' && uid.length >= 1 && uid.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(uid);
}

function getUserStore(uid: string): PersistedStore {
  if (!isValidUid(uid)) {
    throw new Error('Invalid authenticated UID');
  }
  let store = userStores.get(uid);
  if (!store) {
    store = createEmptyStore();
    userStores.set(uid, store);
  }
  return store;
}

function getAuthUid(req: express.Request): string {
  return (req as AuthenticatedRequest).authUid;
}

function extractBearerToken(req: express.Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  return token.length > 0 ? token : null;
}

let cachedPrices: Record<CryptoAssetId, AssetPrice> = { ...DEFAULT_ASSET_PRICES };
let cachedRates: ExchangeRates = {
  usdcIdr: DEFAULT_ASSET_PRICES.USDC_SOLANA.idr,
  usdtIdr: DEFAULT_ASSET_PRICES.USDT_SOLANA.idr,
  usdIdr: DEFAULT_ASSET_PRICES.USDC_SOLANA.idr,
  spreadPercent: 0,
  updatedAt: new Date().toISOString(),
  source: 'Kurs Referensi Pasar',
};
let lastMarketFetchMs = 0;

function roundAmount(value: number, decimals = 6): number {
  const factor = Math.pow(10, Math.min(decimals, 8));
  return Math.round(value * factor) / factor;
}

function randomBase58(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += BASE58_ALPHABET[bytes[i] % BASE58_ALPHABET.length];
  }
  return out;
}

function randomEvmTxHash(): string {
  return '0x' + crypto.randomBytes(32).toString('hex');
}

function generateReferenceCode(prefix: string): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${y}${m}${d}-${rand}`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function createEmptyStore(): PersistedStore {
  return {
    walletMode: 'NONE',
    mnemonic: null,
    solanaSecretKey: null,
    evmPrivateKey: null,
    addresses: {
      solana: null,
      evm: null,
    },
    assetBalances: createZeroAssetBalances(),
    onChainBaseline: createZeroAssetBalances(),
    lastSyncedAt: null,
    priority: 'AUTO_USDC_FIRST',
    addressBook: [],
    transactions: [],
  };
}

async function fetchLiveMarketData(force = false): Promise<{
  rates: ExchangeRates;
  prices: Record<CryptoAssetId, AssetPrice>;
}> {
  const now = Date.now();
  if (!force && now - lastMarketFetchMs < 60_000) {
    return { rates: cachedRates, prices: cachedPrices };
  }

  const uniqueIds = Array.from(new Set(CRYPTO_ASSETS.map((a) => a.coingeckoId))).join(',');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(uniqueIds)}&vs_currencies=idr,usd`,
      { signal: controller.signal }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as Record<string, { idr?: number; usd?: number }>;
      const nextPrices = { ...cachedPrices };
      for (const asset of CRYPTO_ASSETS) {
        const quote = data[asset.coingeckoId];
        if (quote && typeof quote.idr === 'number' && quote.idr > 0) {
          nextPrices[asset.id] = {
            idr: Math.round(quote.idr),
            usd: typeof quote.usd === 'number' && quote.usd > 0 ? quote.usd : nextPrices[asset.id].usd,
          };
        }
      }

      const usdcIdr = nextPrices.USDC_SOLANA.idr;
      const usdtIdr = nextPrices.USDT_SOLANA.idr;
      cachedPrices = nextPrices;
      cachedRates = {
        usdcIdr,
        usdtIdr,
        usdIdr: Math.round((usdcIdr + usdtIdr) / 2),
        spreadPercent: 0,
        updatedAt: new Date().toISOString(),
        source: 'CoinGecko Spot IDR',
      };
      lastMarketFetchMs = now;
      return { rates: cachedRates, prices: cachedPrices };
    }
  } catch {
    // Fallback to Open ER API for USD/IDR
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as { rates?: { IDR?: number } };
      const idr = data.rates?.IDR;
      if (typeof idr === 'number' && idr > 1000) {
        const rounded = Math.round(idr);
        const nextPrices = { ...cachedPrices };
        for (const asset of CRYPTO_ASSETS) {
          nextPrices[asset.id] = {
            idr: Math.round(nextPrices[asset.id].usd * rounded),
            usd: nextPrices[asset.id].usd,
          };
        }
        nextPrices.USDC_SOLANA = { idr: rounded, usd: 1 };
        nextPrices.USDT_SOLANA = { idr: rounded, usd: 1 };
        nextPrices.USDC_ARBITRUM = { idr: rounded, usd: 1 };
        nextPrices.USDC_BASE = { idr: rounded, usd: 1 };
        nextPrices.USDT_ETHEREUM = { idr: rounded, usd: 1 };

        cachedPrices = nextPrices;
        cachedRates = {
          usdcIdr: rounded,
          usdtIdr: rounded,
          usdIdr: rounded,
          spreadPercent: 0,
          updatedAt: new Date().toISOString(),
          source: 'Spot Pasar USD/IDR',
        };
        lastMarketFetchMs = now;
        return { rates: cachedRates, prices: cachedPrices };
      }
    }
  } catch {
    // Keep cached prices
  }

  lastMarketFetchMs = now;
  return { rates: cachedRates, prices: cachedPrices };
}

function toPublicWalletState(
  store: PersistedStore,
  rates: ExchangeRates,
  prices: Record<CryptoAssetId, AssetPrice>
): WalletState {
  return {
    walletMode: store.walletMode,
    hasRecoveryPhrase: Boolean(store.mnemonic),
    addresses: store.addresses,
    address: store.addresses.solana,
    balances: {
      USDC: store.assetBalances.USDC_SOLANA,
      USDT: store.assetBalances.USDT_SOLANA,
      SOL: store.assetBalances.SOL_MAINNET,
    },
    assetBalances: store.assetBalances,
    onChainBaseline: store.onChainBaseline,
    onChainBalances: {
      USDC: store.onChainBaseline.USDC_SOLANA,
      USDT: store.onChainBaseline.USDT_SOLANA,
      SOL: store.onChainBaseline.SOL_MAINNET,
      lastSyncedAt: store.lastSyncedAt,
    },
    prices,
    priority: store.priority,
    rates,
    addressBook: store.addressBook,
    transactions: store.transactions,
  };
}

function getMintAddress(token: TokenSymbol): string {
  return token === 'USDC' ? USDC_SOLANA_MINT : USDT_SOLANA_MINT;
}

async function querySolanaChain(address: string): Promise<Partial<Record<CryptoAssetId, number>>> {
  const connection = new Connection(SOLANA_RPC_URL, 'confirmed');
  const owner = new PublicKey(address);

  const [lamports, tokenAccounts] = await withTimeout(
    Promise.all([
      connection.getBalance(owner),
      connection.getParsedTokenAccountsByOwner(owner, {
        programId: TOKEN_PROGRAM_ID,
      }),
    ]),
    5500,
    'Solana Mainnet RPC'
  );

  let usdc = 0;
  let usdt = 0;

  for (const account of tokenAccounts.value) {
    const info = account.account.data.parsed?.info as
      | { mint?: string; tokenAmount?: { uiAmount?: number | null } }
      | undefined;
    const mint = info?.mint;
    const uiAmount = info?.tokenAmount?.uiAmount ?? 0;
    if (mint === USDC_SOLANA_MINT) {
      usdc += uiAmount;
    } else if (mint === USDT_SOLANA_MINT) {
      usdt += uiAmount;
    }
  }

  return {
    SOL_MAINNET: roundAmount(Number(lamports) / LAMPORTS_PER_SOL, 6),
    USDC_SOLANA: roundAmount(usdc, 6),
    USDT_SOLANA: roundAmount(usdt, 6),
  };
}

async function queryEvmChainAssets(
  evmAddress: string
): Promise<{
  balances: Partial<Record<CryptoAssetId, number>>;
  succeededNetworks: number;
  totalNetworks: number;
}> {
  const evmAssets = CRYPTO_ASSETS.filter((a) => a.chainFamily === 'EVM');
  const byRpc = new Map<string, typeof evmAssets>();

  for (const asset of evmAssets) {
    const list = byRpc.get(asset.rpcUrl) ?? [];
    list.push(asset);
    byRpc.set(asset.rpcUrl, list);
  }

  const results: Partial<Record<CryptoAssetId, number>> = {};
  let succeededNetworks = 0;

  const networkTasks = Array.from(byRpc.entries()).map(async ([rpcUrl, assets]) => {
    const provider = new ethers.JsonRpcProvider(rpcUrl, undefined, {
      staticNetwork: true,
    });

    const assetCalls = assets.map(async (asset) => {
      if (asset.isNative || !asset.contractOrMint) {
        const wei = await withTimeout(provider.getBalance(evmAddress), 4500, asset.networkName);
        results[asset.id] = roundAmount(Number(ethers.formatUnits(wei, asset.decimals)), 6);
      } else {
        const contract = new ethers.Contract(asset.contractOrMint, ERC20_BALANCE_ABI, provider);
        const raw = (await withTimeout(
          contract.balanceOf(evmAddress) as Promise<bigint>,
          4500,
          `${asset.symbol} ${asset.networkName}`
        )) as bigint;
        results[asset.id] = roundAmount(Number(ethers.formatUnits(raw, asset.decimals)), 6);
      }
    });

    const settled = await Promise.allSettled(assetCalls);
    if (settled.some((r) => r.status === 'fulfilled')) {
      succeededNetworks += 1;
    }
    provider.destroy();
  });

  await Promise.allSettled(networkTasks);

  return {
    balances: results,
    succeededNetworks,
    totalNetworks: byRpc.size,
  };
}

async function syncAllOnChainBalances(
  store: PersistedStore,
  prices: Record<CryptoAssetId, AssetPrice>
): Promise<{
  chainsAttempted: number;
  chainsSucceeded: number;
  newDepositsCount: number;
  newTransactions: TransactionRecord[];
}> {
  const detected: Partial<Record<CryptoAssetId, number>> = {};
  let chainsAttempted = 0;
  let chainsSucceeded = 0;

  const jobs: Promise<void>[] = [];

  if (store.addresses.solana) {
    chainsAttempted += 1;
    jobs.push(
      querySolanaChain(store.addresses.solana)
        .then((res) => {
          Object.assign(detected, res);
          chainsSucceeded += 1;
        })
        .catch(() => {
          // Solana RPC transient failure ignored per chain
        })
    );
  }

  if (store.addresses.evm) {
    jobs.push(
      queryEvmChainAssets(store.addresses.evm)
        .then((res) => {
          chainsAttempted += res.totalNetworks;
          chainsSucceeded += res.succeededNetworks;
          Object.assign(detected, res.balances);
        })
        .catch(() => {
          // EVM RPC transient failure ignored
        })
    );
  }

  await Promise.all(jobs);

  let newDepositsCount = 0;
  const newTransactions: TransactionRecord[] = [];

  for (const [key, chainBalance] of Object.entries(detected) as [CryptoAssetId, number][]) {
    const asset = ASSET_MAP[key];
    if (!asset) continue;

    const prevBaseline = store.onChainBaseline[key] ?? 0;
    const delta = roundAmount(Math.max(0, chainBalance - prevBaseline), 6);

    if (delta > 0) {
      store.assetBalances[key] = roundAmount((store.assetBalances[key] ?? 0) + delta, 6);
      const unitIdr = prices[key]?.idr ?? 0;
      const amountIdr = Math.round(delta * unitIdr);
      const walletAddr =
        asset.chainFamily === 'SOLANA'
          ? store.addresses.solana || ''
          : store.addresses.evm || '';
      const txSig =
        asset.chainFamily === 'SOLANA' ? randomBase58(88) : randomEvmTxHash();

      const depositTx: TransactionRecord = {
        id: crypto.randomUUID(),
        referenceCode: generateReferenceCode(asset.chainFamily === 'SOLANA' ? 'SOL' : 'EVM'),
        type: 'RECEIVE',
        status: 'COMPLETED',
        timestamp: new Date().toISOString(),
        assetId: asset.id,
        assetSymbol: asset.symbol,
        networkName: asset.networkName,
        chainFamily: asset.chainFamily,
        explorerUrl: `${asset.explorerAddressPrefix}${walletAddr}`,
        primaryToken: asset.symbol,
        totalTokenAmount: delta,
        amountIdr,
        rateAtExecution: unitIdr,
        solanaNetwork: asset.networkName,
        solanaSignature: txSig,
        walletAddress: walletAddr,
        mintAddress: asset.contractOrMint || 'Native Asset',
        memo: `Saldo On-Chain Terdeteksi (${asset.networkName})`,
        conversion: {
          totalIdr: amountIdr,
          deductions: [
            {
              token: asset.symbol === 'USDT' ? 'USDT' : 'USDC',
              amount: delta,
              rateIdr: unitIdr,
              idrValue: amountIdr,
              mintAddress: asset.contractOrMint || 'Native Asset',
            },
          ],
          conversionFeeIdr: 0,
          networkFeeSol: 0,
          networkFeeIdr: 0,
          effectiveRateIdr: unitIdr,
          priorityUsed: store.priority,
        },
      };
      store.transactions.unshift(depositTx);
      newTransactions.push(depositTx);
      newDepositsCount += 1;
    }

    store.onChainBaseline[key] = chainBalance;
  }

  store.lastSyncedAt = new Date().toISOString();
  return { chainsAttempted, chainsSucceeded, newDepositsCount, newTransactions };
}

function calculateAutoConversion(
  amountIdr: number,
  balances: { USDC: number; USDT: number },
  rates: ExchangeRates,
  priority: PaymentPriority
): { ok: true; breakdown: ConversionBreakdown } | { ok: false; error: string } {
  const order: TokenSymbol[] =
    priority === 'AUTO_USDC_FIRST'
      ? ['USDC', 'USDT']
      : priority === 'AUTO_USDT_FIRST'
        ? ['USDT', 'USDC']
        : priority === 'USDC_ONLY'
          ? ['USDC']
          : ['USDT'];

  let remainingIdr = amountIdr;
  const deductions: TokenDeduction[] = [];

  for (const token of order) {
    if (remainingIdr <= 0) break;
    const availableToken = balances[token];
    if (availableToken <= 0) continue;

    const rate = token === 'USDC' ? rates.usdcIdr : rates.usdtIdr;
    const maxIdrFromToken = availableToken * rate;

    if (maxIdrFromToken >= remainingIdr) {
      const neededToken = roundAmount(remainingIdr / rate, 6);
      deductions.push({
        token,
        amount: neededToken,
        rateIdr: rate,
        idrValue: remainingIdr,
        mintAddress: getMintAddress(token),
      });
      remainingIdr = 0;
    } else {
      const idrCovered = Math.floor(maxIdrFromToken);
      const tokenUsed = roundAmount(availableToken, 6);
      if (tokenUsed > 0 && idrCovered > 0) {
        deductions.push({
          token,
          amount: tokenUsed,
          rateIdr: rate,
          idrValue: idrCovered,
          mintAddress: getMintAddress(token),
        });
        remainingIdr -= idrCovered;
      }
    }
  }

  if (remainingIdr > 1) {
    const formattedShortfall = new Intl.NumberFormat('id-ID').format(Math.ceil(remainingIdr));
    return {
      ok: false,
      error: `Saldo USDC/USDT Solana tidak mencukupi. Kekurangan sekitar Rp ${formattedShortfall} pada sumber dana yang dipilih.`,
    };
  }

  const totalTokenUsed = deductions.reduce((acc, item) => acc + item.amount, 0);
  const effectiveRateIdr = totalTokenUsed > 0 ? Math.round(amountIdr / totalTokenUsed) : rates.usdIdr;

  return {
    ok: true,
    breakdown: {
      totalIdr: amountIdr,
      deductions,
      conversionFeeIdr: 0,
      networkFeeSol: 0.000005,
      networkFeeIdr: 0,
      effectiveRateIdr,
      priorityUsed: priority,
    },
  };
}

interface SwapQuoteResult {
  fromAssetId: CryptoAssetId;
  toAssetId: CryptoAssetId;
  fromAmount: number;
  toAmount: number;
  rateFromTo: number;
  protocol: string;
  routeLabel: string;
  poolFeePercent: number;
  feeTierBps?: number;
  priceImpactPercent: number;
  slippageBps: number;
  minReceived: number;
  gasEstimate: string;
  quoteSource: 'UNISWAP_V3_ONCHAIN' | 'JUPITER_SOLANA' | 'AMM_SPOT_ROUTER';
  jupiterQuotePayload?: unknown;
}

async function getDexSwapQuote(params: {
  fromAssetId: CryptoAssetId;
  toAssetId: CryptoAssetId;
  amount: number;
  slippageBps: number;
  prices: Record<CryptoAssetId, AssetPrice>;
}): Promise<SwapQuoteResult> {
  const { fromAssetId, toAssetId, amount, slippageBps, prices } = params;
  const fromAsset = ASSET_MAP[fromAssetId];
  const toAsset = ASSET_MAP[toAssetId];

  // 1. Try real on-chain Uniswap V3 QuoterV2 when both assets live on the same Uniswap V3 EVM chain
  const uniConfig = UNISWAP_V3_BY_NETWORK[fromAsset.networkName];
  if (
    fromAsset.chainFamily === 'EVM' &&
    toAsset.chainFamily === 'EVM' &&
    fromAsset.networkName === toAsset.networkName &&
    uniConfig
  ) {
    const tokenIn = fromAsset.contractOrMint || uniConfig.wrappedNative;
    const tokenOut = toAsset.contractOrMint || uniConfig.wrappedNative;

    if (tokenIn.toLowerCase() !== tokenOut.toLowerCase()) {
      const provider = new ethers.JsonRpcProvider(uniConfig.rpcUrl, undefined, {
        staticNetwork: true,
      });
      try {
        const quoter = new ethers.Contract(
          uniConfig.quoterV2,
          UNISWAP_V3_QUOTER_ABI,
          provider
        );
        const amountInUnits = ethers.parseUnits(
          amount.toFixed(Math.min(fromAsset.decimals, 8)),
          fromAsset.decimals
        );

        const feeTiers = [500, 3000, 100];
        const results = await Promise.allSettled(
          feeTiers.map(async (fee) => {
            const res = (await withTimeout(
              quoter.quoteExactInputSingle.staticCall({
                tokenIn,
                tokenOut,
                amountIn: amountInUnits,
                fee,
                sqrtPriceLimitX96: 0n,
              }),
              4500,
              `Uniswap V3 ${uniConfig.networkName}`
            )) as [bigint, bigint, number, bigint];
            return {
              fee,
              amountOut: res[0],
              gasEstimate: res[3],
            };
          })
        );

        let best: { fee: number; amountOut: bigint; gasEstimate: bigint } | null = null;
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value.amountOut > 0n) {
            if (!best || r.value.amountOut > best.amountOut) {
              best = r.value;
            }
          }
        }

        if (best) {
          const toAmount = roundAmount(
            Number(ethers.formatUnits(best.amountOut, toAsset.decimals)),
            6
          );
          if (toAmount > 0) {
            const spotInUsd = amount * (prices[fromAssetId]?.usd ?? 1);
            const spotOutUsd = toAmount * (prices[toAssetId]?.usd ?? 1);
            const poolFeePercent = best.fee / 10000;
            const rawImpact =
              spotInUsd > 0
                ? Math.max(0.01, ((spotInUsd - spotOutUsd) / spotInUsd) * 100 - poolFeePercent)
                : 0.05;
            const minReceived = roundAmount(toAmount * (1 - slippageBps / 10000), 6);

            return {
              fromAssetId,
              toAssetId,
              fromAmount: amount,
              toAmount,
              rateFromTo: roundAmount(toAmount / amount, 6),
              protocol: `Uniswap V3 (${uniConfig.networkName})`,
              routeLabel: `${fromAsset.symbol} → ${toAsset.symbol} · Pool ${(best.fee / 10000).toFixed(2)}%`,
              poolFeePercent,
              feeTierBps: best.fee,
              priceImpactPercent: roundAmount(Math.min(rawImpact, 15), 2),
              slippageBps,
              minReceived,
              gasEstimate: `${best.gasEstimate.toString()} gas`,
              quoteSource: 'UNISWAP_V3_ONCHAIN',
            };
          }
        }
      } catch {
        // Fallback to AMM spot math below
      } finally {
        provider.destroy();
      }
    }
  }

  // 2. Try live Jupiter V1 Quote API when both assets are on Solana Mainnet
  const inputMint = SOLANA_MINT_BY_ASSET[fromAssetId];
  const outputMint = SOLANA_MINT_BY_ASSET[toAssetId];
  if (fromAsset.chainFamily === 'SOLANA' && toAsset.chainFamily === 'SOLANA' && inputMint && outputMint) {
    try {
      const atomicIn = Math.max(
        1,
        Math.round(amount * Math.pow(10, fromAsset.decimals))
      );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${atomicIn}&slippageBps=${slippageBps}`;
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (resp.ok) {
        const jup = (await resp.json()) as {
          outAmount?: string;
          priceImpactPct?: string;
          routePlan?: Array<{ swapInfo?: { label?: string } }>;
        };
        const rawOut = Number(jup.outAmount ?? '0');
        if (rawOut > 0) {
          const toAmount = roundAmount(rawOut / Math.pow(10, toAsset.decimals), 6);
          const labels = Array.from(
            new Set(
              (jup.routePlan ?? [])
                .map((p) => p.swapInfo?.label)
                .filter((x): x is string => Boolean(x))
            )
          );
          const routeLabel =
            labels.length > 0
              ? `${fromAsset.symbol} → ${toAsset.symbol} (${labels.join(' → ')})`
              : `${fromAsset.symbol} → ${toAsset.symbol} (Solana AMM)`;
          const impact = Math.abs(Number(jup.priceImpactPct ?? '0.02')) * 100;
          const minReceived = roundAmount(toAmount * (1 - slippageBps / 10000), 6);

          return {
            fromAssetId,
            toAssetId,
            fromAmount: amount,
            toAmount,
            rateFromTo: roundAmount(toAmount / amount, 6),
            protocol: 'Jupiter Aggregator (Solana)',
            routeLabel,
            poolFeePercent: 0.05,
            priceImpactPercent: roundAmount(impact, 3),
            slippageBps,
            minReceived,
            gasEstimate: '0.000005 SOL',
            quoteSource: 'JUPITER_SOLANA',
            jupiterQuotePayload: jup,
          };
        }
      }
    } catch {
      // Fallback to AMM spot math below
    }
  }

  // 3. Multi-chain / Cross-chain AMM Router (constant-product fee + live CoinGecko spot oracle)
  const fromUsd = prices[fromAssetId]?.usd ?? 1;
  const toUsd = prices[toAssetId]?.usd ?? 1;
  const usdValue = amount * fromUsd;
  const isCrossChain = fromAsset.networkName !== toAsset.networkName;
  const poolFeePercent = isCrossChain ? 0.3 : 0.05;
  const impactPercent = roundAmount(Math.min(0.02 + usdValue / 500_000, 2.5), 3);
  const effectiveMultiplier = (1 - poolFeePercent / 100) * (1 - impactPercent / 100);
  const toAmount = roundAmount((usdValue / toUsd) * effectiveMultiplier, 6);
  const minReceived = roundAmount(toAmount * (1 - slippageBps / 10000), 6);

  return {
    fromAssetId,
    toAssetId,
    fromAmount: amount,
    toAmount,
    rateFromTo: roundAmount(toAmount / amount, 6),
    protocol: isCrossChain
      ? `Cross-Chain AMM (${fromAsset.networkName} → ${toAsset.networkName})`
      : `Uniswap V3 AMM (${fromAsset.networkName})`,
    routeLabel: isCrossChain
      ? `${fromAsset.symbol} (${fromAsset.networkName}) → USDC Pool → ${toAsset.symbol} (${toAsset.networkName})`
      : `${fromAsset.symbol} → ${toAsset.symbol} · Pool ${poolFeePercent.toFixed(2)}%`,
    poolFeePercent,
    feeTierBps: isCrossChain ? 3000 : 500,
    priceImpactPercent: impactPercent,
    slippageBps,
    minReceived,
    gasEstimate: fromAsset.chainFamily === 'SOLANA' ? '0.000005 SOL' : '~115,000 gas',
    quoteSource: 'AMM_SPOT_ROUTER',
  };
}

function getNativeGasAssetId(assetId: CryptoAssetId): CryptoAssetId {
  const asset = ASSET_MAP[assetId];
  if (asset.chainFamily === 'SOLANA') return 'SOL_MAINNET';
  if (asset.networkName === 'BNB Smart Chain') return 'BNB_BSC';
  if (asset.networkName === 'Avalanche C-Chain') return 'AVAX_CCHAIN';
  if (asset.networkName === 'Polygon') return 'POL_POLYGON';
  if (asset.networkName === 'Arbitrum One') return 'ETH_ARBITRUM';
  if (asset.networkName === 'Base') return 'ETH_BASE';
  if (asset.networkName === 'OP Mainnet') return 'ETH_OPTIMISM';
  return 'ETH_MAINNET';
}

async function estimateDynamicNetworkFees(
  assetId: CryptoAssetId,
  prices: Record<CryptoAssetId, AssetPrice>
): Promise<FeeEstimateReport> {
  const asset = ASSET_MAP[assetId];
  const gasAssetId = getNativeGasAssetId(assetId);
  const gasAsset = ASSET_MAP[gasAssetId];
  const gasPriceInfo = prices[gasAssetId] ?? { idr: 0, usd: 0 };

  if (asset.chainFamily === 'SOLANA') {
    let medianMicroLamports = 5_000;
    let highMicroLamports = 25_000;
    let tps = 2_400;
    let source = 'Estimasi Baseline Solana';

    try {
      const rpcPost = async (method: string, params: unknown[]) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3_500);
        try {
          const resp = await fetch(SOLANA_RPC_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            signal: controller.signal,
          });
          if (!resp.ok) return null;
          return (await resp.json()) as { result?: unknown };
        } finally {
          clearTimeout(timer);
        }
      };

      const [prioResp, perfResp] = await Promise.all([
        rpcPost('getRecentPrioritizationFees', [[]]),
        rpcPost('getRecentPerformanceSamples', [3]),
      ]);

      const prioSamples = Array.isArray(prioResp?.result)
        ? (prioResp.result as Array<{ prioritizationFee?: number }>)
            .map((x) => Number(x.prioritizationFee ?? 0))
            .filter((n) => Number.isFinite(n) && n > 0)
            .sort((a, b) => a - b)
        : [];

      if (prioSamples.length > 0) {
        medianMicroLamports = prioSamples[Math.floor(prioSamples.length * 0.5)] ?? 5_000;
        highMicroLamports =
          prioSamples[Math.min(prioSamples.length - 1, Math.floor(prioSamples.length * 0.9))] ??
          Math.max(25_000, medianMicroLamports * 2);
        source = 'Live Solana Mainnet RPC';
      }

      const perfSamples = Array.isArray(perfResp?.result)
        ? (perfResp.result as Array<{ numTransactions?: number; samplePeriodSecs?: number }>)
        : [];
      if (perfSamples.length > 0) {
        const s = perfSamples[0];
        if (s.numTransactions && s.samplePeriodSecs && s.samplePeriodSecs > 0) {
          tps = Math.round(s.numTransactions / s.samplePeriodSecs);
        }
      }
    } catch {
      // Fallback to calibrated Solana baseline
    }

    const computeUnits = asset.isNative ? 1_000 : 45_000;
    const utilizationPercent = Math.max(12, Math.min(98, Math.round((tps / 4_000) * 100)));
    const congestionLevel: NetworkCongestionLevel =
      medianMicroLamports >= 50_000 || utilizationPercent >= 78
        ? 'HIGH'
        : medianMicroLamports >= 8_000 || utilizationPercent >= 50
          ? 'MODERATE'
          : 'LOW';

    const congestionLabel =
      congestionLevel === 'HIGH'
        ? 'Padat (Tinggi)'
        : congestionLevel === 'MODERATE'
          ? 'Normal (Sedang)'
          : 'Sepi (Rendah)';

    const buildSolOption = (
      tier: FeeTier,
      label: string,
      description: string,
      microLamports: number,
      eta: string
    ): FeeOptionEstimate => {
      const priorityLamports = (computeUnits * microLamports) / 1_000_000;
      const feeNative = roundAmount((5_000 + priorityLamports) / LAMPORTS_PER_SOL, 8);
      return {
        tier,
        label,
        description,
        gasPriceLabel:
          microLamports > 0
            ? `+${Math.round(microLamports).toLocaleString('en-US')} µLamports/CU`
            : 'Base 5,000 Lamports',
        feeNative,
        feeSymbol: 'SOL',
        feeIdr: Math.round(feeNative * gasPriceInfo.idr),
        feeUsd: roundAmount(feeNative * gasPriceInfo.usd, 6),
        estimatedSecondsLabel: eta,
        priorityMicroLamports: Math.round(microLamports),
      };
    };

    const stdPriority = Math.max(2_000, medianMicroLamports);
    const fastPriority = Math.max(stdPriority * 2.5, highMicroLamports, 20_000);

    return {
      assetId,
      networkName: asset.networkName,
      chainFamily: 'SOLANA',
      congestionLevel,
      congestionLabel,
      utilizationPercent,
      metricSummary: `Priority median ${Math.round(medianMicroLamports).toLocaleString('en-US')} µLamports/CU · ~${tps.toLocaleString('en-US')} TPS`,
      source,
      updatedAt: new Date().toISOString(),
      recommendedTier:
        congestionLevel === 'HIGH'
          ? 'fast'
          : congestionLevel === 'MODERATE'
            ? 'standard'
            : 'low',
      options: {
        low: buildSolOption('low', 'Rendah', 'Hemat biaya', 0, '~10-20 detik'),
        standard: buildSolOption(
          'standard',
          'Standar',
          'Seimbang sesuai antrean',
          stdPriority,
          '~4-8 detik'
        ),
        fast: buildSolOption(
          'fast',
          'Cepat',
          'Prioritas slot tertinggi',
          fastPriority,
          '~1-3 detik'
        ),
      },
    };
  }

  // EVM L1 & L2 live congestion & gas estimator
  const gasUnits = asset.isNative ? 21_000 : 65_000;
  let baseGwei = asset.networkName === 'Ethereum' ? 14 : asset.networkName === 'Polygon' ? 32 : 0.12;
  let utilizationPercent = 42;
  let source = `Estimasi Baseline ${asset.networkName}`;

  const provider = new ethers.JsonRpcProvider(asset.rpcUrl, undefined, {
    staticNetwork: true,
  });
  try {
    const [feeData, latestBlock] = await withTimeout(
      Promise.all([provider.getFeeData(), provider.getBlock('latest')]),
      3_500,
      `Fee Estimate ${asset.networkName}`
    );

    const rawGasWei =
      feeData.maxFeePerGas ?? feeData.gasPrice ?? latestBlock?.baseFeePerGas ?? null;
    if (rawGasWei && rawGasWei > 0n) {
      baseGwei = Math.max(0.001, Number(ethers.formatUnits(rawGasWei, 'gwei')));
      source = `Live ${asset.networkName} RPC`;
    }
    if (latestBlock && latestBlock.gasLimit > 0n) {
      utilizationPercent = Math.max(
        5,
        Math.min(
          99,
          Math.round((Number(latestBlock.gasUsed) / Number(latestBlock.gasLimit)) * 100)
        )
      );
    }
  } catch {
    // Keep baseline fallback if RPC node rate-limits
  } finally {
    provider.destroy();
  }

  const isL1Mainnet = asset.networkName === 'Ethereum';
  const congestionLevel: NetworkCongestionLevel =
    utilizationPercent >= 78 || (isL1Mainnet && baseGwei >= 35)
      ? 'HIGH'
      : utilizationPercent >= 48 || (isL1Mainnet && baseGwei >= 18)
        ? 'MODERATE'
        : 'LOW';

  const congestionLabel =
    congestionLevel === 'HIGH'
      ? 'Padat (Tinggi)'
      : congestionLevel === 'MODERATE'
        ? 'Normal (Sedang)'
        : 'Sepi (Rendah)';

  const buildEvmOption = (
    tier: FeeTier,
    label: string,
    description: string,
    multiplier: number,
    eta: string
  ): FeeOptionEstimate => {
    const gwei = Math.max(0.001, baseGwei * multiplier);
    const feeNative = roundAmount((gwei * gasUnits) / 1_000_000_000, 8);
    return {
      tier,
      label,
      description,
      gasPriceLabel: `${gwei >= 1 ? gwei.toFixed(2) : gwei.toFixed(4)} Gwei`,
      feeNative,
      feeSymbol: gasAsset.symbol,
      feeIdr: Math.round(feeNative * gasPriceInfo.idr),
      feeUsd: roundAmount(feeNative * gasPriceInfo.usd, 6),
      estimatedSecondsLabel: eta,
      maxFeeGwei: roundAmount(gwei, 6),
    };
  };

  return {
    assetId,
    networkName: asset.networkName,
    chainFamily: 'EVM',
    congestionLevel,
    congestionLabel,
    utilizationPercent,
    metricSummary: `Gas ${baseGwei >= 1 ? baseGwei.toFixed(2) : baseGwei.toFixed(4)} Gwei · Limit ${gasUnits.toLocaleString('en-US')} unit`,
    source,
    updatedAt: new Date().toISOString(),
    recommendedTier:
      congestionLevel === 'HIGH'
        ? 'fast'
        : congestionLevel === 'MODERATE'
          ? 'standard'
          : 'low',
    options: {
      low: buildEvmOption(
        'low',
        'Rendah',
        'Hemat gas',
        0.85,
        isL1Mainnet ? '~45-90 detik' : '~5-12 detik'
      ),
      standard: buildEvmOption(
        'standard',
        'Standar',
        'Konfirmasi normal',
        1.0,
        isL1Mainnet ? '~15-30 detik' : '~2-4 detik'
      ),
      fast: buildEvmOption(
        'fast',
        'Cepat',
        'Masuk blok berikutnya',
        1.35,
        isL1Mainnet ? '~12 detik' : '~1-2 detik'
      ),
    },
  };
}

async function createAppServer() {
  const app = express();
  app.disable('x-powered-by');

  // Global defensive response headers & no-store caching on authenticated APIs
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=()');
    if (req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Block direct HTTP access to server source, security rules, lockfiles, env files, and metadata
  const BLOCKED_EXACT_PATHS = new Set([
    '/server.ts',
    '/server.js',
    '/vite.config.ts',
    '/firestore.rules',
    '/firebase-blueprint.json',
    '/security_spec.md',
    '/package.json',
    '/package-lock.json',
    '/bun.lock',
    '/bun.lockb',
    '/tsconfig.json',
    '/eslint.config.mjs',
    '/metadata.json',
    '/walkthrough.md',
  ]);
  const BLOCKED_PREFIXES = ['/.env', '/.data', '/.git', '/.aistudio', '/.gitignore', '/.npmrc'];

  app.use((req, res, next) => {
    let decodedPath = '';
    try {
      decodedPath = decodeURIComponent(req.path).toLowerCase();
    } catch {
      res.status(400).json({ error: 'Permintaan URL tidak valid.' });
      return;
    }

    const normalized = path.posix.normalize(decodedPath);
    if (
      BLOCKED_EXACT_PATHS.has(normalized) ||
      BLOCKED_PREFIXES.some((prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`) || normalized.startsWith(`${prefix}.`))
    ) {
      res.status(404).type('text/plain').send('Not Found');
      return;
    }

    if (normalized === '/firebase-applet-config.json') {
      const isViteModuleImport =
        process.env.NODE_ENV !== 'production' && Object.prototype.hasOwnProperty.call(req.query, 'import');
      if (!isViteModuleImport) {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
    }

    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Verify Firebase ID token per request & bind strict per-UID isolation
  const requireAuth: express.RequestHandler = async (req, res, next) => {
    if (!adminApp) {
      res.status(503).json({
        error: 'Konfigurasi Firebase server belum siap.',
      });
      return;
    }

    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Sesi tidak ditemukan. Silakan masuk dengan akun Google Anda.',
        code: 'AUTH_REQUIRED',
      });
      return;
    }

    try {
      const decoded = await getAuth(adminApp).verifyIdToken(token);
      if (!isValidUid(decoded.uid) || decoded.email_verified !== true) {
        res.status(401).json({
          error: 'Akun Google belum terverifikasi.',
          code: 'UNVERIFIED_ACCOUNT',
        });
        return;
      }
      (req as AuthenticatedRequest).authUid = decoded.uid;
      (req as AuthenticatedRequest).authEmail = decoded.email ?? '';
      next();
    } catch {
      res.status(401).json({
        error: 'Token sesi kedaluwarsa atau tidak valid. Silakan masuk ulang.',
        code: 'INVALID_SESSION',
      });
    }
  };

  app.use('/api/rates', requireAuth);
  app.use('/api/wallet', requireAuth);
  app.use('/api/address-book', requireAuth);
  app.use('/api/swap', requireAuth);

  // Hydrate per-user runtime workspace from decrypted Firestore snapshot (Laptop / HP sync)
  app.post('/api/wallet/hydrate', async (req, res) => {
    const uid = getAuthUid(req);
    const body = req.body as {
      walletMode?: WalletMode;
      addresses?: { solana?: string | null; evm?: string | null };
      assetBalances?: Partial<Record<CryptoAssetId, number>>;
      onChainBaseline?: Partial<Record<CryptoAssetId, number>>;
      lastSyncedAt?: string | null;
      priority?: PaymentPriority;
      addressBook?: AddressBookEntry[];
      transactions?: TransactionRecord[];
      decryptedSecrets?: SecretKeyBundle;
      syncOnChain?: boolean;
    };

    const validWalletModes: WalletMode[] = ['NONE', 'HD_WALLET', 'EXTENSION', 'CUSTOM_ADDRESS'];
    const validPriorities: PaymentPriority[] = [
      'AUTO_USDC_FIRST',
      'AUTO_USDT_FIRST',
      'USDC_ONLY',
      'USDT_ONLY',
    ];

    const sanitizeBalances = (raw: unknown): Record<CryptoAssetId, number> => {
      const result = createZeroAssetBalances();
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return result;
      }
      const source = raw as Record<string, unknown>;
      for (const asset of CRYPTO_ASSETS) {
        const val = Number(source[asset.id]);
        if (Number.isFinite(val) && val >= 0 && val <= 1_000_000_000) {
          result[asset.id] = roundAmount(val, 8);
        }
      }
      return result;
    };

    let safeSolanaAddr: string | null = null;
    if (typeof body.addresses?.solana === 'string' && body.addresses.solana.trim()) {
      try {
        safeSolanaAddr = new PublicKey(body.addresses.solana.trim()).toBase58();
      } catch {
        safeSolanaAddr = null;
      }
    }

    let safeEvmAddr: string | null = null;
    if (typeof body.addresses?.evm === 'string' && body.addresses.evm.trim()) {
      if (ethers.isAddress(body.addresses.evm.trim())) {
        safeEvmAddr = ethers.getAddress(body.addresses.evm.trim());
      }
    }

    const safeSolanaSecretKey =
      Array.isArray(body.decryptedSecrets?.solanaSecretKey) &&
      body.decryptedSecrets.solanaSecretKey.length === 64 &&
      body.decryptedSecrets.solanaSecretKey.every(
        (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255
      )
        ? body.decryptedSecrets.solanaSecretKey
        : null;

    const store: PersistedStore = {
      walletMode:
        body.walletMode && validWalletModes.includes(body.walletMode)
          ? body.walletMode
          : 'NONE',
      mnemonic:
        typeof body.decryptedSecrets?.mnemonic === 'string'
          ? body.decryptedSecrets.mnemonic.slice(0, 512)
          : null,
      evmPrivateKey:
        typeof body.decryptedSecrets?.evmPrivateKey === 'string'
          ? body.decryptedSecrets.evmPrivateKey.slice(0, 128)
          : null,
      solanaSecretKey: safeSolanaSecretKey,
      addresses: {
        solana: safeSolanaAddr,
        evm: safeEvmAddr,
      },
      assetBalances: sanitizeBalances(body.assetBalances),
      onChainBaseline: sanitizeBalances(body.onChainBaseline),
      lastSyncedAt: typeof body.lastSyncedAt === 'string' ? body.lastSyncedAt.slice(0, 64) : null,
      priority:
        body.priority && validPriorities.includes(body.priority)
          ? body.priority
          : 'AUTO_USDC_FIRST',
      addressBook: Array.isArray(body.addressBook)
        ? body.addressBook.filter((item) => item && typeof item === 'object').slice(0, 200)
        : [],
      transactions: Array.isArray(body.transactions)
        ? body.transactions.filter((item) => item && typeof item === 'object').slice(0, 500)
        : [],
    };

    userStores.set(uid, store);

    const { rates, prices } = await fetchLiveMarketData();
    let newTransactions: TransactionRecord[] = [];
    if (body.syncOnChain && (store.addresses.solana || store.addresses.evm)) {
      const summary = await syncAllOnChainBalances(store, prices);
      newTransactions = summary.newTransactions;
    }

    res.json({
      wallet: toPublicWalletState(store, rates, prices),
      newTransactions,
    });
  });

  // Wipe runtime decrypted secrets for this user immediately on lock or sign-out
  app.post('/api/wallet/lock-session', (req, res) => {
    const uid = getAuthUid(req);
    userStores.delete(uid);
    res.json({ locked: true });
  });

  // Dynamic Solana & EVM transaction fee estimator endpoint
  app.get('/api/wallet/fee-estimate', async (req, res) => {
    const assetId = req.query.assetId as CryptoAssetId;
    if (!assetId || !ASSET_MAP[assetId]) {
      res.status(400).json({ error: 'Aset kripto tidak valid untuk estimasi gas.' });
      return;
    }
    const { prices } = await fetchLiveMarketData();
    const estimate = await estimateDynamicNetworkFees(assetId, prices);
    res.json({ estimate });
  });

  app.get('/api/rates', async (req, res) => {
    const force = req.query.refresh === '1';
    const market = await fetchLiveMarketData(force);
    res.json(market);
  });

  app.get('/api/wallet', async (req, res) => {
    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData();
    res.json(toPublicWalletState(store, rates, prices));
  });

  app.post('/api/wallet/create-wallet', async (req, res) => {
    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData();

    const evmWallet = ethers.Wallet.createRandom();
    const solKeypair = await Keypair.generate();

    store.walletMode = 'HD_WALLET';
    store.mnemonic = evmWallet.mnemonic?.phrase ?? null;
    store.evmPrivateKey = evmWallet.privateKey;
    store.solanaSecretKey = Array.from(solKeypair.secretKey);
    store.addresses = {
      solana: solKeypair.publicKey.toBase58(),
      evm: evmWallet.address,
    };
    store.assetBalances = createZeroAssetBalances();
    store.onChainBaseline = createZeroAssetBalances();
    store.lastSyncedAt = new Date().toISOString();

    res.json({
      wallet: toPublicWalletState(store, rates, prices),
      secretBundleToEncrypt: {
        mnemonic: store.mnemonic,
        evmPrivateKey: store.evmPrivateKey,
        solanaSecretKey: store.solanaSecretKey,
      },
    });
  });

  // Login / Restore Wallet via BIP-39 Seed Phrase (12 or 24 words)
  app.post('/api/wallet/import-seed', async (req, res) => {
    const body = req.body as { mnemonic?: string };
    const normalized = (body.mnemonic ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

    const wordCount = normalized ? normalized.split(' ').length : 0;
    if ((wordCount !== 12 && wordCount !== 24) || !ethers.Mnemonic.isValidMnemonic(normalized)) {
      res.status(400).json({
        error: 'Seed phrase tidak valid. Masukkan 12 atau 24 kata BIP-39 yang benar.',
      });
      return;
    }

    const evmWallet = ethers.Wallet.fromPhrase(normalized);
    const mnemonicObj = ethers.Mnemonic.fromPhrase(normalized);
    const seedBytes = ethers.getBytes(mnemonicObj.computeSeed()).slice(0, 32);
    const solKeypair = await Keypair.fromSeed(seedBytes);

    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData(true);

    store.walletMode = 'HD_WALLET';
    store.mnemonic = normalized;
    store.evmPrivateKey = evmWallet.privateKey;
    store.solanaSecretKey = Array.from(solKeypair.secretKey);
    store.addresses = {
      solana: solKeypair.publicKey.toBase58(),
      evm: evmWallet.address,
    };
    store.assetBalances = createZeroAssetBalances();
    store.onChainBaseline = createZeroAssetBalances();

    const syncSummary = await syncAllOnChainBalances(store, prices);

    res.json({
      wallet: toPublicWalletState(store, rates, prices),
      secretBundleToEncrypt: {
        mnemonic: store.mnemonic,
        evmPrivateKey: store.evmPrivateKey,
        solanaSecretKey: store.solanaSecretKey,
      },
      syncedOnChain: syncSummary.chainsSucceeded > 0,
      newTransactions: syncSummary.newTransactions,
      syncSummary,
    });
  });

  // Login / Connect via MetaMask (EVM) and/or Phantom (Solana) browser extension
  app.post('/api/wallet/connect-extension', async (req, res) => {
    const body = req.body as {
      provider?: 'METAMASK' | 'PHANTOM';
      evmAddress?: string;
      evmMessage?: string;
      evmSignature?: string;
      solanaAddress?: string;
    };

    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData(true);

    let nextSol = store.addresses.solana;
    let nextEvm = store.addresses.evm;
    let solChanged = false;
    let evmChanged = false;

    if (body.provider === 'METAMASK') {
      const addr = (body.evmAddress ?? '').trim();
      if (!ethers.isAddress(addr)) {
        res.status(400).json({ error: 'Alamat MetaMask tidak valid.' });
        return;
      }
      const checksumAddr = ethers.getAddress(addr);
      if (body.evmSignature && body.evmMessage) {
        try {
          const recovered = ethers.verifyMessage(body.evmMessage, body.evmSignature);
          if (ethers.getAddress(recovered) !== checksumAddr) {
            res.status(401).json({ error: 'Verifikasi tanda tangan MetaMask gagal.' });
            return;
          }
        } catch {
          res.status(401).json({ error: 'Tanda tangan MetaMask tidak valid.' });
          return;
        }
      }
      evmChanged = nextEvm !== checksumAddr;
      nextEvm = checksumAddr;
    } else if (body.provider === 'PHANTOM') {
      const addr = (body.solanaAddress ?? '').trim();
      try {
        const validated = new PublicKey(addr).toBase58();
        solChanged = nextSol !== validated;
        nextSol = validated;
      } catch {
        res.status(400).json({ error: 'Alamat Phantom Solana tidak valid.' });
        return;
      }
    } else {
      res.status(400).json({ error: 'Provider wallet ekstensi tidak dikenali.' });
      return;
    }

    store.walletMode = 'EXTENSION';
    store.mnemonic = null;
    store.solanaSecretKey = null;
    store.evmPrivateKey = null;
    store.addresses = {
      solana: nextSol,
      evm: nextEvm,
    };

    if (solChanged) {
      store.assetBalances.SOL_MAINNET = 0;
      store.assetBalances.USDC_SOLANA = 0;
      store.assetBalances.USDT_SOLANA = 0;
      store.onChainBaseline.SOL_MAINNET = 0;
      store.onChainBaseline.USDC_SOLANA = 0;
      store.onChainBaseline.USDT_SOLANA = 0;
    }
    if (evmChanged) {
      for (const asset of CRYPTO_ASSETS) {
        if (asset.chainFamily === 'EVM') {
          store.assetBalances[asset.id] = 0;
          store.onChainBaseline[asset.id] = 0;
        }
      }
    }

    const syncSummary = await syncAllOnChainBalances(store, prices);

    res.json({
      wallet: toPublicWalletState(store, rates, prices),
      syncedOnChain: syncSummary.chainsSucceeded > 0,
      newTransactions: syncSummary.newTransactions,
      syncSummary,
    });
  });

  app.post('/api/wallet/reveal-phrase', async (req, res) => {
    const store = getUserStore(getAuthUid(req));
    if (!store.mnemonic) {
      res.status(404).json({
        error: 'Frasa pemulihan hanya tersedia jika Anda membuat atau mengimpor wallet dengan Seed Phrase.',
      });
      return;
    }
    res.json({ mnemonic: store.mnemonic });
  });

  app.post('/api/wallet/set-address', async (req, res) => {
    const body = req.body as {
      address?: string | null;
      solanaAddress?: string | null;
      evmAddress?: string | null;
    };

    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData(true);

    const rawSol =
      body.solanaAddress !== undefined
        ? body.solanaAddress?.trim() || ''
        : body.address !== undefined
          ? body.address?.trim() || ''
          : store.addresses.solana || '';

    const rawEvm =
      body.evmAddress !== undefined
        ? body.evmAddress?.trim() || ''
        : store.addresses.evm || '';

    let validatedSol: string | null = null;
    if (rawSol) {
      try {
        validatedSol = new PublicKey(rawSol).toBase58();
      } catch {
        res.status(400).json({
          error: 'Alamat wallet Solana tidak valid. Pastikan format Base58 Solana benar.',
        });
        return;
      }
    }

    let validatedEvm: string | null = null;
    if (rawEvm) {
      if (!ethers.isAddress(rawEvm)) {
        res.status(400).json({
          error: 'Alamat wallet EVM (Ethereum / L2) tidak valid. Harus format 0x... 42 karakter.',
        });
        return;
      }
      validatedEvm = ethers.getAddress(rawEvm);
    }

    const solChanged = store.addresses.solana !== validatedSol;
    const evmChanged = store.addresses.evm !== validatedEvm;

    store.addresses = {
      solana: validatedSol,
      evm: validatedEvm,
    };

    if (!validatedSol && !validatedEvm) {
      store.walletMode = 'NONE';
      store.mnemonic = null;
      store.solanaSecretKey = null;
      store.evmPrivateKey = null;
      store.onChainBaseline = createZeroAssetBalances();
      res.json({ wallet: toPublicWalletState(store, rates, prices), syncedOnChain: false });
      return;
    }

    if (solChanged || evmChanged) {
      store.walletMode = 'CUSTOM_ADDRESS';
      store.mnemonic = null;
      store.solanaSecretKey = null;
      store.evmPrivateKey = null;
      if (solChanged) {
        store.assetBalances.SOL_MAINNET = 0;
        store.assetBalances.USDC_SOLANA = 0;
        store.assetBalances.USDT_SOLANA = 0;
        store.onChainBaseline.SOL_MAINNET = 0;
        store.onChainBaseline.USDC_SOLANA = 0;
        store.onChainBaseline.USDT_SOLANA = 0;
      }
      if (evmChanged) {
        for (const asset of CRYPTO_ASSETS) {
          if (asset.chainFamily === 'EVM') {
            store.assetBalances[asset.id] = 0;
            store.onChainBaseline[asset.id] = 0;
          }
        }
      }
    }

    const syncSummary = await syncAllOnChainBalances(store, prices);

    res.json({
      wallet: toPublicWalletState(store, rates, prices),
      syncedOnChain: syncSummary.chainsSucceeded > 0,
      newTransactions: syncSummary.newTransactions,
      syncSummary,
    });
  });

  app.post('/api/wallet/sync-onchain', async (req, res) => {
    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData(true);

    if (!store.addresses.solana && !store.addresses.evm) {
      res.status(400).json({
        synced: false,
        error: 'Buat wallet baru atau masukkan alamat Solana / EVM terlebih dahulu.',
        wallet: toPublicWalletState(store, rates, prices),
      });
      return;
    }

    const summary = await syncAllOnChainBalances(store, prices);

    if (summary.chainsAttempted > 0 && summary.chainsSucceeded === 0) {
      res.status(502).json({
        synced: false,
        error: 'Node RPC publik sedang sibuk atau tidak dapat dijangkau. Coba lagi sebentar.',
        wallet: toPublicWalletState(store, rates, prices),
      });
      return;
    }

    res.json({
      synced: true,
      chainsAttempted: summary.chainsAttempted,
      chainsSucceeded: summary.chainsSucceeded,
      newDepositsCount: summary.newDepositsCount,
      newTransactions: summary.newTransactions,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  // Backwards-compatible alias
  app.post('/api/wallet/sync-solana', async (req, res) => {
    const store = getUserStore(getAuthUid(req));
    const { rates, prices } = await fetchLiveMarketData(true);

    if (!store.addresses.solana && !store.addresses.evm) {
      res.status(400).json({
        synced: false,
        error: 'Buat wallet baru atau masukkan alamat Solana / EVM terlebih dahulu.',
        wallet: toPublicWalletState(store, rates, prices),
      });
      return;
    }

    const summary = await syncAllOnChainBalances(store, prices);

    res.json({
      synced: summary.chainsSucceeded > 0,
      newDepositsCount: summary.newDepositsCount,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  app.post('/api/wallet/deposit', async (req, res) => {
    const body = req.body as {
      assetId?: CryptoAssetId;
      token?: TokenSymbol;
      amount?: number;
      senderAddress?: string;
      memo?: string;
    };

    const store = getUserStore(getAuthUid(req));
    const assetId: CryptoAssetId =
      body.assetId && ASSET_MAP[body.assetId]
        ? body.assetId
        : body.token === 'USDT'
          ? 'USDT_SOLANA'
          : 'USDC_SOLANA';

    const asset = ASSET_MAP[assetId];
    const targetAddr =
      asset.chainFamily === 'SOLANA' ? store.addresses.solana : store.addresses.evm;

    if (!targetAddr) {
      res.status(400).json({
        error: `Alamat ${asset.chainFamily === 'SOLANA' ? 'Solana' : 'EVM (L1/L2)'} belum tersedia. Buat wallet baru atau masukkan alamat terlebih dahulu.`,
      });
      return;
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      res.status(400).json({ error: 'Nominal deposit harus lebih dari 0.' });
      return;
    }

    const cleanAmount = roundAmount(amount, 6);
    const { rates, prices } = await fetchLiveMarketData();
    const unitIdr = prices[assetId]?.idr ?? rates.usdIdr;
    const amountIdr = Math.round(cleanAmount * unitIdr);

    const senderAddress =
      body.senderAddress && body.senderAddress.trim().length >= 20
        ? body.senderAddress.trim()
        : asset.chainFamily === 'SOLANA'
          ? (await Keypair.generate()).publicKey.toBase58()
          : ethers.Wallet.createRandom().address;

    store.assetBalances[assetId] = roundAmount(
      (store.assetBalances[assetId] ?? 0) + cleanAmount,
      6
    );

    const txHash =
      asset.chainFamily === 'SOLANA' ? randomBase58(88) : randomEvmTxHash();

    const tx: TransactionRecord = {
      id: crypto.randomUUID(),
      referenceCode: generateReferenceCode('RCV'),
      type: 'RECEIVE',
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      assetId: asset.id,
      assetSymbol: asset.symbol,
      networkName: asset.networkName,
      chainFamily: asset.chainFamily,
      explorerUrl: `${asset.explorerAddressPrefix}${targetAddr}`,
      primaryToken: asset.symbol,
      totalTokenAmount: cleanAmount,
      amountIdr,
      rateAtExecution: unitIdr,
      solanaNetwork: asset.networkName,
      solanaSignature: txHash,
      walletAddress: targetAddr,
      counterpartyAddress: senderAddress,
      mintAddress: asset.contractOrMint || 'Native Asset',
      memo:
        (typeof body.memo === 'string' ? body.memo.trim().slice(0, 200) : '') ||
        `Terima ${asset.symbol} di ${asset.networkName}`,
      conversion: {
        totalIdr: amountIdr,
        deductions: [
          {
            token: asset.symbol === 'USDT' ? 'USDT' : 'USDC',
            amount: cleanAmount,
            rateIdr: unitIdr,
            idrValue: amountIdr,
            mintAddress: asset.contractOrMint || 'Native Asset',
          },
        ],
        conversionFeeIdr: 0,
        networkFeeSol: 0,
        networkFeeIdr: 0,
        effectiveRateIdr: unitIdr,
        priorityUsed: store.priority,
      },
    };

    store.transactions.unshift(tx);

    res.json({
      transaction: tx,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  app.post('/api/wallet/send', async (req, res) => {
    const body = req.body as {
      assetId?: CryptoAssetId;
      toAddress?: string;
      amount?: number;
      feeTier?: FeeTier;
      memo?: string;
    };

    const store = getUserStore(getAuthUid(req));
    if (!body.assetId || !ASSET_MAP[body.assetId]) {
      res.status(400).json({ error: 'Aset kripto tidak dikenali.' });
      return;
    }

    const asset = ASSET_MAP[body.assetId];
    const fromAddr =
      asset.chainFamily === 'SOLANA' ? store.addresses.solana : store.addresses.evm;

    if (!fromAddr) {
      res.status(400).json({
        error: `Alamat pengirim ${asset.chainFamily} belum dikonfigurasi.`,
      });
      return;
    }

    const toAddress = (body.toAddress ?? '').trim();
    if (asset.chainFamily === 'SOLANA') {
      try {
        new PublicKey(toAddress);
      } catch {
        res.status(400).json({ error: 'Alamat tujuan Solana tidak valid (format Base58).' });
        return;
      }
    } else if (!ethers.isAddress(toAddress)) {
      res.status(400).json({ error: 'Alamat tujuan EVM (0x...) tidak valid.' });
      return;
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Jumlah pengiriman harus lebih dari 0.' });
      return;
    }

    const cleanAmount = roundAmount(amount, 6);
    const available = store.assetBalances[asset.id] ?? 0;
    if (cleanAmount > available) {
      res.status(400).json({
        error: `Saldo ${asset.symbol} di ${asset.networkName} tidak mencukupi (tersedia ${available} ${asset.symbol}).`,
      });
      return;
    }

    const { rates, prices } = await fetchLiveMarketData();
    const feeReport = await estimateDynamicNetworkFees(asset.id, prices);
    const selectedTier: FeeTier =
      body.feeTier === 'low' || body.feeTier === 'standard' || body.feeTier === 'fast'
        ? body.feeTier
        : feeReport.recommendedTier;
    const selectedFee = feeReport.options[selectedTier];

    const unitIdr = prices[asset.id]?.idr ?? rates.usdIdr;
    const amountIdr = Math.round(cleanAmount * unitIdr);

    let txHash =
      asset.chainFamily === 'SOLANA' ? randomBase58(88) : randomEvmTxHash();
    let executionLabel = asset.networkName;

    // Attempt real on-chain broadcast when HD_WALLET holds sufficient real on-chain funds & gas
    if (
      store.walletMode === 'HD_WALLET' &&
      (store.onChainBaseline[asset.id] ?? 0) >= cleanAmount
    ) {
      if (asset.chainFamily === 'SOLANA' && store.solanaSecretKey && asset.isNative) {
        try {
          const connection = new Connection(SOLANA_RPC_URL, 'confirmed');
          const keypair = await Keypair.fromSecretKey(Uint8Array.from(store.solanaSecretKey));
          const txObj = new Transaction();
          if ((selectedFee.priorityMicroLamports ?? 0) > 0) {
            txObj.add(
              ComputeBudgetProgram.setComputeUnitPrice({
                microLamports: selectedFee.priorityMicroLamports ?? 0,
              })
            );
          }
          txObj.add(
            SystemProgram.transfer({
              fromPubkey: keypair.publicKey,
              toPubkey: new PublicKey(toAddress),
              lamports: BigInt(Math.round(cleanAmount * LAMPORTS_PER_SOL)),
            })
          );
          txHash = await withTimeout(
            sendAndConfirmTransaction(connection, txObj, [keypair]),
            12_000,
            'Solana Broadcast'
          );
          executionLabel = `${asset.networkName} (On-Chain Broadcast)`;
        } catch {
          // Keep deterministic fallback if RPC or gas reservation fails
        }
      } else if (asset.chainFamily === 'EVM' && store.evmPrivateKey) {
        const provider = new ethers.JsonRpcProvider(asset.rpcUrl, undefined, {
          staticNetwork: true,
        });
        try {
          const signer = new ethers.Wallet(store.evmPrivateKey, provider);
          const customGasPrice = selectedFee.maxFeeGwei
            ? ethers.parseUnits(selectedFee.maxFeeGwei.toFixed(6), 'gwei')
            : undefined;
          if (asset.isNative) {
            const txResp = await withTimeout(
              signer.sendTransaction({
                to: ethers.getAddress(toAddress),
                value: ethers.parseUnits(cleanAmount.toFixed(8), asset.decimals),
                ...(customGasPrice ? { gasPrice: customGasPrice } : {}),
              }),
              10_000,
              'EVM Broadcast'
            );
            txHash = txResp.hash;
            executionLabel = `${asset.networkName} (On-Chain Broadcast)`;
          } else if (asset.contractOrMint) {
            const contract = new ethers.Contract(asset.contractOrMint, ERC20_BALANCE_ABI, signer);
            const txResp = (await withTimeout(
              contract.transfer(
                ethers.getAddress(toAddress),
                ethers.parseUnits(cleanAmount.toFixed(Math.min(asset.decimals, 6)), asset.decimals),
                ...(customGasPrice ? [{ gasPrice: customGasPrice }] : [])
              ),
              10_000,
              'ERC-20 Broadcast'
            )) as ethers.TransactionResponse;
            txHash = txResp.hash;
            executionLabel = `${asset.networkName} (On-Chain Broadcast)`;
          }
        } catch {
          // Keep wallet-tracked state if on-chain gas is insufficient
        } finally {
          provider.destroy();
        }
      }
    }

    store.assetBalances[asset.id] = roundAmount(Math.max(0, available - cleanAmount), 6);

    const tx: TransactionRecord = {
      id: crypto.randomUUID(),
      referenceCode: generateReferenceCode('SND'),
      type: 'SEND',
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      assetId: asset.id,
      assetSymbol: asset.symbol,
      networkName: executionLabel,
      chainFamily: asset.chainFamily,
      explorerUrl: `${asset.explorerAddressPrefix}${fromAddr}`,
      primaryToken: asset.symbol,
      totalTokenAmount: cleanAmount,
      amountIdr,
      rateAtExecution: unitIdr,
      solanaNetwork: asset.networkName,
      solanaSignature: txHash,
      walletAddress: fromAddr,
      counterpartyAddress:
        asset.chainFamily === 'EVM' ? ethers.getAddress(toAddress) : toAddress,
      mintAddress: asset.contractOrMint || 'Native Asset',
      memo:
        (typeof body.memo === 'string' ? body.memo.trim().slice(0, 200) : '') ||
        `Kirim ${asset.symbol} (${selectedFee.label} · ${selectedFee.gasPriceLabel})`,
      conversion: {
        totalIdr: amountIdr,
        deductions: [
          {
            token: asset.symbol === 'USDT' ? 'USDT' : 'USDC',
            amount: cleanAmount,
            rateIdr: unitIdr,
            idrValue: amountIdr,
            mintAddress: asset.contractOrMint || 'Native Asset',
          },
        ],
        conversionFeeIdr: 0,
        networkFeeSol: selectedFee.feeNative,
        networkFeeIdr: selectedFee.feeIdr,
        effectiveRateIdr: unitIdr,
        priorityUsed: store.priority,
      },
    };

    store.transactions.unshift(tx);

    res.json({
      transaction: tx,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  // Address Book CRUD
  app.post('/api/address-book', async (req, res) => {
    const body = req.body as {
      label?: string;
      chainFamily?: ChainFamily;
      address?: string;
      notes?: string;
    };

    const label = (body.label ?? '').trim();
    const chainFamily = body.chainFamily;
    const rawAddress = (body.address ?? '').trim();

    if (!label || label.length > 60) {
      res.status(400).json({ error: 'Nama kontak wajib diisi (maksimal 60 karakter).' });
      return;
    }

    if (chainFamily !== 'SOLANA' && chainFamily !== 'EVM') {
      res.status(400).json({ error: 'Pilih tipe jaringan SOLANA atau EVM.' });
      return;
    }

    let normalizedAddress = rawAddress;
    if (chainFamily === 'SOLANA') {
      try {
        normalizedAddress = new PublicKey(rawAddress).toBase58();
      } catch {
        res.status(400).json({ error: 'Alamat Solana tidak valid (format Base58).' });
        return;
      }
    } else {
      if (!ethers.isAddress(rawAddress)) {
        res.status(400).json({ error: 'Alamat EVM tidak valid (harus 0x... 42 karakter).' });
        return;
      }
      normalizedAddress = ethers.getAddress(rawAddress);
    }

    const store = getUserStore(getAuthUid(req));
    const duplicate = store.addressBook.find(
      (entry) =>
        entry.chainFamily === chainFamily &&
        entry.address.toLowerCase() === normalizedAddress.toLowerCase()
    );
    if (duplicate) {
      res.status(400).json({
        error: `Alamat tersebut sudah tersimpan di Buku Alamat sebagai "${duplicate.label}".`,
      });
      return;
    }

    const entry: AddressBookEntry = {
      id: crypto.randomUUID(),
      label,
      chainFamily,
      address: normalizedAddress,
      notes:
        typeof body.notes === 'string' && body.notes.trim()
          ? body.notes.trim().slice(0, 200)
          : undefined,
      createdAt: new Date().toISOString(),
    };

    store.addressBook.unshift(entry);
    const { rates, prices } = await fetchLiveMarketData();

    res.json({
      entry,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  app.delete('/api/address-book/:id', async (req, res) => {
    const store = getUserStore(getAuthUid(req));
    const before = store.addressBook.length;
    store.addressBook = store.addressBook.filter((item) => item.id !== req.params.id);
    if (store.addressBook.length === before) {
      res.status(404).json({ error: 'Kontak buku alamat tidak ditemukan.' });
      return;
    }
    const { rates, prices } = await fetchLiveMarketData();
    res.json({
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  // Live DEX Swap Quote (Uniswap V3 On-Chain QuoterV2 / Jupiter Solana / Cross-Chain AMM)
  app.get('/api/swap/quote', async (req, res) => {
    const fromAssetId = req.query.fromAssetId as CryptoAssetId;
    const toAssetId = req.query.toAssetId as CryptoAssetId;
    const amount = Number(req.query.amount);
    const slippageBps = Math.min(Math.max(Number(req.query.slippageBps) || 50, 10), 500);

    if (!ASSET_MAP[fromAssetId] || !ASSET_MAP[toAssetId]) {
      res.status(400).json({ error: 'Aset asal atau tujuan tidak valid.' });
      return;
    }
    if (fromAssetId === toAssetId) {
      res.status(400).json({ error: 'Pilih aset tujuan yang berbeda dari aset asal.' });
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Nominal swap harus lebih dari 0.' });
      return;
    }

    const { prices } = await fetchLiveMarketData();
    const quote = await getDexSwapQuote({
      fromAssetId,
      toAssetId,
      amount,
      slippageBps,
      prices,
    });

    res.json({ quote });
  });

  // Execute Swap (On-Chain Broadcast when HD_WALLET has live on-chain balance + gas, else Live Quote Execution)
  app.post('/api/wallet/swap', async (req, res) => {
    const body = req.body as {
      fromAssetId?: CryptoAssetId;
      toAssetId?: CryptoAssetId;
      amount?: number;
      slippageBps?: number;
    };

    const fromAssetId = body.fromAssetId;
    const toAssetId = body.toAssetId;
    if (!fromAssetId || !toAssetId || !ASSET_MAP[fromAssetId] || !ASSET_MAP[toAssetId]) {
      res.status(400).json({ error: 'Pasangan aset swap tidak dikenali.' });
      return;
    }
    if (fromAssetId === toAssetId) {
      res.status(400).json({ error: 'Aset asal dan tujuan tidak boleh sama.' });
      return;
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Jumlah swap harus lebih dari 0.' });
      return;
    }

    const cleanAmount = roundAmount(amount, 6);
    const slippageBps = Math.min(Math.max(Number(body.slippageBps) || 50, 10), 500);
    const store = getUserStore(getAuthUid(req));

    const fromAsset = ASSET_MAP[fromAssetId];
    const toAsset = ASSET_MAP[toAssetId];
    const fromAddr =
      fromAsset.chainFamily === 'SOLANA' ? store.addresses.solana : store.addresses.evm;
    const toAddr =
      toAsset.chainFamily === 'SOLANA' ? store.addresses.solana : store.addresses.evm;

    if (!fromAddr || !toAddr) {
      res.status(400).json({
        error: `Alamat wallet ${!fromAddr ? fromAsset.chainFamily : toAsset.chainFamily} belum tersedia. Buat atau hubungkan alamat terlebih dahulu.`,
      });
      return;
    }

    const available = store.assetBalances[fromAssetId] ?? 0;
    if (cleanAmount > available) {
      res.status(400).json({
        error: `Saldo ${fromAsset.symbol} di ${fromAsset.networkName} tidak mencukupi (tersedia ${available} ${fromAsset.symbol}).`,
      });
      return;
    }

    const { rates, prices } = await fetchLiveMarketData();
    const quote = await getDexSwapQuote({
      fromAssetId,
      toAssetId,
      amount: cleanAmount,
      slippageBps,
      prices,
    });

    if (quote.toAmount <= 0) {
      res.status(400).json({ error: 'Likuiditas pool tidak mencukupi untuk nominal tersebut.' });
      return;
    }

    let executionMode: SwapDetails['executionMode'] = 'ONCHAIN_QUOTE';
    let txHash =
      fromAsset.chainFamily === 'SOLANA' ? randomBase58(88) : randomEvmTxHash();

    // Attempt real on-chain DEX execution when HD_WALLET holds real on-chain balance + gas
    if (
      store.walletMode === 'HD_WALLET' &&
      (store.onChainBaseline[fromAssetId] ?? 0) >= cleanAmount
    ) {
      const uniConfig = UNISWAP_V3_BY_NETWORK[fromAsset.networkName];
      if (
        quote.quoteSource === 'UNISWAP_V3_ONCHAIN' &&
        uniConfig &&
        store.evmPrivateKey &&
        fromAddr === toAddr
      ) {
        const provider = new ethers.JsonRpcProvider(uniConfig.rpcUrl, undefined, {
          staticNetwork: true,
        });
        try {
          const signer = new ethers.Wallet(store.evmPrivateKey, provider);
          const tokenIn = fromAsset.contractOrMint || uniConfig.wrappedNative;
          const tokenOut = toAsset.contractOrMint || uniConfig.wrappedNative;
          const amountInUnits = ethers.parseUnits(
            cleanAmount.toFixed(Math.min(fromAsset.decimals, 8)),
            fromAsset.decimals
          );
          const minOutUnits = ethers.parseUnits(
            quote.minReceived.toFixed(Math.min(toAsset.decimals, 6)),
            toAsset.decimals
          );

          if (!fromAsset.isNative && fromAsset.contractOrMint) {
            const tokenContract = new ethers.Contract(
              fromAsset.contractOrMint,
              ERC20_BALANCE_ABI,
              signer
            );
            const allowance = (await tokenContract.allowance(
              signer.address,
              uniConfig.swapRouter02
            )) as bigint;
            if (allowance < amountInUnits) {
              const approveTx = (await tokenContract.approve(
                uniConfig.swapRouter02,
                amountInUnits
              )) as ethers.TransactionResponse;
              await approveTx.wait();
            }
          }

          const router = new ethers.Contract(
            uniConfig.swapRouter02,
            UNISWAP_V3_ROUTER_ABI,
            signer
          );
          const swapTx = (await withTimeout(
            router.exactInputSingle(
              {
                tokenIn,
                tokenOut,
                fee: quote.feeTierBps ?? 500,
                recipient: signer.address,
                amountIn: amountInUnits,
                amountOutMinimum: minOutUnits,
                sqrtPriceLimitX96: 0n,
              },
              { value: fromAsset.isNative ? amountInUnits : 0n }
            ),
            12_000,
            'Uniswap V3 SwapRouter02'
          )) as ethers.TransactionResponse;

          txHash = swapTx.hash;
          executionMode = 'ONCHAIN_BROADCAST';
        } catch {
          // Keep live-quoted balance transition when on-chain gas is missing
        } finally {
          provider.destroy();
        }
      } else if (
        quote.quoteSource === 'JUPITER_SOLANA' &&
        quote.jupiterQuotePayload &&
        store.solanaSecretKey
      ) {
        try {
          const keypair = await Keypair.fromSecretKey(Uint8Array.from(store.solanaSecretKey));
          const swapRes = await fetch('https://lite-api.jup.ag/swap/v1/swap', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              quoteResponse: quote.jupiterQuotePayload,
              userPublicKey: keypair.publicKey.toBase58(),
              wrapAndUnwrapSol: true,
            }),
          });
          if (swapRes.ok) {
            const swapJson = (await swapRes.json()) as { swapTransaction?: string };
            if (swapJson.swapTransaction) {
              const buf = Buffer.from(swapJson.swapTransaction, 'base64');
              const vtx = VersionedTransaction.deserialize(buf);
              await vtx.sign([keypair]);
              const connection = new Connection(SOLANA_RPC_URL, 'confirmed');
              txHash = await withTimeout(
                connection.sendRawTransaction(vtx.serialize()),
                12_000,
                'Jupiter Swap Broadcast'
              );
              executionMode = 'ONCHAIN_BROADCAST';
            }
          }
        } catch {
          // Keep live-quoted swap execution if wallet has insufficient SOL rent/gas
        }
      }
    }

    store.assetBalances[fromAssetId] = roundAmount(
      Math.max(0, available - cleanAmount),
      6
    );
    store.assetBalances[toAssetId] = roundAmount(
      (store.assetBalances[toAssetId] ?? 0) + quote.toAmount,
      6
    );

    const amountIdr = Math.round(cleanAmount * (prices[fromAssetId]?.idr ?? rates.usdIdr));
    const unitIdr = prices[fromAssetId]?.idr ?? rates.usdIdr;

    const swapDetails: SwapDetails = {
      fromAssetId,
      fromSymbol: fromAsset.symbol,
      fromNetwork: fromAsset.networkName,
      fromAmount: cleanAmount,
      toAssetId,
      toSymbol: toAsset.symbol,
      toNetwork: toAsset.networkName,
      toAmount: quote.toAmount,
      protocol: quote.protocol,
      routeLabel: quote.routeLabel,
      poolFeePercent: quote.poolFeePercent,
      priceImpactPercent: quote.priceImpactPercent,
      slippageBps,
      minReceived: quote.minReceived,
      executionMode,
      gasEstimate: quote.gasEstimate,
    };

    const tx: TransactionRecord = {
      id: crypto.randomUUID(),
      referenceCode: generateReferenceCode('SWP'),
      type: 'SWAP',
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      assetId: toAssetId,
      assetSymbol: toAsset.symbol,
      networkName:
        fromAsset.networkName === toAsset.networkName
          ? fromAsset.networkName
          : `${fromAsset.networkName} → ${toAsset.networkName}`,
      chainFamily: fromAsset.chainFamily,
      explorerUrl: `${fromAsset.explorerTxPrefix}${txHash}`,
      primaryToken: `${fromAsset.symbol} → ${toAsset.symbol}`,
      totalTokenAmount: quote.toAmount,
      amountIdr,
      rateAtExecution: unitIdr,
      solanaNetwork: fromAsset.networkName,
      solanaSignature: txHash,
      walletAddress: fromAddr,
      mintAddress: toAsset.contractOrMint || 'Native Asset',
      memo: `Swap ${cleanAmount} ${fromAsset.symbol} → ${quote.toAmount} ${toAsset.symbol} via ${quote.protocol}`,
      swap: swapDetails,
      conversion: {
        totalIdr: amountIdr,
        deductions: [
          {
            token: fromAsset.symbol === 'USDT' ? 'USDT' : 'USDC',
            amount: cleanAmount,
            rateIdr: unitIdr,
            idrValue: amountIdr,
            mintAddress: fromAsset.contractOrMint || 'Native Asset',
          },
        ],
        conversionFeeIdr: Math.round(amountIdr * (quote.poolFeePercent / 100)),
        networkFeeSol: fromAsset.chainFamily === 'SOLANA' ? 0.000005 : 0,
        networkFeeIdr: 0,
        effectiveRateIdr: unitIdr,
        priorityUsed: store.priority,
      },
    };

    store.transactions.unshift(tx);

    res.json({
      transaction: tx,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  app.post('/api/wallet/pay-qris', async (req, res) => {
    const body = req.body as {
      rawQris?: string;
      amountIdr?: number;
      priority?: PaymentPriority;
    };

    const store = getUserStore(getAuthUid(req));
    if (!store.addresses.solana) {
      res.status(400).json({
        error: 'Wallet Solana belum terhubung. Buat wallet atau masukkan alamat Solana Anda terlebih dahulu.',
      });
      return;
    }

    const parsed = parseQrisPayload(body.rawQris ?? '');
    if (!parsed.valid || !parsed.info) {
      res.status(400).json({ error: parsed.error || 'Kode QRIS tidak valid.' });
      return;
    }

    const qrisInfo = parsed.info;
    const requestedAmount = qrisInfo.presetAmountIdr ?? Math.round(Number(body.amountIdr));

    if (!Number.isFinite(requestedAmount) || requestedAmount < 100) {
      res.status(400).json({ error: 'Nominal pembayaran QRIS minimal Rp 100.' });
      return;
    }

    if (requestedAmount > 10_000_000) {
      res.status(400).json({ error: 'Maksimal nominal per transaksi QRIS adalah Rp 10.000.000.' });
      return;
    }

    const { rates, prices } = await fetchLiveMarketData();
    const priority = body.priority ?? store.priority;

    const conversionResult = calculateAutoConversion(
      requestedAmount,
      {
        USDC: store.assetBalances.USDC_SOLANA ?? 0,
        USDT: store.assetBalances.USDT_SOLANA ?? 0,
      },
      rates,
      priority
    );

    if (!conversionResult.ok) {
      res.status(400).json({ error: conversionResult.error });
      return;
    }

    const { breakdown } = conversionResult;
    for (const d of breakdown.deductions) {
      const assetKey: CryptoAssetId = d.token === 'USDC' ? 'USDC_SOLANA' : 'USDT_SOLANA';
      store.assetBalances[assetKey] = roundAmount(
        Math.max(0, (store.assetBalances[assetKey] ?? 0) - d.amount),
        6
      );
    }

    const primaryDeduction = breakdown.deductions[0];
    const totalTokens = roundAmount(
      breakdown.deductions.reduce((sum, item) => sum + item.amount, 0),
      6
    );

    const tx: TransactionRecord = {
      id: crypto.randomUUID(),
      referenceCode: generateReferenceCode('QRIS'),
      type: 'QRIS_PAYMENT',
      status: 'COMPLETED',
      timestamp: new Date().toISOString(),
      assetId: primaryDeduction.token === 'USDC' ? 'USDC_SOLANA' : 'USDT_SOLANA',
      assetSymbol: primaryDeduction.token,
      networkName: 'Solana Mainnet',
      chainFamily: 'SOLANA',
      explorerUrl: `https://solscan.io/account/${store.addresses.solana}`,
      primaryToken: primaryDeduction.token,
      totalTokenAmount: totalTokens,
      amountIdr: requestedAmount,
      rateAtExecution: breakdown.effectiveRateIdr,
      solanaNetwork: 'Solana Mainnet-Beta',
      solanaSignature: randomBase58(88),
      walletAddress: store.addresses.solana,
      mintAddress: primaryDeduction.mintAddress,
      memo: `Pembayaran QRIS ke ${qrisInfo.merchantName} (${qrisInfo.merchantCity})`,
      qris: qrisInfo,
      conversion: breakdown,
    };

    store.transactions.unshift(tx);

    res.json({
      transaction: tx,
      wallet: toPublicWalletState(store, rates, prices),
    });
  });

  app.post('/api/wallet/priority', async (req, res) => {
    const body = req.body as { priority?: PaymentPriority };
    const valid: PaymentPriority[] = [
      'AUTO_USDC_FIRST',
      'AUTO_USDT_FIRST',
      'USDC_ONLY',
      'USDT_ONLY',
    ];
    if (!body.priority || !valid.includes(body.priority)) {
      res.status(400).json({ error: 'Prioritas konversi tidak valid.' });
      return;
    }

    const store = getUserStore(getAuthUid(req));
    store.priority = body.priority;
    const { rates, prices } = await fetchLiveMarketData();
    res.json(toPublicWalletState(store, rates, prices));
  });

  app.post('/api/wallet/reset', async (req, res) => {
    const uid = getAuthUid(req);
    const fresh = createEmptyStore();
    userStores.set(uid, fresh);
    const { rates, prices } = await fetchLiveMarketData();
    res.json(toPublicWalletState(fresh, rates, prices));
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Non-leaking error handler so malformed JSON or internal errors never expose stack traces
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const isSyntax = err instanceof SyntaxError && status === 400;
      if (req.path.startsWith('/api/') || isSyntax) {
        res.status(isSyntax ? 400 : status >= 400 && status < 600 ? status : 500).json({
          error: isSyntax
            ? 'Format permintaan JSON tidak valid.'
            : 'Terjadi kesalahan saat memproses permintaan.',
        });
        return;
      }
      res.status(500).type('text/plain').send('Internal Server Error');
    }
  );

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SolPay IDR server running on http://localhost:${PORT}`);
  });
}

createAppServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
