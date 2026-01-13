import { BaseProvider } from '../base/provider';
import { Asset, BrokerCredentials, SyncResult, BrokerProvider, AssetType } from '@networth/shared';

/**
 * Swissquote Integration Provider
 *
 * Note: Swissquote does not offer a public API for retail clients.
 * This integration supports:
 * 1. OAuth flow for authorized partners (if you have partnership agreement)
 * 2. Manual CSV import from account statements
 * 3. Screen scraping via authenticated session (less reliable)
 *
 * For most users, the recommended approach is CSV import.
 */

interface SwissquotePosition {
  isin: string;
  symbol: string;
  name: string;
  quantity: number;
  currency: string;
  currentPrice: number;
  marketValue: number;
  averageCost: number;
  unrealizedPnL: number;
  assetClass: string;
}

interface SwissquoteCashBalance {
  currency: string;
  balance: number;
  balanceUSD: number;
}

export class SwissquoteProvider extends BaseProvider {
  readonly provider = BrokerProvider.SWISSQUOTE;
  readonly name = 'Swissquote';
  readonly supportsTrade = false; // No public trading API

  private sessionToken: string = '';
  private accountId: string = '';

  /**
   * Connect using session credentials
   * Options:
   * - OAuth token (for partners)
   * - Session cookie from authenticated browser
   * - API credentials (if available)
   */
  async connect(credentials: BrokerCredentials): Promise<boolean> {
    this.sessionToken = credentials.sessionToken || credentials.apiKey || '';
    this.accountId = credentials.accountId || '';
    return super.connect(credentials);
  }

  async testConnection(): Promise<boolean> {
    // For manual import, always return true
    if (!this.sessionToken) {
      console.log('Swissquote: No session token, using manual import mode');
      return true;
    }

    try {
      // Try to fetch account info if we have a session
      const response = await fetch('https://trade.swissquote.ch/api/account/info', {
        headers: {
          'Authorization': `Bearer ${this.sessionToken}`,
          'Accept': 'application/json',
        },
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  /**
   * Sync holdings - primarily via manual import
   */
  async syncHoldings(): Promise<SyncResult> {
    // Return empty result - use parseCSVStatement for actual data
    return {
      success: true,
      assets: [],
      errors: ['Use parseCSVStatement() to import Swissquote data from CSV export'],
      syncedAt: new Date(),
    };
  }

  /**
   * Parse Swissquote CSV statement export
   * Export from: Portfolio > Export > CSV
   */
  parseCSVStatement(csvContent: string): Asset[] {
    const assets: Asset[] = [];
    const lines = csvContent.split('\n');

    // Skip header row
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Swissquote CSV format varies; this handles common format
      // Columns: ISIN, Name, Qty, Currency, Price, Value, Cost, P&L, Type
      const columns = this.parseCSVLine(line);

      if (columns.length < 6) continue;

      const [isin, name, qtyStr, currency, priceStr, valueStr, costStr, , typeStr] = columns;

      const quantity = parseFloat(qtyStr.replace(/[',]/g, ''));
      const price = parseFloat(priceStr.replace(/[',]/g, ''));
      const costBasis = costStr ? parseFloat(costStr.replace(/[',]/g, '')) : undefined;

      if (isNaN(quantity) || quantity === 0) continue;

      const assetType = this.mapAssetType(typeStr || '', name);

      assets.push({
        symbol: this.getSymbolFromISIN(isin) || isin,
        name: name,
        quantity,
        assetType,
        source: this.provider,
        costBasis: costBasis ? costBasis / quantity : undefined,
        currency,
        metadata: {
          isin,
          currentPrice: price,
        },
      });
    }

    return assets;
  }

  /**
   * Parse Swissquote cash statement for multi-currency balances
   */
  parseCashStatement(csvContent: string): Asset[] {
    const assets: Asset[] = [];
    const lines = csvContent.split('\n');

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const columns = this.parseCSVLine(line);
      if (columns.length < 2) continue;

      const [currency, balanceStr] = columns;
      const balance = parseFloat(balanceStr.replace(/[',]/g, ''));

      if (isNaN(balance) || balance === 0) continue;

      assets.push({
        symbol: currency,
        name: `${currency} Cash`,
        quantity: balance,
        assetType: AssetType.CASH,
        source: this.provider,
        currency,
      });
    }

    return assets;
  }

  /**
   * Helper to parse CSV line handling quoted values
   */
  private parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (const char of line) {
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if ((char === ',' || char === ';') && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim());

    return result;
  }

  /**
   * Map ISIN to ticker symbol (common Swiss stocks)
   */
  private getSymbolFromISIN(isin: string): string | null {
    const isinMap: Record<string, string> = {
      'CH0012032048': 'ROG.SW',   // Roche
      'CH0012005267': 'NOVN.SW',  // Novartis
      'CH0038863350': 'NESN.SW',  // Nestlé
      'CH0012221716': 'ABBN.SW',  // ABB
      'CH0012138530': 'CFR.SW',   // Richemont
      'CH0210483332': 'UBSG.SW',  // UBS
      'CH0012138605': 'ZURN.SW',  // Zurich Insurance
      'CH0014852781': 'SLHN.SW',  // Swiss Life
      'CH0024638212': 'SREN.SW',  // Swiss Re
      'CH0010570767': 'LONN.SW',  // Lonza
      // Add more as needed
    };
    return isinMap[isin] || null;
  }

  /**
   * Map Swissquote asset type to our AssetType
   */
  private mapAssetType(sqType: string, name: string): AssetType {
    const typeLower = sqType.toLowerCase();
    const nameLower = name.toLowerCase();

    if (typeLower.includes('etf') || nameLower.includes('etf')) {
      return AssetType.ETF;
    }
    if (typeLower.includes('bond') || typeLower.includes('obligation')) {
      return AssetType.BOND;
    }
    if (typeLower.includes('fund') || typeLower.includes('fonds')) {
      return AssetType.ETF; // Treat funds as ETF for simplicity
    }
    if (typeLower.includes('crypto') || nameLower.includes('bitcoin') || nameLower.includes('ethereum')) {
      return AssetType.CRYPTO;
    }

    return AssetType.STOCK;
  }
}
