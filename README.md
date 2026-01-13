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
  shared/       → Shared types and utilities
```

## Tech Stack

- **Frontend**: Next.js 14, TypeScript, TailwindCSS, Recharts
- **Backend**: Node.js, Express, TypeScript
- **Database**: PostgreSQL + Prisma ORM
- **Integrations**: CCXT, Axios, Custom API clients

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
- More coming soon (Degiro, Trading212, etc.)

### Crypto Exchanges
- Binance
- Kraken
- More coming soon

### Self-Custody
- Bitcoin wallets (via Blockstream API)
- Ethereum wallets (coming soon)

## Roadmap

- [ ] Authentication (NextAuth.js)
- [ ] Encrypted credential storage
- [ ] More broker integrations
- [ ] EVM wallet tracking
- [ ] Trade execution for stocks
- [ ] AI-powered insights (sentiment analysis)
- [ ] Multi-tenant SaaS mode
- [ ] Mobile app

## License

Private - All rights reserved
