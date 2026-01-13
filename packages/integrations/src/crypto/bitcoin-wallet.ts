import { Asset, AssetType, BrokerProvider, SyncResult } from '@networth/shared';
import { BaseProvider } from '../base/provider';
import axios from 'axios';

interface BTCBalance {
  address: string;
  confirmed: number;
  unconfirmed: number;
}

export class BitcoinWalletProvider extends BaseProvider {
  readonly provider = BrokerProvider.MANUAL;
  readonly name = 'Bitcoin Wallet (Self-Custody)';
  readonly supportsTrade = false;

  private addresses: string[] = [];
  private network: 'mainnet' | 'testnet' = 'mainnet';

  constructor(addresses: string[], network: 'mainnet' | 'testnet' = 'mainnet') {
    super();
    this.addresses = addresses;
    this.network = network;
  }

  async testConnection(): Promise<boolean> {
    try {
      // Test with first address
      if (this.addresses.length === 0) return false;
      await this.getAddressBalance(this.addresses[0]);
      return true;
    } catch {
      return false;
    }
  }

  async syncHoldings(): Promise<SyncResult> {
    try {
      const balances = await Promise.all(
        this.addresses.map(async (address) => {
          const balance = await this.getAddressBalance(address);
          return { address, ...balance };
        })
      );

      const totalBTC = balances.reduce(
        (sum, b) => sum + (b.confirmed + b.unconfirmed) / 100000000,
        0
      );

      const holdings: Asset[] = [
        {
          id: 'btc-self-custody',
          type: AssetType.CRYPTO,
          symbol: 'BTC',
          name: 'Bitcoin',
          quantity: totalBTC,
          currentPrice: 0, // Filled by price service
          value: 0,
          currency: 'USD',
          source: 'Self-Custody',
        },
      ];

      return {
        success: true,
        provider: this.provider,
        itemsSynced: 1,
        holdings,
      };
    } catch (error: any) {
      return {
        success: false,
        provider: this.provider,
        itemsSynced: 0,
        errors: [error.message || 'Failed to sync Bitcoin wallet'],
      };
    }
  }

  private async getAddressBalance(address: string): Promise<{ confirmed: number; unconfirmed: number }> {
    // Using Blockstream API (free, no auth required)
    const baseUrl =
      this.network === 'mainnet'
        ? 'https://blockstream.info/api'
        : 'https://blockstream.info/testnet/api';

    const response = await axios.get(`${baseUrl}/address/${address}`);
    const data = response.data;

    return {
      confirmed: data.chain_stats.funded_txo_sum - data.chain_stats.spent_txo_sum,
      unconfirmed: data.mempool_stats.funded_txo_sum - data.mempool_stats.spent_txo_sum,
    };
  }

  async getTransactionHistory(address: string): Promise<any[]> {
    const baseUrl =
      this.network === 'mainnet'
        ? 'https://blockstream.info/api'
        : 'https://blockstream.info/testnet/api';

    const response = await axios.get(`${baseUrl}/address/${address}/txs`);
    return response.data;
  }
}
