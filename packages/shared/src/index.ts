// ============================================
// ASSET TYPES
// ============================================

export enum AssetType {
  STOCK = 'STOCK',
  ETF = 'ETF',
  BOND = 'BOND',
  CRYPTO = 'CRYPTO',
  STABLECOIN = 'STABLECOIN',
  CASH = 'CASH',
  PRIVATE_EQUITY = 'PRIVATE_EQUITY',
  REAL_ESTATE = 'REAL_ESTATE',
  OTHER = 'OTHER',
}

export enum CryptoNetwork {
  BITCOIN = 'BITCOIN',
  ETHEREUM = 'ETHEREUM',
  POLYGON = 'POLYGON',
  ARBITRUM = 'ARBITRUM',
  OPTIMISM = 'OPTIMISM',
  BASE = 'BASE',
  SOLANA = 'SOLANA',
  AVALANCHE = 'AVALANCHE',
  BSC = 'BSC',
  TRON = 'TRON',
}

export enum BrokerProvider {
  // Stock Brokers
  INTERACTIVE_BROKERS = 'INTERACTIVE_BROKERS',
  DEGIRO = 'DEGIRO',
  TRADING212 = 'TRADING212',
  ETORO = 'ETORO',
  REVOLUT = 'REVOLUT',
  SAXO = 'SAXO',
  SWISSQUOTE = 'SWISSQUOTE',
  // Crypto Exchanges
  BINANCE = 'BINANCE',
  KRAKEN = 'KRAKEN',
  COINBASE = 'COINBASE',
  BITSTAMP = 'BITSTAMP',
  BITFINEX = 'BITFINEX',
  OKX = 'OKX',
  BYBIT = 'BYBIT',
  // Banks
  WISE = 'WISE',
  N26 = 'N26',
  // Manual
  MANUAL = 'MANUAL',
}

// ============================================
// API TYPES
// ============================================

export interface Asset {
  id: string;
  type: AssetType;
  symbol: string;
  name: string;
  quantity: number;
  currentPrice: number;
  value: number;
  costBasis?: number;
  gainLoss?: number;
  gainLossPercent?: number;
  currency: string;
  source?: string;
}

export interface PortfolioSummary {
  totalValue: number;
  totalGainLoss: number;
  totalGainLossPercent: number;
  currency: string;
  breakdown: AssetBreakdown;
  assets: Asset[];
}

export interface AssetBreakdown {
  byType: Record<AssetType, number>;
  bySource: Record<string, number>;
  byCurrency: Record<string, number>;
}

export interface NetWorthHistory {
  date: string;
  totalValue: number;
  breakdown: Record<AssetType, number>;
}

// ============================================
// INTEGRATION TYPES
// ============================================

export interface BrokerCredentials {
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  refreshToken?: string;
  passphrase?: string;
  accountId?: string;
}

export interface SyncResult {
  success: boolean;
  provider: BrokerProvider;
  itemsSynced: number;
  errors?: string[];
  holdings?: Asset[];
}

// ============================================
// MARKET DATA
// ============================================

export interface PriceData {
  symbol: string;
  price: number;
  change24h?: number;
  changePercent24h?: number;
  volume24h?: number;
  marketCap?: number;
  lastUpdated: Date;
}

export interface HistoricalPrice {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

// ============================================
// UTILITIES
// ============================================

export const formatCurrency = (
  value: number,
  currency: string = 'USD',
  locale: string = 'en-US'
): string => {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
};

export const formatPercent = (value: number, locale: string = 'en-US'): string => {
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
};

export const formatNumber = (
  value: number,
  decimals: number = 2,
  locale: string = 'en-US'
): string => {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
};

export const groupBy = <T>(array: T[], key: keyof T): Record<string, T[]> => {
  return array.reduce((result, item) => {
    const groupKey = String(item[key]);
    if (!result[groupKey]) {
      result[groupKey] = [];
    }
    result[groupKey].push(item);
    return result;
  }, {} as Record<string, T[]>);
};
