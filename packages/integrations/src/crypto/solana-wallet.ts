import { Asset, AssetType, CryptoNetwork } from '@networth/shared';

/**
 * Solana Wallet Tracker
 *
 * Tracks SOL and SPL token balances using public RPC endpoints.
 */

const SOLANA_RPC_URL = 'https://api.mainnet-beta.solana.com';
const HELIUS_RPC_URL = 'https://mainnet.helius-rpc.com'; // Better rate limits with API key

// Known SPL token mints
const TOKEN_INFO: Record<string, { symbol: string; name: string; decimals: number; isStablecoin?: boolean }> = {
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v': { symbol: 'USDC', name: 'USD Coin', decimals: 6, isStablecoin: true },
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB': { symbol: 'USDT', name: 'Tether USD', decimals: 6, isStablecoin: true },
  'So11111111111111111111111111111111111111112': { symbol: 'wSOL', name: 'Wrapped SOL', decimals: 9 },
  '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs': { symbol: 'ETH', name: 'Ethereum (Wormhole)', decimals: 8 },
  'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So': { symbol: 'mSOL', name: 'Marinade Staked SOL', decimals: 9 },
  '7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj': { symbol: 'stSOL', name: 'Lido Staked SOL', decimals: 9 },
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263': { symbol: 'BONK', name: 'Bonk', decimals: 5 },
  'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN': { symbol: 'JUP', name: 'Jupiter', decimals: 6 },
  'rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof': { symbol: 'RENDER', name: 'Render Token', decimals: 8 },
  'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3': { symbol: 'PYTH', name: 'Pyth Network', decimals: 6 },
  'hntyVP6YFm1Hg25TN9WGLqM12b8TQmcknKrdu1oxWux': { symbol: 'HNT', name: 'Helium', decimals: 8 },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': { symbol: 'RAY', name: 'Raydium', decimals: 6 },
  'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE': { symbol: 'ORCA', name: 'Orca', decimals: 6 },
  'MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey': { symbol: 'MNDE', name: 'Marinade', decimals: 9 },
  'WENWENvqqNya429ubCdR81ZmD69brwQaaBYY6p3LCpk': { symbol: 'WEN', name: 'Wen', decimals: 5 },
  'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL': { symbol: 'JTO', name: 'Jito', decimals: 9 },
};

interface SolanaRpcResponse<T> {
  jsonrpc: string;
  id: number;
  result: T;
  error?: { code: number; message: string };
}

interface TokenAccountInfo {
  pubkey: string;
  account: {
    data: {
      parsed: {
        info: {
          mint: string;
          tokenAmount: {
            amount: string;
            decimals: number;
            uiAmount: number;
          };
        };
      };
    };
  };
}

export class SolanaWalletTracker {
  private rpcUrl: string;
  private apiKey?: string;

  constructor(apiKey?: string) {
    this.apiKey = apiKey;
    this.rpcUrl = apiKey ? `${HELIUS_RPC_URL}/?api-key=${apiKey}` : SOLANA_RPC_URL;
  }

  /**
   * Make RPC request to Solana
   */
  private async rpcRequest<T>(method: string, params: any[]): Promise<T> {
    const response = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method,
        params,
      }),
    });

    const data: SolanaRpcResponse<T> = await response.json();

    if (data.error) {
      throw new Error(`Solana RPC Error: ${data.error.message}`);
    }

    return data.result;
  }

  /**
   * Get SOL balance
   */
  async getSolBalance(address: string): Promise<number> {
    const result = await this.rpcRequest<{ value: number }>('getBalance', [address]);
    return result.value / 1e9; // Convert lamports to SOL
  }

  /**
   * Get all SPL token balances
   */
  async getTokenBalances(address: string): Promise<TokenAccountInfo[]> {
    const result = await this.rpcRequest<{ value: TokenAccountInfo[] }>(
      'getTokenAccountsByOwner',
      [
        address,
        { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
        { encoding: 'jsonParsed' },
      ]
    );

    return result.value || [];
  }

  /**
   * Get all wallet balances (SOL + tokens)
   */
  async getWalletBalances(address: string): Promise<Asset[]> {
    const assets: Asset[] = [];

    // Get SOL balance
    const solBalance = await this.getSolBalance(address);
    if (solBalance > 0) {
      assets.push({
        symbol: 'SOL',
        name: 'Solana',
        quantity: solBalance,
        assetType: AssetType.CRYPTO,
        source: `WALLET:${CryptoNetwork.SOLANA}`,
        currency: 'USD',
        metadata: {
          network: CryptoNetwork.SOLANA,
          address,
          isNative: true,
        },
      });
    }

    // Get token balances
    const tokenAccounts = await this.getTokenBalances(address);

    for (const account of tokenAccounts) {
      const { mint, tokenAmount } = account.account.data.parsed.info;

      if (tokenAmount.uiAmount === 0) continue;

      const tokenInfo = TOKEN_INFO[mint];
      const symbol = tokenInfo?.symbol || mint.slice(0, 6);
      const name = tokenInfo?.name || `Unknown Token (${mint.slice(0, 8)}...)`;
      const isStablecoin = tokenInfo?.isStablecoin || false;

      assets.push({
        symbol,
        name,
        quantity: tokenAmount.uiAmount,
        assetType: isStablecoin ? AssetType.STABLECOIN : AssetType.CRYPTO,
        source: `WALLET:${CryptoNetwork.SOLANA}`,
        currency: 'USD',
        metadata: {
          network: CryptoNetwork.SOLANA,
          address,
          mint,
          decimals: tokenAmount.decimals,
        },
      });
    }

    return assets;
  }

  /**
   * Get staked SOL (native staking)
   */
  async getStakedSol(address: string): Promise<Asset[]> {
    const assets: Asset[] = [];

    try {
      // Get stake accounts owned by this address
      const result = await this.rpcRequest<{ value: any[] }>('getProgramAccounts', [
        'Stake11111111111111111111111111111111111111',
        {
          encoding: 'jsonParsed',
          filters: [
            {
              memcmp: {
                offset: 12, // Authorized staker offset
                bytes: address,
              },
            },
          ],
        },
      ]);

      for (const stakeAccount of result.value || []) {
        const info = stakeAccount.account.data.parsed?.info;
        if (!info?.stake?.delegation) continue;

        const lamports = parseInt(info.stake.delegation.stake);
        const solAmount = lamports / 1e9;

        if (solAmount > 0) {
          assets.push({
            symbol: 'SOL-STAKED',
            name: 'Staked SOL',
            quantity: solAmount,
            assetType: AssetType.CRYPTO,
            source: `WALLET:${CryptoNetwork.SOLANA}`,
            currency: 'USD',
            metadata: {
              network: CryptoNetwork.SOLANA,
              address,
              stakeAccount: stakeAccount.pubkey,
              validator: info.stake.delegation.voter,
              isStaked: true,
            },
          });
        }
      }
    } catch (err) {
      console.warn('Failed to fetch staked SOL:', err);
    }

    return assets;
  }

  /**
   * Get complete wallet state including staked assets
   */
  async getFullWalletState(address: string): Promise<Asset[]> {
    const [balances, staked] = await Promise.all([
      this.getWalletBalances(address),
      this.getStakedSol(address),
    ]);

    return [...balances, ...staked];
  }

  /**
   * Validate Solana address format
   */
  static isValidAddress(address: string): boolean {
    // Solana addresses are base58-encoded 32-byte public keys
    const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
    return base58Regex.test(address);
  }
}
