import { BaseProvider } from '../base/provider';
import { Asset, BrokerCredentials, SyncResult, BrokerProvider, AssetType } from '@networth/shared';

/**
 * Manual Import Provider for Private Banks
 *
 * Supports manual data entry and CSV/Excel import for banks without APIs.
 * Common private banks: Julius Baer, Lombard Odier, Pictet, EFG, etc.
 */

export interface ManualHolding {
  symbol: string;
  name: string;
  quantity: number;
  assetType: AssetType;
  currency: string;
  currentPrice?: number;
  costBasis?: number;
  isin?: string;
  notes?: string;
}

export interface ManualCashBalance {
  currency: string;
  amount: number;
}

export interface ManualBankStatement {
  bankName: string;
  accountNumber?: string;
  statementDate: Date;
  holdings: ManualHolding[];
  cashBalances: ManualCashBalance[];
  totalValueReported?: number;
  currency?: string;
}

export class PrivateBankProvider extends BaseProvider {
  readonly provider = BrokerProvider.MANUAL;
  readonly name = 'Private Bank (Manual)';
  readonly supportsTrade = false;

  private bankName: string = '';
  private lastStatement?: ManualBankStatement;

  async connect(credentials: BrokerCredentials): Promise<boolean> {
    this.bankName = credentials.bankName || 'Private Bank';
    return super.connect(credentials);
  }

  async testConnection(): Promise<boolean> {
    // Manual provider is always "connected"
    return true;
  }

  async syncHoldings(): Promise<SyncResult> {
    if (!this.lastStatement) {
      return {
        success: true,
        assets: [],
        errors: ['No statement imported. Use importStatement() first.'],
        syncedAt: new Date(),
      };
    }

    const assets = this.statementToAssets(this.lastStatement);

    return {
      success: true,
      assets,
      syncedAt: new Date(),
    };
  }

  /**
   * Import a manual statement
   */
  importStatement(statement: ManualBankStatement): Asset[] {
    this.lastStatement = statement;
    return this.statementToAssets(statement);
  }

  /**
   * Convert statement to assets
   */
  private statementToAssets(statement: ManualBankStatement): Asset[] {
    const assets: Asset[] = [];
    const source = `${this.provider}:${statement.bankName}`;

    // Add holdings
    for (const holding of statement.holdings) {
      assets.push({
        symbol: holding.symbol,
        name: holding.name,
        quantity: holding.quantity,
        assetType: holding.assetType,
        source,
        currency: holding.currency,
        costBasis: holding.costBasis,
        metadata: {
          isin: holding.isin,
          currentPrice: holding.currentPrice,
          notes: holding.notes,
          bankName: statement.bankName,
          statementDate: statement.statementDate.toISOString(),
        },
      });
    }

    // Add cash balances
    for (const cash of statement.cashBalances) {
      assets.push({
        symbol: cash.currency,
        name: `${cash.currency} Cash (${statement.bankName})`,
        quantity: cash.amount,
        assetType: AssetType.CASH,
        source,
        currency: cash.currency,
      });
    }

    return assets;
  }

  /**
   * Parse generic CSV format for private bank statements
   * Expected columns: Type, Symbol/ISIN, Name, Quantity, Currency, Price, Value, Cost
   */
  parseGenericCSV(csvContent: string, bankName: string): ManualBankStatement {
    const holdings: ManualHolding[] = [];
    const cashBalances: ManualCashBalance[] = [];
    const lines = csvContent.split('\n');

    // Try to detect delimiter
    const delimiter = csvContent.includes(';') ? ';' : ',';

    // Skip header
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      const columns = this.parseCSVLine(line, delimiter);
      if (columns.length < 4) continue;

      const [type, symbolOrIsin, name, qtyStr, currency, priceStr, , costStr] = columns;

      const quantity = this.parseNumber(qtyStr);
      if (quantity === 0) continue;

      const price = this.parseNumber(priceStr);
      const costBasis = costStr ? this.parseNumber(costStr) / quantity : undefined;

      // Determine if it's cash or holding
      if (type?.toLowerCase().includes('cash') || type?.toLowerCase().includes('liquidity')) {
        cashBalances.push({
          currency: currency || symbolOrIsin,
          amount: quantity,
        });
      } else {
        holdings.push({
          symbol: symbolOrIsin,
          name: name || symbolOrIsin,
          quantity,
          assetType: this.detectAssetType(type, name),
          currency: currency || 'USD',
          currentPrice: price || undefined,
          costBasis,
          isin: symbolOrIsin?.length === 12 ? symbolOrIsin : undefined,
        });
      }
    }

    return {
      bankName,
      statementDate: new Date(),
      holdings,
      cashBalances,
    };
  }

  /**
   * Parse Excel-style bank statement (simplified JSON input)
   */
  parseJSONStatement(jsonData: any, bankName: string): ManualBankStatement {
    return {
      bankName,
      accountNumber: jsonData.accountNumber,
      statementDate: new Date(jsonData.date || Date.now()),
      holdings: (jsonData.holdings || []).map((h: any) => ({
        symbol: h.symbol || h.isin,
        name: h.name,
        quantity: h.quantity,
        assetType: this.detectAssetType(h.type, h.name),
        currency: h.currency || 'USD',
        currentPrice: h.price,
        costBasis: h.costBasis,
        isin: h.isin,
        notes: h.notes,
      })),
      cashBalances: (jsonData.cash || []).map((c: any) => ({
        currency: c.currency,
        amount: c.amount,
      })),
      totalValueReported: jsonData.totalValue,
      currency: jsonData.baseCurrency,
    };
  }

  private parseCSVLine(line: string, delimiter: string = ','): string[] {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;

    for (const char of line) {
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === delimiter && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    result.push(current.trim());

    return result;
  }

  private parseNumber(str: string): number {
    if (!str) return 0;
    // Handle European number format (1.234,56) and US format (1,234.56)
    const cleaned = str.replace(/[^\d.,-]/g, '');

    // If has both . and , figure out which is decimal
    if (cleaned.includes('.') && cleaned.includes(',')) {
      const lastDot = cleaned.lastIndexOf('.');
      const lastComma = cleaned.lastIndexOf(',');

      if (lastComma > lastDot) {
        // European: 1.234,56
        return parseFloat(cleaned.replace(/\./g, '').replace(',', '.'));
      } else {
        // US: 1,234.56
        return parseFloat(cleaned.replace(/,/g, ''));
      }
    }

    // Only comma - could be decimal or thousands
    if (cleaned.includes(',') && !cleaned.includes('.')) {
      const parts = cleaned.split(',');
      if (parts[parts.length - 1].length <= 2) {
        // Likely European decimal
        return parseFloat(cleaned.replace(',', '.'));
      }
      // Likely US thousands
      return parseFloat(cleaned.replace(/,/g, ''));
    }

    return parseFloat(cleaned) || 0;
  }

  private detectAssetType(type: string = '', name: string = ''): AssetType {
    const combined = `${type} ${name}`.toLowerCase();

    if (combined.includes('etf')) return AssetType.ETF;
    if (combined.includes('bond') || combined.includes('obligation')) return AssetType.BOND;
    if (combined.includes('fund') || combined.includes('fonds')) return AssetType.ETF;
    if (combined.includes('equity') || combined.includes('stock') || combined.includes('share')) {
      return AssetType.STOCK;
    }
    if (combined.includes('crypto') || combined.includes('bitcoin') || combined.includes('ether')) {
      return AssetType.CRYPTO;
    }
    if (combined.includes('real estate') || combined.includes('reit')) {
      return AssetType.REAL_ESTATE;
    }
    if (combined.includes('private') || combined.includes('venture')) {
      return AssetType.PRIVATE_EQUITY;
    }

    return AssetType.STOCK; // Default assumption
  }
}
