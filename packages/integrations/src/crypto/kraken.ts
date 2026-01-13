import {
  Asset,
  AssetType,
  BrokerCredentials,
  BrokerProvider,
  SyncResult,
} from '@networth/shared';
import { BaseProvider, ITradeProvider, TradeOrder, TradeResult, Order } from '../base/provider';
import axios, { AxiosInstance } from 'axios';
import CryptoJS from 'crypto-js';

const STABLECOINS = ['USDT', 'USDC', 'DAI', 'TUSD'];

export class KrakenProvider extends BaseProvider implements ITradeProvider {
  readonly provider = BrokerProvider.KRAKEN;
  readonly name = 'Kraken';
  readonly supportsTrade = true as const;

  private client: AxiosInstance;
  private baseUrl = 'https://api.kraken.com';

  constructor() {
    super();
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 10000,
    });
  }

  private sign(path: string, data: string, nonce: number): string {
    if (!this.credentials?.apiSecret) {
      throw new Error('API secret not configured');
    }

    const hash = CryptoJS.SHA256(nonce + data);
    const hmac = CryptoJS.HmacSHA512(
      CryptoJS.enc.Latin1.parse(path).concat(hash),
      CryptoJS.enc.Base64.parse(this.credentials.apiSecret)
    );
    return CryptoJS.enc.Base64.stringify(hmac);
  }

  private getHeaders(path: string, data: string, nonce: number): Record<string, string> {
    if (!this.credentials?.apiKey) {
      throw new Error('API key not configured');
    }
    return {
      'API-Key': this.credentials.apiKey,
      'API-Sign': this.sign(path, data, nonce),
      'Content-Type': 'application/x-www-form-urlencoded',
    };
  }

  async testConnection(): Promise<boolean> {
    try {
      const nonce = Date.now() * 1000;
      const path = '/0/private/Balance';
      const data = `nonce=${nonce}`;

      await this.client.post(path, data, {
        headers: this.getHeaders(path, data, nonce),
      });
      return true;
    } catch (error) {
      console.error('Kraken connection test failed:', error);
      return false;
    }
  }

  async syncHoldings(): Promise<SyncResult> {
    try {
      const nonce = Date.now() * 1000;
      const path = '/0/private/Balance';
      const data = `nonce=${nonce}`;

      const response = await this.client.post(path, data, {
        headers: this.getHeaders(path, data, nonce),
      });

      if (response.data.error?.length > 0) {
        return {
          success: false,
          provider: this.provider,
          itemsSynced: 0,
          errors: response.data.error,
        };
      }

      const balances = response.data.result;
      const holdings: Asset[] = Object.entries(balances)
        .filter(([, value]) => parseFloat(value as string) > 0)
        .map(([asset, value]) => {
          const cleanSymbol = this.normalizeSymbol(asset);
          const isStable = STABLECOINS.includes(cleanSymbol);

          return {
            id: `kraken-${cleanSymbol}`,
            type: isStable ? AssetType.STABLECOIN : AssetType.CRYPTO,
            symbol: cleanSymbol,
            name: cleanSymbol,
            quantity: parseFloat(value as string),
            currentPrice: 0,
            value: 0,
            currency: 'USD',
            source: 'Kraken',
          };
        });

      return {
        success: true,
        provider: this.provider,
        itemsSynced: holdings.length,
        holdings,
      };
    } catch (error: any) {
      return {
        success: false,
        provider: this.provider,
        itemsSynced: 0,
        errors: [error.message || 'Failed to sync Kraken holdings'],
      };
    }
  }

  private normalizeSymbol(krakenSymbol: string): string {
    // Kraken uses X/Z prefixes for some assets
    const prefixMap: Record<string, string> = {
      XXBT: 'BTC',
      XETH: 'ETH',
      XXRP: 'XRP',
      XXLM: 'XLM',
      ZUSD: 'USD',
      ZEUR: 'EUR',
      ZGBP: 'GBP',
    };
    return prefixMap[krakenSymbol] || krakenSymbol;
  }

  async placeOrder(order: TradeOrder): Promise<TradeResult> {
    try {
      const nonce = Date.now() * 1000;
      const path = '/0/private/AddOrder';

      const params = new URLSearchParams({
        nonce: nonce.toString(),
        pair: order.symbol,
        type: order.side,
        ordertype: order.type,
        volume: order.quantity.toString(),
      });

      if (order.price) {
        params.append('price', order.price.toString());
      }

      const data = params.toString();
      const response = await this.client.post(path, data, {
        headers: this.getHeaders(path, data, nonce),
      });

      if (response.data.error?.length > 0) {
        return { success: false, message: response.data.error.join(', ') };
      }

      return {
        success: true,
        orderId: response.data.result.txid?.[0],
      };
    } catch (error: any) {
      return { success: false, message: error.message };
    }
  }

  async cancelOrder(orderId: string): Promise<boolean> {
    try {
      const nonce = Date.now() * 1000;
      const path = '/0/private/CancelOrder';
      const data = `nonce=${nonce}&txid=${orderId}`;

      const response = await this.client.post(path, data, {
        headers: this.getHeaders(path, data, nonce),
      });

      return response.data.error?.length === 0;
    } catch {
      return false;
    }
  }

  async getOpenOrders(): Promise<Order[]> {
    try {
      const nonce = Date.now() * 1000;
      const path = '/0/private/OpenOrders';
      const data = `nonce=${nonce}`;

      const response = await this.client.post(path, data, {
        headers: this.getHeaders(path, data, nonce),
      });

      if (response.data.error?.length > 0) return [];

      const orders = response.data.result.open || {};
      return Object.entries(orders).map(([id, o]: [string, any]) => ({
        id,
        symbol: o.descr.pair,
        side: o.descr.type as 'buy' | 'sell',
        type: o.descr.ordertype,
        quantity: parseFloat(o.vol),
        price: parseFloat(o.descr.price) || undefined,
        filledQuantity: parseFloat(o.vol_exec),
        status: 'open' as const,
        createdAt: new Date(o.opentm * 1000),
        updatedAt: new Date(o.opentm * 1000),
      }));
    } catch {
      return [];
    }
  }

  async getOrderHistory(_limit: number = 50): Promise<Order[]> {
    // Kraken requires specific implementation for closed orders
    return [];
  }
}
