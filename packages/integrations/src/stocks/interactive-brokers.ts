import {
  Asset,
  AssetType,
  BrokerCredentials,
  BrokerProvider,
  SyncResult,
} from '@networth/shared';
import { BaseProvider } from '../base/provider';
import axios, { AxiosInstance } from 'axios';

/**
 * Interactive Brokers integration via Client Portal API
 *
 * Note: IB Client Portal API requires:
 * 1. Running the IB Gateway locally
 * 2. Authentication via web interface
 * 3. Session management
 *
 * For production, consider using IB Web API with OAuth
 */
export class InteractiveBrokersProvider extends BaseProvider {
  readonly provider = BrokerProvider.INTERACTIVE_BROKERS;
  readonly name = 'Interactive Brokers';
  readonly supportsTrade = false; // Enable when implementing trading

  private client: AxiosInstance;
  private gatewayUrl: string;
  private accountId?: string;

  constructor(gatewayUrl: string = 'https://localhost:5000') {
    super();
    this.gatewayUrl = gatewayUrl;
    this.client = axios.create({
      baseURL: this.gatewayUrl,
      timeout: 30000,
      httpsAgent: new (require('https').Agent)({
        rejectUnauthorized: false, // Required for self-signed cert
      }),
    });
  }

  async connect(credentials: BrokerCredentials): Promise<boolean> {
    this.accountId = credentials.accountId;
    return this.testConnection();
  }

  async testConnection(): Promise<boolean> {
    try {
      const response = await this.client.get('/v1/api/iserver/auth/status');
      return response.data.authenticated === true;
    } catch (error) {
      console.error('IB connection test failed:', error);
      return false;
    }
  }

  async syncHoldings(): Promise<SyncResult> {
    try {
      if (!this.accountId) {
        // Get accounts first
        const accountsResponse = await this.client.get('/v1/api/portfolio/accounts');
        this.accountId = accountsResponse.data[0]?.accountId;
      }

      if (!this.accountId) {
        return {
          success: false,
          provider: this.provider,
          itemsSynced: 0,
          errors: ['No account found'],
        };
      }

      // Get portfolio positions
      const positionsResponse = await this.client.get(
        `/v1/api/portfolio/${this.accountId}/positions/0`
      );

      const positions = positionsResponse.data;
      const holdings: Asset[] = positions.map((p: any) => ({
        id: `ib-${p.conid}`,
        type: this.mapAssetClass(p.assetClass),
        symbol: p.contractDesc || p.ticker,
        name: p.name || p.contractDesc,
        quantity: p.position,
        currentPrice: p.mktPrice,
        value: p.mktValue,
        costBasis: p.avgCost * p.position,
        gainLoss: p.unrealizedPnl,
        gainLossPercent: p.unrealizedPnlPercent,
        currency: p.currency,
        source: 'Interactive Brokers',
      }));

      // Get cash balances
      const ledgerResponse = await this.client.get(
        `/v1/api/portfolio/${this.accountId}/ledger`
      );

      const ledger = ledgerResponse.data;
      Object.entries(ledger).forEach(([currency, data]: [string, any]) => {
        if (data.cashbalance && data.cashbalance !== 0) {
          holdings.push({
            id: `ib-cash-${currency}`,
            type: AssetType.CASH,
            symbol: currency,
            name: `Cash (${currency})`,
            quantity: data.cashbalance,
            currentPrice: 1,
            value: data.cashbalance,
            currency,
            source: 'Interactive Brokers',
          });
        }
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
        errors: [error.message || 'Failed to sync IB holdings'],
      };
    }
  }

  private mapAssetClass(assetClass: string): AssetType {
    const mapping: Record<string, AssetType> = {
      STK: AssetType.STOCK,
      ETF: AssetType.ETF,
      BOND: AssetType.BOND,
      CASH: AssetType.CASH,
      OPT: AssetType.OTHER,
      FUT: AssetType.OTHER,
      FOP: AssetType.OTHER,
      WAR: AssetType.OTHER,
      CRYPTO: AssetType.CRYPTO,
    };
    return mapping[assetClass] || AssetType.OTHER;
  }

  async getAccountSummary(): Promise<any> {
    if (!this.accountId) return null;

    const response = await this.client.get(
      `/v1/api/portfolio/${this.accountId}/summary`
    );
    return response.data;
  }
}
