'use client';

import { useState } from 'react';
import { ArrowUpDown, TrendingUp, TrendingDown } from 'lucide-react';
import { Asset } from '@/lib/api';
import { formatCurrency, formatCurrencyPrecise, formatPercent, formatNumber, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

interface AssetTableProps {
  assets: Asset[];
}

type SortKey = 'symbol' | 'value' | 'gainLossPercent' | 'type';
type SortDirection = 'asc' | 'desc';

const ASSET_TYPE_COLORS: Record<string, string> = {
  STOCK: 'bg-blue-500/20 text-blue-400',
  ETF: 'bg-green-500/20 text-green-400',
  CRYPTO: 'bg-orange-500/20 text-orange-400',
  STABLECOIN: 'bg-emerald-500/20 text-emerald-400',
  CASH: 'bg-gray-500/20 text-gray-400',
  PRIVATE_EQUITY: 'bg-purple-500/20 text-purple-400',
  BOND: 'bg-cyan-500/20 text-cyan-400',
};

export function AssetTable({ assets }: AssetTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('value');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDirection('desc');
    }
  };

  const sortedAssets = [...assets].sort((a, b) => {
    let aVal: string | number;
    let bVal: string | number;

    switch (sortKey) {
      case 'symbol':
        aVal = a.symbol;
        bVal = b.symbol;
        break;
      case 'value':
        aVal = a.value;
        bVal = b.value;
        break;
      case 'gainLossPercent':
        aVal = a.gainLossPercent ?? 0;
        bVal = b.gainLossPercent ?? 0;
        break;
      case 'type':
        aVal = a.type;
        bVal = b.type;
        break;
      default:
        return 0;
    }

    if (typeof aVal === 'string') {
      return sortDirection === 'asc'
        ? aVal.localeCompare(bVal as string)
        : (bVal as string).localeCompare(aVal);
    }

    return sortDirection === 'asc' ? aVal - (bVal as number) : (bVal as number) - aVal;
  });

  if (assets.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        No holdings yet. Add your first asset or connect a broker.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-3 px-4 text-sm font-medium text-muted-foreground">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 hover:bg-transparent"
                onClick={() => handleSort('symbol')}
              >
                Asset
                <ArrowUpDown className="ml-2 h-4 w-4" />
              </Button>
            </th>
            <th className="text-left py-3 px-4 text-sm font-medium text-muted-foreground">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 hover:bg-transparent"
                onClick={() => handleSort('type')}
              >
                Type
                <ArrowUpDown className="ml-2 h-4 w-4" />
              </Button>
            </th>
            <th className="text-right py-3 px-4 text-sm font-medium text-muted-foreground">
              Quantity
            </th>
            <th className="text-right py-3 px-4 text-sm font-medium text-muted-foreground">
              Price
            </th>
            <th className="text-right py-3 px-4 text-sm font-medium text-muted-foreground">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 hover:bg-transparent"
                onClick={() => handleSort('value')}
              >
                Value
                <ArrowUpDown className="ml-2 h-4 w-4" />
              </Button>
            </th>
            <th className="text-right py-3 px-4 text-sm font-medium text-muted-foreground">
              <Button
                variant="ghost"
                size="sm"
                className="h-auto p-0 hover:bg-transparent"
                onClick={() => handleSort('gainLossPercent')}
              >
                Gain/Loss
                <ArrowUpDown className="ml-2 h-4 w-4" />
              </Button>
            </th>
            <th className="text-left py-3 px-4 text-sm font-medium text-muted-foreground">
              Source
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedAssets.map((asset) => {
            const isPositive = (asset.gainLoss ?? 0) >= 0;

            return (
              <tr
                key={asset.id}
                className="border-b border-border/50 hover:bg-muted/50 transition-colors"
              >
                <td className="py-4 px-4">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center text-xs font-bold text-primary">
                      {asset.symbol.slice(0, 2)}
                    </div>
                    <div>
                      <div className="font-medium">{asset.symbol}</div>
                      <div className="text-sm text-muted-foreground">{asset.name}</div>
                    </div>
                  </div>
                </td>
                <td className="py-4 px-4">
                  <span
                    className={cn(
                      'px-2 py-1 rounded-full text-xs font-medium',
                      ASSET_TYPE_COLORS[asset.type] || 'bg-gray-500/20 text-gray-400'
                    )}
                  >
                    {asset.type}
                  </span>
                </td>
                <td className="py-4 px-4 text-right font-mono">
                  {formatNumber(asset.quantity, asset.type === 'CRYPTO' ? 8 : 2)}
                </td>
                <td className="py-4 px-4 text-right font-mono">
                  {formatCurrencyPrecise(asset.currentPrice)}
                </td>
                <td className="py-4 px-4 text-right font-medium">
                  {formatCurrency(asset.value)}
                </td>
                <td className="py-4 px-4 text-right">
                  {asset.gainLoss !== undefined ? (
                    <div className="flex items-center justify-end gap-1">
                      {isPositive ? (
                        <TrendingUp className="w-4 h-4 text-green-500" />
                      ) : (
                        <TrendingDown className="w-4 h-4 text-red-500" />
                      )}
                      <span
                        className={cn(
                          'font-medium',
                          isPositive ? 'text-green-500' : 'text-red-500'
                        )}
                      >
                        {formatPercent(asset.gainLossPercent ?? 0)}
                      </span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">-</span>
                  )}
                </td>
                <td className="py-4 px-4 text-sm text-muted-foreground">
                  {asset.source || '-'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
