import axios from 'axios';
import { Asset, AssetType, PriceData, HistoricalPrice } from '@networth/shared';

interface CoinGeckoPrice {
  [id: string]: {
    usd: number;
    usd_24h_change?: number;
    usd_24h_vol?: number;
    usd_market_cap?: number;
  };
}

// Map common symbols to CoinGecko IDs
const COINGECKO_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  BNB: 'binancecoin',
  XRP: 'ripple',
  ADA: 'cardano',
  SOL: 'solana',
  DOT: 'polkadot',
  DOGE: 'dogecoin',
  AVAX: 'avalanche-2',
  MATIC: 'matic-network',
  LINK: 'chainlink',
  UNI: 'uniswap',
  ATOM: 'cosmos',
  LTC: 'litecoin',
  USDT: 'tether',
  USDC: 'usd-coin',
  DAI: 'dai',
  BUSD: 'binance-usd',
};

export class PriceService {
  private cryptoCache: Map<string, { price: PriceData; timestamp: number }> = new Map();
  private stockCache: Map<string, { price: PriceData; timestamp: number }> = new Map();
  private cacheTTL = 60000; // 1 minute

  /**
   * Fetch prices for multiple assets and enrich them with current values
   */
  async enrichAssets(assets: Asset[]): Promise<Asset[]> {
    const cryptoAssets = assets.filter(
      (a) => a.type === AssetType.CRYPTO || a.type === AssetType.STABLECOIN
    );
    const stockAssets = assets.filter(
      (a) => a.type === AssetType.STOCK || a.type === AssetType.ETF
    );

    // Fetch crypto prices
    if (cryptoAssets.length > 0) {
      const symbols = [...new Set(cryptoAssets.map((a) => a.symbol))];
      const cryptoPrices = await this.getCryptoPrices(symbols);

      cryptoAssets.forEach((asset) => {
        const priceData = cryptoPrices.get(asset.symbol);
        if (priceData) {
          asset.currentPrice = priceData.price;
          asset.value = asset.quantity * priceData.price;
        } else if (asset.type === AssetType.STABLECOIN) {
          // Assume 1:1 for stablecoins
          asset.currentPrice = 1;
          asset.value = asset.quantity;
        }
      });
    }

    // Fetch stock prices
    if (stockAssets.length > 0) {
      const symbols = [...new Set(stockAssets.map((a) => a.symbol))];
      const stockPrices = await this.getStockPrices(symbols);

      stockAssets.forEach((asset) => {
        const priceData = stockPrices.get(asset.symbol);
        if (priceData) {
          asset.currentPrice = priceData.price;
          asset.value = asset.quantity * priceData.price;
        }
      });
    }

    // Calculate gain/loss where cost basis exists
    assets.forEach((asset) => {
      if (asset.costBasis !== undefined && asset.costBasis > 0) {
        asset.gainLoss = asset.value - asset.costBasis;
        asset.gainLossPercent = ((asset.value - asset.costBasis) / asset.costBasis) * 100;
      }
    });

    return assets;
  }

  /**
   * Get cryptocurrency prices from CoinGecko
   */
  async getCryptoPrices(symbols: string[]): Promise<Map<string, PriceData>> {
    const result = new Map<string, PriceData>();
    const now = Date.now();

    // Check cache first
    const uncachedSymbols: string[] = [];
    symbols.forEach((symbol) => {
      const cached = this.cryptoCache.get(symbol);
      if (cached && now - cached.timestamp < this.cacheTTL) {
        result.set(symbol, cached.price);
      } else {
        uncachedSymbols.push(symbol);
      }
    });

    if (uncachedSymbols.length === 0) return result;

    try {
      const ids = uncachedSymbols
        .map((s) => COINGECKO_IDS[s.toUpperCase()])
        .filter(Boolean);

      if (ids.length === 0) return result;

      const response = await axios.get<CoinGeckoPrice>(
        'https://api.coingecko.com/api/v3/simple/price',
        {
          params: {
            ids: ids.join(','),
            vs_currencies: 'usd',
            include_24hr_change: true,
            include_24hr_vol: true,
            include_market_cap: true,
          },
          timeout: 10000,
        }
      );

      // Map back to symbols
      uncachedSymbols.forEach((symbol) => {
        const geckoId = COINGECKO_IDS[symbol.toUpperCase()];
        const data = response.data[geckoId];
        if (data) {
          const priceData: PriceData = {
            symbol,
            price: data.usd,
            change24h: data.usd_24h_change,
            changePercent24h: data.usd_24h_change,
            volume24h: data.usd_24h_vol,
            marketCap: data.usd_market_cap,
            lastUpdated: new Date(),
          };
          result.set(symbol, priceData);
          this.cryptoCache.set(symbol, { price: priceData, timestamp: now });
        }
      });
    } catch (error) {
      console.error('Failed to fetch crypto prices:', error);
    }

    return result;
  }

  /**
   * Get stock prices using Yahoo Finance (via unofficial API)
   */
  async getStockPrices(symbols: string[]): Promise<Map<string, PriceData>> {
    const result = new Map<string, PriceData>();
    const now = Date.now();

    // Check cache first
    const uncachedSymbols: string[] = [];
    symbols.forEach((symbol) => {
      const cached = this.stockCache.get(symbol);
      if (cached && now - cached.timestamp < this.cacheTTL) {
        result.set(symbol, cached.price);
      } else {
        uncachedSymbols.push(symbol);
      }
    });

    if (uncachedSymbols.length === 0) return result;

    try {
      // Using Yahoo Finance v7 API
      const response = await axios.get(
        'https://query1.finance.yahoo.com/v7/finance/quote',
        {
          params: {
            symbols: uncachedSymbols.join(','),
          },
          headers: {
            'User-Agent': 'Mozilla/5.0',
          },
          timeout: 10000,
        }
      );

      const quotes = response.data.quoteResponse?.result || [];
      quotes.forEach((quote: any) => {
        const priceData: PriceData = {
          symbol: quote.symbol,
          price: quote.regularMarketPrice,
          change24h: quote.regularMarketChange,
          changePercent24h: quote.regularMarketChangePercent,
          volume24h: quote.regularMarketVolume,
          marketCap: quote.marketCap,
          lastUpdated: new Date(),
        };
        result.set(quote.symbol, priceData);
        this.stockCache.set(quote.symbol, { price: priceData, timestamp: now });
      });
    } catch (error) {
      console.error('Failed to fetch stock prices:', error);
    }

    return result;
  }

  /**
   * Get historical prices for a crypto asset
   */
  async getCryptoHistory(
    symbol: string,
    days: number = 30
  ): Promise<HistoricalPrice[]> {
    try {
      const geckoId = COINGECKO_IDS[symbol.toUpperCase()];
      if (!geckoId) return [];

      const response = await axios.get(
        `https://api.coingecko.com/api/v3/coins/${geckoId}/ohlc`,
        {
          params: { vs_currency: 'usd', days },
          timeout: 10000,
        }
      );

      return response.data.map((candle: number[]) => ({
        date: new Date(candle[0]).toISOString().split('T')[0],
        open: candle[1],
        high: candle[2],
        low: candle[3],
        close: candle[4],
      }));
    } catch (error) {
      console.error('Failed to fetch crypto history:', error);
      return [];
    }
  }

  /**
   * Get exchange rates for currency conversion
   */
  async getExchangeRates(
    baseCurrency: string = 'USD'
  ): Promise<Record<string, number>> {
    try {
      // Using exchangerate-api.com free tier
      const response = await axios.get(
        `https://api.exchangerate-api.com/v4/latest/${baseCurrency}`,
        { timeout: 10000 }
      );
      return response.data.rates;
    } catch (error) {
      console.error('Failed to fetch exchange rates:', error);
      return { [baseCurrency]: 1 };
    }
  }
}

export const priceService = new PriceService();
