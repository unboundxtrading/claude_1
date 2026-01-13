import { Asset, AssetType, CryptoNetwork } from '@networth/shared';

/**
 * EVM Wallet Tracker
 *
 * Tracks balances on EVM-compatible chains:
 * - Ethereum Mainnet
 * - Polygon
 * - Arbitrum
 * - Optimism
 * - Base
 * - Avalanche C-Chain
 * - BSC
 */

interface TokenBalance {
  contractAddress: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: string;
  balanceFormatted: number;
  priceUSD?: number;
  valueUSD?: number;
}

interface NetworkConfig {
  name: string;
  chainId: number;
  rpcUrl: string;
  explorerApi: string;
  explorerApiKey?: string;
  nativeCurrency: {
    symbol: string;
    name: string;
    decimals: number;
  };
}

const NETWORKS: Record<CryptoNetwork, NetworkConfig | null> = {
  [CryptoNetwork.ETHEREUM]: {
    name: 'Ethereum',
    chainId: 1,
    rpcUrl: 'https://eth.llamarpc.com',
    explorerApi: 'https://api.etherscan.io/api',
    nativeCurrency: { symbol: 'ETH', name: 'Ethereum', decimals: 18 },
  },
  [CryptoNetwork.POLYGON]: {
    name: 'Polygon',
    chainId: 137,
    rpcUrl: 'https://polygon.llamarpc.com',
    explorerApi: 'https://api.polygonscan.com/api',
    nativeCurrency: { symbol: 'MATIC', name: 'Polygon', decimals: 18 },
  },
  [CryptoNetwork.ARBITRUM]: {
    name: 'Arbitrum',
    chainId: 42161,
    rpcUrl: 'https://arbitrum.llamarpc.com',
    explorerApi: 'https://api.arbiscan.io/api',
    nativeCurrency: { symbol: 'ETH', name: 'Ethereum', decimals: 18 },
  },
  [CryptoNetwork.OPTIMISM]: {
    name: 'Optimism',
    chainId: 10,
    rpcUrl: 'https://optimism.llamarpc.com',
    explorerApi: 'https://api-optimistic.etherscan.io/api',
    nativeCurrency: { symbol: 'ETH', name: 'Ethereum', decimals: 18 },
  },
  [CryptoNetwork.BASE]: {
    name: 'Base',
    chainId: 8453,
    rpcUrl: 'https://base.llamarpc.com',
    explorerApi: 'https://api.basescan.org/api',
    nativeCurrency: { symbol: 'ETH', name: 'Ethereum', decimals: 18 },
  },
  [CryptoNetwork.AVALANCHE]: {
    name: 'Avalanche',
    chainId: 43114,
    rpcUrl: 'https://avalanche.public-rpc.com',
    explorerApi: 'https://api.snowtrace.io/api',
    nativeCurrency: { symbol: 'AVAX', name: 'Avalanche', decimals: 18 },
  },
  [CryptoNetwork.BSC]: {
    name: 'BSC',
    chainId: 56,
    rpcUrl: 'https://bsc-dataseed.binance.org',
    explorerApi: 'https://api.bscscan.com/api',
    nativeCurrency: { symbol: 'BNB', name: 'BNB', decimals: 18 },
  },
  // Non-EVM networks
  [CryptoNetwork.BITCOIN]: null,
  [CryptoNetwork.SOLANA]: null,
  [CryptoNetwork.TRON]: null,
};

// Common stablecoins (by contract address on each chain)
const STABLECOIN_ADDRESSES: Record<string, Set<string>> = {
  // Ethereum
  '1': new Set([
    '0xdac17f958d2ee523a2206206994597c13d831ec7', // USDT
    '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', // USDC
    '0x6b175474e89094c44da98b954eedeac495271d0f', // DAI
  ]),
  // Polygon
  '137': new Set([
    '0xc2132d05d31c914a87c6611c10748aeb04b58e8f', // USDT
    '0x2791bca1f2de4661ed88a30c99a7a9449aa84174', // USDC
    '0x8f3cf7ad23cd3cadbd9735aff958023239c6a063', // DAI
  ]),
  // Arbitrum
  '42161': new Set([
    '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9', // USDT
    '0xaf88d065e77c8cc2239327c5edb3a432268e5831', // USDC
    '0xda10009cbd5d07dd0cecc66161fc93d7c9000da1', // DAI
  ]),
};

export class EVMWalletTracker {
  private apiKeys: Partial<Record<CryptoNetwork, string>> = {};

  constructor(apiKeys?: Partial<Record<CryptoNetwork, string>>) {
    this.apiKeys = apiKeys || {};
  }

  /**
   * Set API key for a specific network
   */
  setApiKey(network: CryptoNetwork, apiKey: string): void {
    this.apiKeys[network] = apiKey;
  }

  /**
   * Get native token balance (ETH, MATIC, etc.)
   */
  async getNativeBalance(
    address: string,
    network: CryptoNetwork
  ): Promise<{ balance: number; symbol: string }> {
    const config = NETWORKS[network];
    if (!config) {
      throw new Error(`Network ${network} is not an EVM chain`);
    }

    const apiKey = this.apiKeys[network] || '';
    const url = `${config.explorerApi}?module=account&action=balance&address=${address}&tag=latest&apikey=${apiKey}`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== '1') {
      throw new Error(`Failed to fetch balance: ${data.message}`);
    }

    const balanceWei = BigInt(data.result);
    const balance = Number(balanceWei) / Math.pow(10, config.nativeCurrency.decimals);

    return {
      balance,
      symbol: config.nativeCurrency.symbol,
    };
  }

  /**
   * Get ERC20 token balances
   */
  async getTokenBalances(
    address: string,
    network: CryptoNetwork
  ): Promise<TokenBalance[]> {
    const config = NETWORKS[network];
    if (!config) {
      throw new Error(`Network ${network} is not an EVM chain`);
    }

    const apiKey = this.apiKeys[network] || '';
    const url = `${config.explorerApi}?module=account&action=tokentx&address=${address}&page=1&offset=1000&sort=desc&apikey=${apiKey}`;

    const response = await fetch(url);
    const data = await response.json();

    if (data.status !== '1' || !data.result) {
      return [];
    }

    // Get unique tokens from transaction history
    const tokenMap = new Map<string, TokenBalance>();

    for (const tx of data.result) {
      const contractAddress = tx.contractAddress.toLowerCase();

      if (!tokenMap.has(contractAddress)) {
        tokenMap.set(contractAddress, {
          contractAddress,
          symbol: tx.tokenSymbol,
          name: tx.tokenName,
          decimals: parseInt(tx.tokenDecimal),
          balance: '0',
          balanceFormatted: 0,
        });
      }
    }

    // Fetch current balance for each token
    const tokens = Array.from(tokenMap.values());
    await Promise.all(
      tokens.map(async (token) => {
        try {
          const balanceUrl = `${config.explorerApi}?module=account&action=tokenbalance&contractaddress=${token.contractAddress}&address=${address}&tag=latest&apikey=${apiKey}`;
          const balanceResponse = await fetch(balanceUrl);
          const balanceData = await balanceResponse.json();

          if (balanceData.status === '1') {
            token.balance = balanceData.result;
            token.balanceFormatted =
              Number(BigInt(balanceData.result)) / Math.pow(10, token.decimals);
          }
        } catch (err) {
          console.warn(`Failed to fetch balance for ${token.symbol}:`, err);
        }
      })
    );

    // Filter out zero balances
    return tokens.filter((t) => t.balanceFormatted > 0);
  }

  /**
   * Get all balances for an address on a network
   */
  async getWalletBalances(
    address: string,
    network: CryptoNetwork
  ): Promise<Asset[]> {
    const config = NETWORKS[network];
    if (!config) {
      throw new Error(`Network ${network} is not an EVM chain`);
    }

    const assets: Asset[] = [];

    // Get native balance
    const nativeBalance = await this.getNativeBalance(address, network);
    if (nativeBalance.balance > 0) {
      assets.push({
        symbol: nativeBalance.symbol,
        name: config.nativeCurrency.name,
        quantity: nativeBalance.balance,
        assetType: AssetType.CRYPTO,
        source: `WALLET:${network}`,
        currency: 'USD',
        metadata: {
          network,
          address,
          isNative: true,
        },
      });
    }

    // Get token balances
    const tokens = await this.getTokenBalances(address, network);
    const stablecoins = STABLECOIN_ADDRESSES[config.chainId.toString()] || new Set();

    for (const token of tokens) {
      const isStablecoin = stablecoins.has(token.contractAddress.toLowerCase());

      assets.push({
        symbol: token.symbol,
        name: token.name,
        quantity: token.balanceFormatted,
        assetType: isStablecoin ? AssetType.STABLECOIN : AssetType.CRYPTO,
        source: `WALLET:${network}`,
        currency: 'USD',
        metadata: {
          network,
          address,
          contractAddress: token.contractAddress,
          decimals: token.decimals,
        },
      });
    }

    return assets;
  }

  /**
   * Get balances across multiple networks
   */
  async getMultiChainBalances(
    address: string,
    networks: CryptoNetwork[] = [
      CryptoNetwork.ETHEREUM,
      CryptoNetwork.POLYGON,
      CryptoNetwork.ARBITRUM,
    ]
  ): Promise<Asset[]> {
    const allAssets: Asset[] = [];

    await Promise.all(
      networks.map(async (network) => {
        try {
          const assets = await this.getWalletBalances(address, network);
          allAssets.push(...assets);
        } catch (err) {
          console.warn(`Failed to fetch balances for ${network}:`, err);
        }
      })
    );

    return allAssets;
  }
}

/**
 * Supported EVM networks
 */
export function getSupportedEVMNetworks(): CryptoNetwork[] {
  return Object.entries(NETWORKS)
    .filter(([, config]) => config !== null)
    .map(([network]) => network as CryptoNetwork);
}
