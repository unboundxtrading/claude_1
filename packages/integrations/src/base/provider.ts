import { Asset, BrokerCredentials, SyncResult, BrokerProvider } from '@networth/shared';

export interface IIntegrationProvider {
  readonly provider: BrokerProvider;
  readonly name: string;
  readonly supportsTrade: boolean;

  connect(credentials: BrokerCredentials): Promise<boolean>;
  disconnect(): Promise<void>;
  testConnection(): Promise<boolean>;
  syncHoldings(): Promise<SyncResult>;
  getBalance?(): Promise<Asset[]>;
}

export interface ITradeProvider extends IIntegrationProvider {
  supportsTrade: true;
  placeOrder(order: TradeOrder): Promise<TradeResult>;
  cancelOrder(orderId: string): Promise<boolean>;
  getOpenOrders(): Promise<Order[]>;
  getOrderHistory(limit?: number): Promise<Order[]>;
}

export interface TradeOrder {
  symbol: string;
  side: 'buy' | 'sell';
  type: 'market' | 'limit' | 'stop';
  quantity: number;
  price?: number;
  stopPrice?: number;
}

export interface TradeResult {
  success: boolean;
  orderId?: string;
  message?: string;
  filledQuantity?: number;
  filledPrice?: number;
}

export interface Order {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  type: string;
  quantity: number;
  price?: number;
  filledQuantity: number;
  status: 'open' | 'filled' | 'cancelled' | 'rejected';
  createdAt: Date;
  updatedAt: Date;
}

export abstract class BaseProvider implements IIntegrationProvider {
  abstract readonly provider: BrokerProvider;
  abstract readonly name: string;
  abstract readonly supportsTrade: boolean;

  protected credentials?: BrokerCredentials;
  protected connected: boolean = false;

  async connect(credentials: BrokerCredentials): Promise<boolean> {
    this.credentials = credentials;
    const success = await this.testConnection();
    this.connected = success;
    return success;
  }

  async disconnect(): Promise<void> {
    this.credentials = undefined;
    this.connected = false;
  }

  abstract testConnection(): Promise<boolean>;
  abstract syncHoldings(): Promise<SyncResult>;
}
