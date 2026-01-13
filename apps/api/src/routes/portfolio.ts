import { Router } from 'express';
import { prisma, AssetType } from '@networth/database';
import { priceService } from '@networth/integrations';
import { Asset, PortfolioSummary, AssetBreakdown } from '@networth/shared';
import { AppError } from '../middleware/error';

const router = Router();

// Get portfolio summary with all holdings
router.get('/summary', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    // Get default portfolio or first one
    const portfolio = await prisma.portfolio.findFirst({
      where: { userId },
      include: {
        holdings: true,
      },
      orderBy: { isDefault: 'desc' },
    });

    if (!portfolio) {
      // Return empty portfolio
      const emptySummary: PortfolioSummary = {
        totalValue: 0,
        totalGainLoss: 0,
        totalGainLossPercent: 0,
        currency: 'USD',
        breakdown: {
          byType: {} as Record<AssetType, number>,
          bySource: {},
          byCurrency: {},
        },
        assets: [],
      };
      return res.json(emptySummary);
    }

    // Convert holdings to Asset format
    let assets: Asset[] = portfolio.holdings.map((h) => ({
      id: h.id,
      type: h.assetType as AssetType,
      symbol: h.symbol,
      name: h.name,
      quantity: Number(h.quantity),
      currentPrice: 0,
      value: 0,
      costBasis: h.costBasis ? Number(h.costBasis) : undefined,
      currency: h.currency,
      source: h.source || undefined,
    }));

    // Enrich with current prices
    assets = await priceService.enrichAssets(assets);

    // Calculate breakdown
    const breakdown: AssetBreakdown = {
      byType: {} as Record<AssetType, number>,
      bySource: {},
      byCurrency: {},
    };

    assets.forEach((asset) => {
      // By type
      breakdown.byType[asset.type] = (breakdown.byType[asset.type] || 0) + asset.value;

      // By source
      const source = asset.source || 'Unknown';
      breakdown.bySource[source] = (breakdown.bySource[source] || 0) + asset.value;

      // By currency
      breakdown.byCurrency[asset.currency] =
        (breakdown.byCurrency[asset.currency] || 0) + asset.value;
    });

    // Calculate totals
    const totalValue = assets.reduce((sum, a) => sum + a.value, 0);
    const totalCostBasis = assets.reduce((sum, a) => sum + (a.costBasis || 0), 0);
    const totalGainLoss = totalValue - totalCostBasis;
    const totalGainLossPercent =
      totalCostBasis > 0 ? (totalGainLoss / totalCostBasis) * 100 : 0;

    const summary: PortfolioSummary = {
      totalValue,
      totalGainLoss,
      totalGainLossPercent,
      currency: portfolio.currency,
      breakdown,
      assets,
    };

    res.json(summary);
  } catch (error) {
    next(error);
  }
});

// Get net worth history
router.get('/history', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const days = parseInt(req.query.days as string) || 30;
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);

    const snapshots = await prisma.netWorthSnapshot.findMany({
      where: {
        userId,
        date: { gte: startDate },
      },
      orderBy: { date: 'asc' },
    });

    const history = snapshots.map((s) => ({
      date: s.date.toISOString().split('T')[0],
      totalValue: Number(s.totalValue),
      breakdown: s.breakdown as Record<AssetType, number>,
    }));

    res.json(history);
  } catch (error) {
    next(error);
  }
});

// Add manual holding
router.post('/holdings', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const { symbol, name, assetType, quantity, costBasis, currency, source, notes } =
      req.body;

    // Get or create default portfolio
    let portfolio = await prisma.portfolio.findFirst({
      where: { userId, isDefault: true },
    });

    if (!portfolio) {
      portfolio = await prisma.portfolio.create({
        data: {
          userId,
          name: 'My Portfolio',
          isDefault: true,
        },
      });
    }

    const holding = await prisma.holding.create({
      data: {
        portfolioId: portfolio.id,
        symbol,
        name,
        assetType,
        quantity,
        costBasis,
        currency: currency || 'USD',
        source: source || 'Manual',
        notes,
      },
    });

    res.status(201).json(holding);
  } catch (error) {
    next(error);
  }
});

// Update holding
router.put('/holdings/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { quantity, costBasis, notes } = req.body;

    const holding = await prisma.holding.update({
      where: { id },
      data: {
        quantity,
        costBasis,
        notes,
        updatedAt: new Date(),
      },
    });

    res.json(holding);
  } catch (error) {
    next(error);
  }
});

// Delete holding
router.delete('/holdings/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    await prisma.holding.delete({ where: { id } });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Get private investments
router.get('/private-investments', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const investments = await prisma.privateInvestment.findMany({
      where: { userId },
      orderBy: { investmentDate: 'desc' },
    });

    res.json(investments);
  } catch (error) {
    next(error);
  }
});

// Add private investment
router.post('/private-investments', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const investment = await prisma.privateInvestment.create({
      data: {
        userId,
        ...req.body,
      },
    });

    res.status(201).json(investment);
  } catch (error) {
    next(error);
  }
});

export { router as portfolioRouter };
