'use client';

import { useState, useEffect } from 'react';
import { RefreshCw, TrendingUp, TrendingDown, Wallet, PieChart, BarChart3, Settings } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { NetWorthChart } from './net-worth-chart';
import { AllocationChart } from './allocation-chart';
import { AssetTable } from './asset-table';
import { api, PortfolioSummary, NetWorthHistory } from '@/lib/api';
import { formatCurrency, formatPercent, cn } from '@/lib/utils';

export function Dashboard() {
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [history, setHistory] = useState<NetWorthHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);

      const [portfolioData, historyData] = await Promise.all([
        api.getPortfolioSummary(),
        api.getNetWorthHistory(30),
      ]);

      setPortfolio(portfolioData);
      setHistory(historyData);
    } catch (err: any) {
      setError(err.message || 'Failed to load data');
      // Set demo data for development
      setPortfolio(getDemoPortfolio());
      setHistory(getDemoHistory());
    } finally {
      setLoading(false);
    }
  };

  const handleSync = async () => {
    try {
      setSyncing(true);
      await api.syncAll();
      await fetchData();
    } catch (err: any) {
      setError(err.message || 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const isPositive = (portfolio?.totalGainLoss ?? 0) >= 0;

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold">Net Worth Dashboard</h1>
              <p className="text-sm text-muted-foreground">
                Track your wealth across all platforms
              </p>
            </div>
            <div className="flex items-center gap-4">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSync}
                disabled={syncing}
              >
                <RefreshCw className={cn('w-4 h-4 mr-2', syncing && 'animate-spin')} />
                {syncing ? 'Syncing...' : 'Sync All'}
              </Button>
              <Button variant="ghost" size="icon">
                <Settings className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        {error && (
          <div className="mb-4 p-4 bg-yellow-500/10 border border-yellow-500/20 rounded-lg text-yellow-400 text-sm">
            Note: Using demo data. {error}
          </div>
        )}

        {/* Summary Cards */}
        <div className="grid gap-4 md:grid-cols-4 mb-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Total Net Worth</CardTitle>
              <Wallet className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-3xl font-bold">
                {formatCurrency(portfolio?.totalValue ?? 0)}
              </div>
              <p className={cn(
                'text-xs flex items-center gap-1 mt-1',
                isPositive ? 'text-green-500' : 'text-red-500'
              )}>
                {isPositive ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                {formatPercent(portfolio?.totalGainLossPercent ?? 0)} all time
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Stocks & ETFs</CardTitle>
              <BarChart3 className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatCurrency(
                  (portfolio?.breakdown.byType.STOCK ?? 0) +
                  (portfolio?.breakdown.byType.ETF ?? 0)
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {portfolio?.assets.filter(a => a.type === 'STOCK' || a.type === 'ETF').length ?? 0} positions
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Crypto</CardTitle>
              <svg className="h-4 w-4 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 8h6m-6 4h6m-3-8v16M6 6a6 6 0 1 0 12 0a6 6 0 1 0-12 0" />
              </svg>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatCurrency(
                  (portfolio?.breakdown.byType.CRYPTO ?? 0) +
                  (portfolio?.breakdown.byType.STABLECOIN ?? 0)
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {portfolio?.assets.filter(a => a.type === 'CRYPTO' || a.type === 'STABLECOIN').length ?? 0} assets
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Cash & Stables</CardTitle>
              <PieChart className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {formatCurrency(
                  (portfolio?.breakdown.byType.CASH ?? 0) +
                  (portfolio?.breakdown.byType.STABLECOIN ?? 0)
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Liquid assets
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Charts */}
        <div className="grid gap-4 md:grid-cols-2 mb-8">
          <Card>
            <CardHeader>
              <CardTitle>Net Worth Over Time</CardTitle>
            </CardHeader>
            <CardContent>
              <NetWorthChart data={history} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Asset Allocation</CardTitle>
            </CardHeader>
            <CardContent>
              <AllocationChart breakdown={portfolio?.breakdown.byType ?? {}} />
            </CardContent>
          </Card>
        </div>

        {/* Holdings Table */}
        <Card>
          <CardHeader>
            <CardTitle>Holdings</CardTitle>
          </CardHeader>
          <CardContent>
            <AssetTable assets={portfolio?.assets ?? []} />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}

// Demo data for development
function getDemoPortfolio(): PortfolioSummary {
  return {
    totalValue: 1250000,
    totalGainLoss: 185000,
    totalGainLossPercent: 17.36,
    currency: 'USD',
    breakdown: {
      byType: {
        STOCK: 450000,
        ETF: 280000,
        CRYPTO: 320000,
        STABLECOIN: 85000,
        CASH: 65000,
        PRIVATE_EQUITY: 50000,
      },
      bySource: {
        'Interactive Brokers': 680000,
        'Binance': 320000,
        'Self-Custody': 85000,
        'Manual': 165000,
      },
      byCurrency: {
        USD: 950000,
        EUR: 200000,
        CHF: 100000,
      },
    },
    assets: [
      { id: '1', type: 'STOCK', symbol: 'AAPL', name: 'Apple Inc.', quantity: 150, currentPrice: 185.5, value: 27825, costBasis: 22500, gainLoss: 5325, gainLossPercent: 23.67, currency: 'USD', source: 'Interactive Brokers' },
      { id: '2', type: 'STOCK', symbol: 'MSFT', name: 'Microsoft Corporation', quantity: 100, currentPrice: 402.3, value: 40230, costBasis: 32000, gainLoss: 8230, gainLossPercent: 25.72, currency: 'USD', source: 'Interactive Brokers' },
      { id: '3', type: 'STOCK', symbol: 'NVDA', name: 'NVIDIA Corporation', quantity: 80, currentPrice: 875.2, value: 70016, costBasis: 45000, gainLoss: 25016, gainLossPercent: 55.59, currency: 'USD', source: 'Interactive Brokers' },
      { id: '4', type: 'ETF', symbol: 'VTI', name: 'Vanguard Total Stock Market', quantity: 500, currentPrice: 252.4, value: 126200, costBasis: 115000, gainLoss: 11200, gainLossPercent: 9.74, currency: 'USD', source: 'Interactive Brokers' },
      { id: '5', type: 'CRYPTO', symbol: 'BTC', name: 'Bitcoin', quantity: 2.5, currentPrice: 95000, value: 237500, costBasis: 125000, gainLoss: 112500, gainLossPercent: 90, currency: 'USD', source: 'Self-Custody' },
      { id: '6', type: 'CRYPTO', symbol: 'ETH', name: 'Ethereum', quantity: 25, currentPrice: 3200, value: 80000, costBasis: 50000, gainLoss: 30000, gainLossPercent: 60, currency: 'USD', source: 'Binance' },
      { id: '7', type: 'STABLECOIN', symbol: 'USDC', name: 'USD Coin', quantity: 85000, currentPrice: 1, value: 85000, currency: 'USD', source: 'Binance' },
      { id: '8', type: 'CASH', symbol: 'USD', name: 'US Dollar', quantity: 65000, currentPrice: 1, value: 65000, currency: 'USD', source: 'Interactive Brokers' },
      { id: '9', type: 'PRIVATE_EQUITY', symbol: 'STARTUP-A', name: 'Fintech Startup', quantity: 10000, currentPrice: 5, value: 50000, costBasis: 25000, gainLoss: 25000, gainLossPercent: 100, currency: 'USD', source: 'Manual' },
    ],
  };
}

function getDemoHistory(): NetWorthHistory[] {
  const history: NetWorthHistory[] = [];
  const baseValue = 1100000;

  for (let i = 30; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);

    const variation = Math.sin(i / 5) * 50000 + Math.random() * 30000;
    const growth = (30 - i) * 5000;

    history.push({
      date: date.toISOString().split('T')[0],
      totalValue: baseValue + growth + variation,
      breakdown: {
        STOCK: 450000 + (30 - i) * 1000,
        ETF: 280000,
        CRYPTO: 320000 + variation * 0.5,
        STABLECOIN: 85000,
        CASH: 65000,
      },
    });
  }

  return history;
}
