const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// TODO: Replace with actual auth
const USER_ID = 'demo-user-123';

async function fetchAPI<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': USER_ID,
      ...options.headers,
    },
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: 'Request failed' }));
    throw new Error(error.error?.message || error.message || 'API Error');
  }

  return res.json();
}

export const api = {
  // Portfolio
  getPortfolioSummary: () =>
    fetchAPI<PortfolioSummary>('/api/portfolio/summary'),

  getNetWorthHistory: (days: number = 30) =>
    fetchAPI<NetWorthHistory[]>(`/api/portfolio/history?days=${days}`),

  addHolding: (data: AddHoldingData) =>
    fetchAPI('/api/portfolio/holdings', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateHolding: (id: string, data: Partial<AddHoldingData>) =>
    fetchAPI(`/api/portfolio/holdings/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deleteHolding: (id: string) =>
    fetchAPI(`/api/portfolio/holdings/${id}`, { method: 'DELETE' }),

  // Connections
  getConnections: () => fetchAPI<Connection[]>('/api/connections'),

  getSupportedProviders: () =>
    fetchAPI<SupportedProvider[]>('/api/connections/providers'),

  addConnection: (data: AddConnectionData) =>
    fetchAPI('/api/connections', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteConnection: (id: string) =>
    fetchAPI(`/api/connections/${id}`, { method: 'DELETE' }),

  // Wallets
  getWallets: () => fetchAPI<Wallet[]>('/api/connections/wallets'),

  addWallet: (data: AddWalletData) =>
    fetchAPI('/api/connections/wallets', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  deleteWallet: (id: string) =>
    fetchAPI(`/api/connections/wallets/${id}`, { method: 'DELETE' }),

  // Sync
  syncAll: () => fetchAPI<SyncResult>('/api/sync/all', { method: 'POST' }),

  syncConnection: (id: string) =>
    fetchAPI<SyncResult>(`/api/sync/connection/${id}`, { method: 'POST' }),

  // Trading
  getOpenOrders: () => fetchAPI<Order[]>('/api/trade/orders'),

  placeOrder: (data: PlaceOrderData) =>
    fetchAPI('/api/trade/order', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  cancelOrder: (orderId: string, connectionId: string) =>
    fetchAPI(`/api/trade/order/${orderId}`, {
      method: 'DELETE',
      body: JSON.stringify({ connectionId }),
    }),

  // Private Investments
  getPrivateInvestments: () =>
    fetchAPI<PrivateInvestment[]>('/api/portfolio/private-investments'),

  addPrivateInvestment: (data: AddPrivateInvestmentData) =>
    fetchAPI('/api/portfolio/private-investments', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};

// Types
export interface Asset {
  id: string;
  type: string;
  symbol: string;
  name: string;
  quantity: number;
  currentPrice: number;
  value: number;
  costBasis?: number;
  gainLoss?: number;
  gainLossPercent?: number;
  currency: string;
  source?: string;
}

export interface PortfolioSummary {
  totalValue: number;
  totalGainLoss: number;
  totalGainLossPercent: number;
  currency: string;
  breakdown: {
    byType: Record<string, number>;
    bySource: Record<string, number>;
    byCurrency: Record<string, number>;
  };
  assets: Asset[];
}

export interface NetWorthHistory {
  date: string;
  totalValue: number;
  breakdown: Record<string, number>;
}

export interface Connection {
  id: string;
  provider: string;
  name: string;
  status: string;
  lastSyncAt?: string;
  lastError?: string;
}

export interface SupportedProvider {
  provider: string;
  supportsTrade: boolean;
  category: string;
  description: string;
}

export interface Wallet {
  id: string;
  name: string;
  network: string;
  address: string;
  lastSyncAt?: string;
}

export interface Order {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  type: string;
  quantity: number;
  price?: number;
  filledQuantity: number;
  status: string;
  createdAt: string;
  connectionId: string;
  provider: string;
}

export interface PrivateInvestment {
  id: string;
  companyName: string;
  investmentDate: string;
  investmentType: string;
  amountInvested: number;
  currentValuation?: number;
  status: string;
}

export interface AddHoldingData {
  symbol: string;
  name: string;
  assetType: string;
  quantity: number;
  costBasis?: number;
  currency?: string;
  source?: string;
  notes?: string;
}

export interface AddConnectionData {
  provider: string;
  name: string;
  credentials: Record<string, string>;
}

export interface AddWalletData {
  name: string;
  network: string;
  address: string;
}

export interface PlaceOrderData {
  connectionId: string;
  symbol: string;
  side: 'buy' | 'sell';
  type: 'market' | 'limit';
  quantity: number;
  price?: number;
}

export interface AddPrivateInvestmentData {
  companyName: string;
  investmentDate: string;
  investmentType: string;
  amountInvested: number;
  currency?: string;
  currentValuation?: number;
  notes?: string;
}

export interface SyncResult {
  success: boolean;
  synced: number;
  results: Array<{
    connectionId?: string;
    walletId?: string;
    provider?: string;
    network?: string;
    success: boolean;
    itemsSynced: number;
    error?: string;
  }>;
}
