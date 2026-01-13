import { BrokerProvider } from '@networth/shared';
import { IIntegrationProvider } from './base/provider';
import { BinanceProvider } from './crypto/binance';
import { KrakenProvider } from './crypto/kraken';
import { BybitProvider } from './crypto/bybit';
import { InteractiveBrokersProvider } from './stocks/interactive-brokers';
import { SwissquoteProvider } from './stocks/swissquote';
import { PrivateBankProvider } from './manual/private-bank';

type ProviderConstructor = new (...args: any[]) => IIntegrationProvider;

interface ProviderRegistration {
  constructor: ProviderConstructor;
  supportsTrade: boolean;
  category: 'crypto_exchange' | 'stock_broker' | 'bank' | 'wallet' | 'manual';
  description: string;
}

const PROVIDER_REGISTRY: Partial<Record<BrokerProvider, ProviderRegistration>> = {
  // Crypto Exchanges
  [BrokerProvider.BINANCE]: {
    constructor: BinanceProvider,
    supportsTrade: true,
    category: 'crypto_exchange',
    description: 'Binance cryptocurrency exchange',
  },
  [BrokerProvider.KRAKEN]: {
    constructor: KrakenProvider,
    supportsTrade: true,
    category: 'crypto_exchange',
    description: 'Kraken cryptocurrency exchange',
  },
  [BrokerProvider.BYBIT]: {
    constructor: BybitProvider,
    supportsTrade: true,
    category: 'crypto_exchange',
    description: 'Bybit cryptocurrency exchange (spot + derivatives)',
  },

  // Stock Brokers
  [BrokerProvider.INTERACTIVE_BROKERS]: {
    constructor: InteractiveBrokersProvider,
    supportsTrade: false,
    category: 'stock_broker',
    description: 'Interactive Brokers via Client Portal API',
  },
  [BrokerProvider.SWISSQUOTE]: {
    constructor: SwissquoteProvider,
    supportsTrade: false,
    category: 'stock_broker',
    description: 'Swissquote (CSV import)',
  },

  // Manual Import
  [BrokerProvider.MANUAL]: {
    constructor: PrivateBankProvider,
    supportsTrade: false,
    category: 'manual',
    description: 'Manual import for private banks without API',
  },
};

export class ProviderRegistry {
  private static instance: ProviderRegistry;
  private activeProviders: Map<string, IIntegrationProvider> = new Map();

  private constructor() {}

  static getInstance(): ProviderRegistry {
    if (!ProviderRegistry.instance) {
      ProviderRegistry.instance = new ProviderRegistry();
    }
    return ProviderRegistry.instance;
  }

  /**
   * Get list of all supported providers
   */
  getSupportedProviders(): Array<{
    provider: BrokerProvider;
    supportsTrade: boolean;
    category: string;
    description: string;
  }> {
    return Object.entries(PROVIDER_REGISTRY).map(([key, reg]) => ({
      provider: key as BrokerProvider,
      supportsTrade: reg!.supportsTrade,
      category: reg!.category,
      description: reg!.description,
    }));
  }

  /**
   * Create a new provider instance
   */
  createProvider(type: BrokerProvider, ...args: any[]): IIntegrationProvider | null {
    const registration = PROVIDER_REGISTRY[type];
    if (!registration) {
      console.warn(`Provider ${type} not registered`);
      return null;
    }
    return new registration.constructor(...args);
  }

  /**
   * Get or create a provider instance for a specific connection
   */
  getProvider(connectionId: string, type: BrokerProvider): IIntegrationProvider | null {
    const key = `${connectionId}-${type}`;

    if (this.activeProviders.has(key)) {
      return this.activeProviders.get(key)!;
    }

    const provider = this.createProvider(type);
    if (provider) {
      this.activeProviders.set(key, provider);
    }
    return provider;
  }

  /**
   * Disconnect and remove a provider
   */
  async removeProvider(connectionId: string, type: BrokerProvider): Promise<void> {
    const key = `${connectionId}-${type}`;
    const provider = this.activeProviders.get(key);

    if (provider) {
      await provider.disconnect();
      this.activeProviders.delete(key);
    }
  }

  /**
   * Check if a provider type is supported
   */
  isSupported(type: BrokerProvider): boolean {
    return type in PROVIDER_REGISTRY;
  }
}

export const providerRegistry = ProviderRegistry.getInstance();
