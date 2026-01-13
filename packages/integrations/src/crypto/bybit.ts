import crypto from 'crypto';
import { BaseProvider, ITradeProvider, TradeOrder, TradeResult, Order } from '../base/provider';
import { Asset, BrokerCredentials, SyncResult, BrokerProvider, AssetType } from '@networth/shared';

const BYBIT_API_URL = 'https://api.bybit.com';
const RECV_WINDOW = 5000;

interface BybitBalance {
  coin: string;
  walletBalance: string;
  availableToWithdraw: string;
  usdValue: string;
}

interface BybitPosition {
  symbol: string;
  size: string;
  side: string;
  avgPrice: string;
  unrealisedPnl: string;
}

export class BybitProvider extends BaseProvider implements ITradeProvider {
  readonly provider = BrokerProvider.BYBIT;
  readonly name = 'Bybit';
  readonly supportsTrade = true as const;

  private apiKey: string = '';
  private apiSecret: string = '';

  private generateSignature(params: Record<string, any>, timestamp: number): string {
    const paramStr = Object.keys(params)
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join('&');

    const signStr = `${timestamp}${this.apiKey}${RECV_WINDOW}${paramStr}`;

    return crypto
      .createHmac('sha256', this.apiSecret)
      .update(signStr)
      .digest('hex');
  }

  private async request<T>(
    endpoint: string,
    method: 'GET' | 'POST' = 'GET',
    params: Record<string, any> = {}
  ): Promise<T> {
    const timestamp = Date.now();
    const signature = this.generateSignature(params, timestamp);

    const headers: Record<string, string> = {
      'X-BAPI-API-KEY': this.apiKey,
      'X-BAPI-SIGN': signature,
      'X-BAPI-SIGN-TYPE': '2',
      'X-BAPI-TIMESTAMP': timestamp.toString(),
      'X-BAPI-RECV-WINDOW': RECV_WINDOW.toString(),
      'Content-Type': 'application/json',
    };

    let url = `${BYBIT_API_URL}${endpoint}`;
    const options: RequestInit = { method, headers };

    if (method === 'GET' && Object.keys(params).length > 0) {
      const queryString = new URLSearchParams(params).toString();
      url = `${url}?${queryString}`;
    } else if (method === 'POST') {
      options.body = JSON.stringify(params);
    }

    const response = await fetch(url, options);
    const data = await response.json();

    if (data.retCode !== 0) {
      throw new Error(`Bybit API Error: ${data.retMsg}`);
    }

    return data.result;
  }

  async connect(credentials: BrokerCredentials): Promise<boolean> {
    this.apiKey = credentials.apiKey || '';
    this.apiSecret = credentials.apiSecret || '';
    return super.connect(credentials);
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.request('/v5/account/wallet-balance', 'GET', {
        accountType: 'UNIFIED',
      });
      return true;
    } catch (error) {
      console.error('Bybit connection test failed:', error);
      return false;
    }
  }

  async syncHoldings(): Promise<SyncResult> {
    const assets: Asset[] = [];
    const errors: string[] = [];

    try {
      // Get unified account balance (spot + derivatives)
      const balanceResult = await this.request<{ list: Array<{ coin: BybitBalance[] }> }>(
        '/v5/account/wallet-balance',
        'GET',
        { accountType: 'UNIFIED' }
      );

      for (const account of balanceResult.list || []) {
        for (const balance of account.coin || []) {
          const walletBalance = parseFloat(balance.walletBalance);
          if (walletBalance > 0) {
            const isStablecoin = ['USDT', 'USDC', 'DAI', 'BUSD'].includes(balance.coin);
            assets.push({
              symbol: balance.coin,
              name: balance.coin,
              quantity: walletBalance,
              assetType: isStablecoin ? AssetType.STABLECOIN : AssetType.CRYPTO,
              source: this.provider,
              valueUSD: parseFloat(balance.usdValue) || undefined,
            });
          }
        }
      }

      // Get open positions (derivatives)
      try {
        const positionsResult = await this.request<{ list: BybitPosition[] }>(
          '/v5/position/list',
          'GET',
          { category: 'linear', settleCoin: 'USDT' }
        );

        for (const position of positionsResult.list || []) {
          const size = parseFloat(position.size);
          if (size !== 0) {
            assets.push({
              symbol: `${position.symbol}-PERP`,
              name: `${position.symbol} Perpetual`,
              quantity: position.side === 'Buy' ? size : -size,
              assetType: AssetType.CRYPTO,
              source: this.provider,
              costBasis: parseFloat(position.avgPrice),
              metadata: {
                type: 'perpetual',
                unrealisedPnl: parseFloat(position.unrealisedPnl),
              },
            });
          }
        }
      } catch (posErr) {
        // Positions might not be available for all account types
        console.warn('Could not fetch Bybit positions:', posErr);
      }
    } catch (error) {
      errors.push(`Failed to sync Bybit holdings: ${error}`);
    }

    return {
      success: errors.length === 0,
      assets,
      errors: errors.length > 0 ? errors : undefined,
      syncedAt: new Date(),
    };
  }

  async getBalance(): Promise<Asset[]> {
    const result = await this.syncHoldings();
    return result.assets;
  }

  async placeOrder(order: TradeOrder): Promise<TradeResult> {
    try {
      const params: Record<string, any> = {
        category: 'spot',
        symbol: order.symbol,
        side: order.side === 'buy' ? 'Buy' : 'Sell',
        orderType: order.type === 'market' ? 'Market' : 'Limit',
        qty: order.quantity.toString(),
      };

      if (order.type === 'limit' && order.price) {
        params.price = order.price.toString();
      }

      const result = await this.request<{ orderId: string }>(
        '/v5/order/create',
        'POST',
        params
      );

      return {
        success: true,
        orderId: result.orderId,
        message: 'Order placed successfully',
      };
    } catch (error) {
      return {
        success: false,
        message: `Order failed: ${error}`,
      };
    }
  }

  async cancelOrder(orderId: string): Promise<boolean> {
    try {
      await this.request('/v5/order/cancel', 'POST', {
        category: 'spot',
        orderId,
      });
      return true;
    } catch {
      return false;
    }
  }

  async getOpenOrders(): Promise<Order[]> {
    const result = await this.request<{ list: any[] }>('/v5/order/realtime', 'GET', {
      category: 'spot',
    });

    return (result.list || []).map((o) => ({
      id: o.orderId,
      symbol: o.symbol,
      side: o.side.toLowerCase() as 'buy' | 'sell',
      type: o.orderType.toLowerCase(),
      quantity: parseFloat(o.qty),
      price: o.price ? parseFloat(o.price) : undefined,
      filledQuantity: parseFloat(o.cumExecQty || '0'),
      status: this.mapOrderStatus(o.orderStatus),
      createdAt: new Date(parseInt(o.createdTime)),
      updatedAt: new Date(parseInt(o.updatedTime)),
    }));
  }

  async getOrderHistory(limit: number = 50): Promise<Order[]> {
    const result = await this.request<{ list: any[] }>('/v5/order/history', 'GET', {
      category: 'spot',
      limit,
    });

    return (result.list || []).map((o) => ({
      id: o.orderId,
      symbol: o.symbol,
      side: o.side.toLowerCase() as 'buy' | 'sell',
      type: o.orderType.toLowerCase(),
      quantity: parseFloat(o.qty),
      price: o.price ? parseFloat(o.price) : undefined,
      filledQuantity: parseFloat(o.cumExecQty || '0'),
      status: this.mapOrderStatus(o.orderStatus),
      createdAt: new Date(parseInt(o.createdTime)),
      updatedAt: new Date(parseInt(o.updatedTime)),
    }));
  }

  private mapOrderStatus(status: string): Order['status'] {
    switch (status) {
      case 'New':
      case 'PartiallyFilled':
        return 'open';
      case 'Filled':
        return 'filled';
      case 'Cancelled':
      case 'PartiallyFilledCanceled':
        return 'cancelled';
      case 'Rejected':
        return 'rejected';
      default:
        return 'open';
    }
  }
}
