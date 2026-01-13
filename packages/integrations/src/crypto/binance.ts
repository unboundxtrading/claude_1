import {
  Asset,
  AssetType,
  BrokerCredentials,
  BrokerProvider,
  SyncResult,
} from '@networth/shared';
import {
  BaseProvider,
  ITradeProvider,
  TradeOrder,
  TradeResult,
  Order,
} from '../base/provider';
import axios, { AxiosInstance } from 'axios';
import CryptoJS from 'crypto-js';

const STABLECOINS = ['USDT', 'USDC', 'BUSD', 'TUSD', 'DAI', 'FDUSD'];

export class BinanceProvider extends BaseProvider implements ITradeProvider {
  readonly provider = BrokerProvider.BINANCE;
  readonly name = 'Binance';
  readonly supportsTrade = true as const;

  private client: AxiosInstance;
  private baseUrl = 'https://api.binance.com';

  constructor() {
    super();
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 10000,
    });
  }

  private sign(queryString: string): string {
    if (!this.credentials?.apiSecret) {
      throw new Error('API secret not configured');
    }
    return CryptoJS.HmacSHA256(queryString, this.credentials.apiSecret).toString();
  }

  private getHeaders(): Record<string, string> {
    if (!this.credentials?.apiKey) {
      throw new Error('API key not configured');
    }
    return {
      'X-MBX-APIKEY': this.credentials.apiKey,
    };
  }

  async testConnection(): Promise<boolean> {
    try {
      const timestamp = Date.now();
      const queryString = `timestamp=${timestamp}`;
      const signature = this.sign(queryString);

      await this.client.get('/api/v3/account', {
        headers: this.getHeaders(),
        params: { timestamp, signature },
      });
      return true;
    } catch (error) {
      console.error('Binance connection test failed:', error);
      return false;
    }
  }

  async syncHoldings(): Promise<SyncResult> {
    try {
      const timestamp = Date.now();
      const queryString = `timestamp=${timestamp}`;
      const signature = this.sign(queryString);

      const response = await this.client.get('/api/v3/account', {
        headers: this.getHeaders(),
        params: { timestamp, signature },
      });

      const balances = response.data.balances.filter(
        (b: { free: string; locked: string }) =>
          parseFloat(b.free) > 0 || parseFloat(b.locked) > 0
      );

      const holdings: Asset[] = balances.map(
        (b: { asset: string; free: string; locked: string }) => {
          const quantity = parseFloat(b.free) + parseFloat(b.locked);
          const isStable = STABLECOINS.includes(b.asset);

          return {
            id: `binance-${b.asset}`,
            type: isStable ? AssetType.STABLECOIN : AssetType.CRYPTO,
            symbol: b.asset,
            name: b.asset,
            quantity,
            currentPrice: 0, // Will be filled by price service
            value: 0,
            currency: 'USD',
            source: 'Binance',
          };
        }
      );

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
        errors: [error.message || 'Failed to sync Binance holdings'],
      };
    }
  }

  async placeOrder(order: TradeOrder): Promise<TradeResult> {
    try {
      const timestamp = Date.now();
      const params: Record<string, string | number> = {
        symbol: order.symbol,
        side: order.side.toUpperCase(),
        type: order.type.toUpperCase(),
        quantity: order.quantity,
        timestamp,
      };

      if (order.type === 'limit' && order.price) {
        params.price = order.price;
        params.timeInForce = 'GTC';
      }

      const queryString = Object.entries(params)
        .map(([k, v]) => `${k}=${v}`)
        .join('&');
      const signature = this.sign(queryString);

      const response = await this.client.post('/api/v3/order', null, {
        headers: this.getHeaders(),
        params: { ...params, signature },
      });

      return {
        success: true,
        orderId: response.data.orderId.toString(),
        filledQuantity: parseFloat(response.data.executedQty),
        filledPrice: parseFloat(response.data.price) || undefined,
      };
    } catch (error: any) {
      return {
        success: false,
        message: error.response?.data?.msg || error.message,
      };
    }
  }

  async cancelOrder(orderId: string): Promise<boolean> {
    try {
      const timestamp = Date.now();
      const queryString = `orderId=${orderId}&timestamp=${timestamp}`;
      const signature = this.sign(queryString);

      await this.client.delete('/api/v3/order', {
        headers: this.getHeaders(),
        params: { orderId, timestamp, signature },
      });
      return true;
    } catch {
      return false;
    }
  }

  async getOpenOrders(): Promise<Order[]> {
    try {
      const timestamp = Date.now();
      const queryString = `timestamp=${timestamp}`;
      const signature = this.sign(queryString);

      const response = await this.client.get('/api/v3/openOrders', {
        headers: this.getHeaders(),
        params: { timestamp, signature },
      });

      return response.data.map((o: any) => ({
        id: o.orderId.toString(),
        symbol: o.symbol,
        side: o.side.toLowerCase(),
        type: o.type.toLowerCase(),
        quantity: parseFloat(o.origQty),
        price: parseFloat(o.price) || undefined,
        filledQuantity: parseFloat(o.executedQty),
        status: 'open',
        createdAt: new Date(o.time),
        updatedAt: new Date(o.updateTime),
      }));
    } catch {
      return [];
    }
  }

  async getOrderHistory(limit: number = 50): Promise<Order[]> {
    try {
      const timestamp = Date.now();
      const queryString = `limit=${limit}&timestamp=${timestamp}`;
      const signature = this.sign(queryString);

      const response = await this.client.get('/api/v3/allOrders', {
        headers: this.getHeaders(),
        params: { limit, timestamp, signature },
      });

      return response.data.map((o: any) => ({
        id: o.orderId.toString(),
        symbol: o.symbol,
        side: o.side.toLowerCase(),
        type: o.type.toLowerCase(),
        quantity: parseFloat(o.origQty),
        price: parseFloat(o.price) || undefined,
        filledQuantity: parseFloat(o.executedQty),
        status: this.mapOrderStatus(o.status),
        createdAt: new Date(o.time),
        updatedAt: new Date(o.updateTime),
      }));
    } catch {
      return [];
    }
  }

  private mapOrderStatus(status: string): Order['status'] {
    switch (status) {
      case 'FILLED':
        return 'filled';
      case 'CANCELED':
      case 'EXPIRED':
        return 'cancelled';
      case 'REJECTED':
        return 'rejected';
      default:
        return 'open';
    }
  }
}
