# Net Worth Dashboard

A comprehensive dashboard for tracking your net worth across multiple asset classes and platforms.

## Features

- **Multi-Asset Tracking**: Stocks, ETFs, Crypto, Stablecoins, Cash, Private Investments
- **Broker Integrations**: Interactive Brokers, Binance, Kraken, and more
- **Self-Custody Wallets**: Bitcoin and Ethereum wallet tracking
- **Real-time Prices**: Live market data from CoinGecko and Yahoo Finance
- **Trading**: Execute trades directly from the dashboard (supported exchanges)
- **Analytics**: Net worth history, asset allocation charts, gain/loss tracking
- **Multi-Currency**: Support for USD, EUR, CHF and more

## Architecture

```
apps/
  web/          → Next.js 14 Dashboard
  api/          → Express.js Backend API

packages/
  database/     → Prisma ORM + PostgreSQL schema
  integrations/ → Broker/Exchange connectors
  agents/       → AI Sentiment Analysis Agents
  shared/       → Shared types and utilities
```

## Tech Stack

- **Frontend**: Next.js 14, TypeScript, TailwindCSS, Recharts
- **Backend**: Node.js, Express, TypeScript
- **Database**: PostgreSQL + Prisma ORM
- **AI**: OpenAI GPT-4 for analysis
- **Integrations**: CCXT, Twitter API, Telegram, Discord.js

## Getting Started

### Prerequisites

- Node.js 18+
- pnpm 8+
- PostgreSQL 15+

### Installation

```bash
# Install dependencies
pnpm install

# Set up environment variables
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

# Edit .env files with your configuration

# Generate Prisma client
pnpm db:generate

# Push database schema
pnpm db:push

# Start development servers
pnpm dev
```

### Environment Variables

**API (`apps/api/.env`):**
```
DATABASE_URL="postgresql://user:password@localhost:5432/networth"
JWT_SECRET="your-jwt-secret"
ENCRYPTION_KEY="your-encryption-key"
```

**Web (`apps/web/.env.local`):**
```
NEXT_PUBLIC_API_URL=http://localhost:3001
```

## Supported Integrations

### Stock Brokers
- Interactive Brokers (via Client Portal API)
- Swissquote (CSV import)

### Crypto Exchanges
- Binance (spot + margin)
- Kraken (spot)
- Bybit (spot + derivatives)

### Self-Custody Wallets
- **Bitcoin** - via Blockstream API
- **Ethereum** - via Etherscan API
- **Polygon** - via Polygonscan API
- **Arbitrum** - via Arbiscan API
- **Optimism** - via Optimistic Etherscan API
- **Base** - via Basescan API
- **Solana** - via Solana RPC / Helius API

### Private Banks (Manual Import)
- CSV/JSON import for any private bank
- Supports multi-currency positions
- Generic parser + Swissquote-specific parser

### Private Investments / Startups
- **Forge Global** integration for pre-IPO pricing
- Automatic price updates for traded companies
- Cost basis fallback for illiquid positions
- Support for SAFE, Equity, Convertible Notes

## API Endpoints

### Portfolio
- `GET /api/portfolio/summary` - Portfolio overview
- `GET /api/portfolio/history` - Net worth history

### Connections
- `GET /api/connections` - List broker connections
- `POST /api/connections` - Add new connection
- `DELETE /api/connections/:id` - Remove connection

### Wallets
- `GET /api/wallets` - List tracked wallets
- `POST /api/wallets` - Add wallet to track
- `GET /api/wallets/:id/balances` - Get wallet balances
- `POST /api/wallets/sync-all` - Sync all wallets

### Upload (Manual Import)
- `POST /api/upload/bank-statement` - Import bank CSV/JSON
- `POST /api/upload/swissquote` - Import Swissquote CSV
- `POST /api/upload/manual-entry` - Single holding entry

### Startups
- `GET /api/startups` - List startup investments
- `POST /api/startups` - Add investment
- `PUT /api/startups/:id` - Update investment
- `POST /api/startups/:id/valuation` - Update valuation
- `POST /api/startups/:id/exit` - Mark as exited
- `GET /api/startups/check-forge/:name` - Check Forge Global
- `POST /api/startups/refresh-prices` - Refresh all prices

### Trading
- `POST /api/trade/order` - Place order
- `DELETE /api/trade/order/:id` - Cancel order
- `GET /api/trade/orders` - List open orders

### Insights (AI Sentiment Analysis)
- `POST /api/insights/start` - Start scanning agents
- `POST /api/insights/stop` - Stop scanning
- `GET /api/insights/status` - Agent health status
- `GET /api/insights` - All current insights
- `GET /api/insights/:ticker` - Insight for ticker
- `GET /api/insights/:ticker/analysis` - AI deep analysis
- `POST /api/insights/:ticker/recommendation` - Trade recommendation
- `GET /api/insights/recommendations/:type` - Top buy/sell picks
- `GET /api/insights/signals/recent` - Live signal feed
- `GET /api/insights/brief` - AI market brief

## AI Agents System

The dashboard includes a multi-agent system for social sentiment analysis:

### Supported Sources
- **Twitter/X** - Monitor influential accounts, search queries, cashtags
- **Telegram** - Scan trading channels and groups
- **Discord** - Monitor trading servers and alpha channels

### Features
- Real-time signal aggregation from multiple sources
- Weighted sentiment scoring based on author credibility
- AI-powered analysis using GPT-4
- Trade recommendations with entry/exit levels
- Daily market briefs
- Divergence detection (sentiment vs price)

### Agent Architecture
```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│ Twitter Agent│    │Telegram Agent│   │Discord Agent│
└──────┬──────┘    └──────┬──────┘    └──────┬──────┘
       │                  │                   │
       └──────────────────┼───────────────────┘
                          │
                 ┌────────┴────────┐
                 │  Orchestrator   │
                 │  (aggregation)  │
                 └────────┬────────┘
                          │
                 ┌────────┴────────┐
                 │   AI Analyzer   │
                 │    (GPT-4)      │
                 └─────────────────┘
```

## Roadmap

- [x] Authentication (NextAuth.js)
- [x] Encrypted credential storage
- [x] Bybit, Swissquote integrations
- [x] EVM wallet tracking (ETH, Polygon, Arbitrum)
- [x] Solana wallet tracking
- [x] Private bank manual import
- [x] Startup/PE tracking with Forge Global
- [x] AI-powered insights (sentiment analysis)
- [ ] Trade execution for stocks (IBKR)
- [ ] Multi-tenant SaaS mode
- [ ] Mobile app

## License

Private - All rights reserved
