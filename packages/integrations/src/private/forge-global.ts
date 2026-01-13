import { AssetType } from '@networth/shared';

/**
 * Forge Global Integration for Private Company Valuations
 *
 * Forge Global (forgeGlobal.com) provides secondary market pricing
 * for pre-IPO companies. This integration fetches indicative prices
 * when available.
 */

export interface ForgeCompanyPrice {
  companyName: string;
  ticker?: string;
  lastPrice: number;
  priceDate: Date;
  bidPrice?: number;
  askPrice?: number;
  currency: string;
  source: 'forge_global';
  marketCap?: number;
  lastRoundValuation?: number;
}

export interface StartupInvestment {
  companyName: string;
  investmentDate: Date;
  investmentType: 'SAFE' | 'EQUITY' | 'CONVERTIBLE_NOTE' | 'WARRANT' | 'OTHER';
  amountInvested: number;
  currency: string;
  sharesOwned?: number;
  ownershipPercent?: number;
  vestingSchedule?: string;
  notes?: string;

  // Valuation tracking
  lastKnownValuation?: number;
  valuationDate?: Date;
  valuationSource?: 'forge_global' | 'last_round' | 'cost_basis' | 'manual';

  // For cost basis fallback
  usesCostBasis: boolean;
}

export interface StartupValuationResult {
  companyName: string;
  currentValue: number;
  valuationMethod: 'forge_global' | 'last_round' | 'cost_basis';
  confidence: 'high' | 'medium' | 'low';
  pricePerShare?: number;
  totalShares?: number;
  forgeData?: ForgeCompanyPrice;
  notes?: string;
}

// Known companies on Forge Global (partial list)
const FORGE_COMPANY_TICKERS: Record<string, string> = {
  'spacex': 'SPACEX',
  'stripe': 'STRIPE',
  'databricks': 'DATABR',
  'canva': 'CANVA',
  'discord': 'DISCRD',
  'instacart': 'ICART',
  'plaid': 'PLAID',
  'figma': 'FIGMA',
  'notion': 'NOTION',
  'airtable': 'AIRTBL',
  'scale ai': 'SCALE',
  'anthropic': 'ANTHR',
  'openai': 'OPENAI',
  'anduril': 'ANDRL',
  'rippling': 'RIPPL',
  'ramp': 'RAMP',
  'brex': 'BREX',
  'klarna': 'KLARNA',
  'checkout.com': 'CHKOUT',
  'revolut': 'REVLT',
};

export class ForgeGlobalService {
  private apiKey?: string;
  private cache: Map<string, { data: ForgeCompanyPrice; timestamp: number }> = new Map();
  private cacheTTL = 24 * 60 * 60 * 1000; // 24 hours

  constructor(apiKey?: string) {
    this.apiKey = apiKey;
  }

  /**
   * Check if a company is likely traded on Forge Global
   */
  isForgeCompany(companyName: string): boolean {
    const normalized = companyName.toLowerCase().trim();
    return normalized in FORGE_COMPANY_TICKERS;
  }

  /**
   * Get Forge Global ticker for a company
   */
  getForgeTicker(companyName: string): string | null {
    const normalized = companyName.toLowerCase().trim();
    return FORGE_COMPANY_TICKERS[normalized] || null;
  }

  /**
   * Fetch current price from Forge Global
   * Note: Actual API requires partnership/subscription
   */
  async getPrice(companyName: string): Promise<ForgeCompanyPrice | null> {
    const ticker = this.getForgeTicker(companyName);
    if (!ticker) {
      return null;
    }

    // Check cache
    const cached = this.cache.get(ticker);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.data;
    }

    try {
      // Forge Global API endpoint (requires authentication)
      // This is a placeholder - actual implementation needs API partnership
      if (!this.apiKey) {
        console.warn('Forge Global API key not configured');
        return null;
      }

      const response = await fetch(
        `https://api.forgeglobal.com/v1/companies/${ticker}/price`,
        {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Accept': 'application/json',
          },
        }
      );

      if (!response.ok) {
        return null;
      }

      const data = await response.json();

      const priceData: ForgeCompanyPrice = {
        companyName,
        ticker,
        lastPrice: data.lastPrice,
        priceDate: new Date(data.priceDate),
        bidPrice: data.bidPrice,
        askPrice: data.askPrice,
        currency: 'USD',
        source: 'forge_global',
        marketCap: data.marketCap,
        lastRoundValuation: data.lastRoundValuation,
      };

      // Cache result
      this.cache.set(ticker, { data: priceData, timestamp: Date.now() });

      return priceData;
    } catch (error) {
      console.error(`Failed to fetch Forge Global price for ${companyName}:`, error);
      return null;
    }
  }

  /**
   * Value a startup investment
   * Priority: Forge Global > Last Round Valuation > Cost Basis
   */
  async valueInvestment(investment: StartupInvestment): Promise<StartupValuationResult> {
    // Try Forge Global first
    const forgePrice = await this.getPrice(investment.companyName);

    if (forgePrice && investment.sharesOwned) {
      return {
        companyName: investment.companyName,
        currentValue: forgePrice.lastPrice * investment.sharesOwned,
        valuationMethod: 'forge_global',
        confidence: 'high',
        pricePerShare: forgePrice.lastPrice,
        totalShares: investment.sharesOwned,
        forgeData: forgePrice,
      };
    }

    // Try last known valuation with ownership percent
    if (investment.lastKnownValuation && investment.ownershipPercent) {
      return {
        companyName: investment.companyName,
        currentValue: investment.lastKnownValuation * (investment.ownershipPercent / 100),
        valuationMethod: 'last_round',
        confidence: 'medium',
        notes: `Based on ${investment.valuationSource || 'last round'} valuation from ${investment.valuationDate?.toLocaleDateString() || 'unknown date'}`,
      };
    }

    // Fallback to cost basis
    return {
      companyName: investment.companyName,
      currentValue: investment.amountInvested,
      valuationMethod: 'cost_basis',
      confidence: 'low',
      notes: 'Valued at cost basis - no market price available',
    };
  }

  /**
   * Value multiple investments
   */
  async valuePortfolio(investments: StartupInvestment[]): Promise<{
    totalValue: number;
    valuations: StartupValuationResult[];
    byConfidence: {
      high: number;
      medium: number;
      low: number;
    };
  }> {
    const valuations = await Promise.all(
      investments.map((inv) => this.valueInvestment(inv))
    );

    const byConfidence = { high: 0, medium: 0, low: 0 };
    let totalValue = 0;

    for (const val of valuations) {
      totalValue += val.currentValue;
      byConfidence[val.confidence] += val.currentValue;
    }

    return {
      totalValue,
      valuations,
      byConfidence,
    };
  }
}

/**
 * Create startup holding for portfolio
 */
export function createStartupHolding(
  investment: StartupInvestment,
  valuation: StartupValuationResult
) {
  return {
    symbol: investment.companyName.toUpperCase().replace(/\s+/g, '_').slice(0, 10),
    name: investment.companyName,
    quantity: investment.sharesOwned || 1, // Use 1 for SAFE/notes
    assetType: AssetType.PRIVATE_EQUITY,
    source: 'STARTUP',
    costBasis: investment.amountInvested / (investment.sharesOwned || 1),
    currency: investment.currency,
    valueOverride: valuation.currentValue,
    metadata: {
      investmentType: investment.investmentType,
      investmentDate: investment.investmentDate.toISOString(),
      valuationMethod: valuation.valuationMethod,
      confidence: valuation.confidence,
      ownershipPercent: investment.ownershipPercent,
      lastKnownValuation: investment.lastKnownValuation,
      forgeData: valuation.forgeData,
      notes: investment.notes,
    },
  };
}
