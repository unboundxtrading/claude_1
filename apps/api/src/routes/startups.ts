import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '@networth/database';
import { ForgeGlobalService, StartupInvestment, createStartupHolding } from '@networth/integrations';
import { InvestmentStatus } from '@prisma/client';

const router = Router();
const forgeService = new ForgeGlobalService(process.env.FORGE_GLOBAL_API_KEY);

/**
 * Get all startup investments
 * GET /api/startups
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;

    const investments = await prisma.privateInvestment.findMany({
      where: { userId },
      orderBy: { investmentDate: 'desc' },
    });

    // Calculate current valuations
    const valuedInvestments = await Promise.all(
      investments.map(async (inv) => {
        const startupInv: StartupInvestment = {
          companyName: inv.companyName,
          investmentDate: inv.investmentDate,
          investmentType: inv.investmentType as any,
          amountInvested: Number(inv.amountInvested),
          currency: inv.currency,
          ownershipPercent: inv.ownershipPercent ? Number(inv.ownershipPercent) : undefined,
          lastKnownValuation: inv.currentValuation ? Number(inv.currentValuation) : undefined,
          usesCostBasis: !inv.currentValuation,
        };

        const valuation = await forgeService.valueInvestment(startupInv);

        return {
          ...inv,
          amountInvested: Number(inv.amountInvested),
          currentValuation: inv.currentValuation ? Number(inv.currentValuation) : null,
          ownershipPercent: inv.ownershipPercent ? Number(inv.ownershipPercent) : null,
          calculatedValue: valuation.currentValue,
          valuationMethod: valuation.valuationMethod,
          confidence: valuation.confidence,
          isForgeTraded: forgeService.isForgeCompany(inv.companyName),
        };
      })
    );

    const totalInvested = valuedInvestments.reduce((sum, inv) => sum + inv.amountInvested, 0);
    const totalCurrentValue = valuedInvestments.reduce((sum, inv) => sum + inv.calculatedValue, 0);

    res.json({
      investments: valuedInvestments,
      summary: {
        count: valuedInvestments.length,
        totalInvested,
        totalCurrentValue,
        unrealizedGain: totalCurrentValue - totalInvested,
        gainPercent: totalInvested > 0 ? ((totalCurrentValue - totalInvested) / totalInvested) * 100 : 0,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Add new startup investment
 * POST /api/startups
 */
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const {
      companyName,
      investmentDate,
      investmentType,
      amountInvested,
      currency = 'USD',
      currentValuation,
      ownershipPercent,
      notes,
      documents,
    } = req.body;

    if (!companyName || !investmentDate || !investmentType || !amountInvested) {
      return res.status(400).json({
        error: 'companyName, investmentDate, investmentType, and amountInvested are required',
      });
    }

    const investment = await prisma.privateInvestment.create({
      data: {
        userId,
        companyName,
        investmentDate: new Date(investmentDate),
        investmentType,
        amountInvested,
        currency,
        currentValuation,
        ownershipPercent,
        status: InvestmentStatus.ACTIVE,
        notes,
        documents,
      },
    });

    // Check if tradable on Forge Global
    const isForgeTraded = forgeService.isForgeCompany(companyName);

    res.status(201).json({
      success: true,
      investment: {
        ...investment,
        amountInvested: Number(investment.amountInvested),
        currentValuation: investment.currentValuation ? Number(investment.currentValuation) : null,
        ownershipPercent: investment.ownershipPercent ? Number(investment.ownershipPercent) : null,
      },
      isForgeTraded,
      message: isForgeTraded
        ? `${companyName} is traded on Forge Global - prices will be updated automatically`
        : `${companyName} will be valued at cost basis unless you provide valuation updates`,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Update startup investment
 * PUT /api/startups/:id
 */
router.put('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;
    const updates = req.body;

    // Verify ownership
    const existing = await prisma.privateInvestment.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Investment not found' });
    }

    const investment = await prisma.privateInvestment.update({
      where: { id },
      data: {
        ...updates,
        investmentDate: updates.investmentDate ? new Date(updates.investmentDate) : undefined,
        updatedAt: new Date(),
      },
    });

    res.json({
      success: true,
      investment: {
        ...investment,
        amountInvested: Number(investment.amountInvested),
        currentValuation: investment.currentValuation ? Number(investment.currentValuation) : null,
        ownershipPercent: investment.ownershipPercent ? Number(investment.ownershipPercent) : null,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Update valuation for a startup
 * POST /api/startups/:id/valuation
 */
router.post('/:id/valuation', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;
    const { currentValuation, valuationSource, notes } = req.body;

    const existing = await prisma.privateInvestment.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Investment not found' });
    }

    const investment = await prisma.privateInvestment.update({
      where: { id },
      data: {
        currentValuation,
        notes: notes ? `${existing.notes || ''}\n[${new Date().toISOString()}] Valuation update (${valuationSource}): ${notes}` : existing.notes,
        updatedAt: new Date(),
      },
    });

    res.json({
      success: true,
      investment: {
        ...investment,
        amountInvested: Number(investment.amountInvested),
        currentValuation: Number(investment.currentValuation),
      },
      message: `Valuation updated to ${currentValuation}`,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Mark investment as exited
 * POST /api/startups/:id/exit
 */
router.post('/:id/exit', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;
    const { exitValue, exitDate, exitType, notes } = req.body;

    const existing = await prisma.privateInvestment.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      return res.status(404).json({ error: 'Investment not found' });
    }

    const investment = await prisma.privateInvestment.update({
      where: { id },
      data: {
        status: InvestmentStatus.EXITED,
        currentValuation: exitValue,
        notes: `${existing.notes || ''}\n[EXIT ${exitDate || new Date().toISOString()}] ${exitType || 'Exit'}: ${exitValue} - ${notes || ''}`,
        updatedAt: new Date(),
      },
    });

    const roi = ((exitValue - Number(existing.amountInvested)) / Number(existing.amountInvested)) * 100;

    res.json({
      success: true,
      investment: {
        ...investment,
        amountInvested: Number(investment.amountInvested),
        currentValuation: Number(investment.currentValuation),
      },
      exitSummary: {
        amountInvested: Number(existing.amountInvested),
        exitValue,
        profit: exitValue - Number(existing.amountInvested),
        roi: `${roi.toFixed(2)}%`,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Check if company is on Forge Global
 * GET /api/startups/check-forge/:companyName
 */
router.get('/check-forge/:companyName', async (req: Request, res: Response) => {
  const { companyName } = req.params;
  const isTraded = forgeService.isForgeCompany(companyName);
  const ticker = forgeService.getForgeTicker(companyName);

  res.json({
    companyName,
    isForgeTraded: isTraded,
    forgeTicker: ticker,
    message: isTraded
      ? `${companyName} is traded on Forge Global as ${ticker}`
      : `${companyName} is not currently traded on Forge Global`,
  });
});

/**
 * Refresh Forge Global prices for all investments
 * POST /api/startups/refresh-prices
 */
router.post('/refresh-prices', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;

    const investments = await prisma.privateInvestment.findMany({
      where: { userId, status: InvestmentStatus.ACTIVE },
    });

    const updates: any[] = [];

    for (const inv of investments) {
      if (forgeService.isForgeCompany(inv.companyName)) {
        const price = await forgeService.getPrice(inv.companyName);
        if (price) {
          updates.push({
            id: inv.id,
            companyName: inv.companyName,
            previousValuation: inv.currentValuation ? Number(inv.currentValuation) : null,
            newPrice: price.lastPrice,
            priceDate: price.priceDate,
            source: 'forge_global',
          });
        }
      }
    }

    res.json({
      success: true,
      updatedCount: updates.length,
      updates,
      message: `Refreshed prices for ${updates.length} investments`,
    });
  } catch (error) {
    next(error);
  }
});

export const startupsRouter = router;
