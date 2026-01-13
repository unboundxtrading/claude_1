import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '@networth/database';
import { PrivateBankProvider, SwissquoteProvider } from '@networth/integrations';
import { AssetType } from '@networth/shared';

const router = Router();

// Configure multer for file uploads
const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'text/csv',
      'application/vnd.ms-excel',
      'application/json',
      'text/plain',
    ];
    if (allowedTypes.includes(file.mimetype) || file.originalname.endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV and JSON files are allowed'));
    }
  },
});

/**
 * Upload private bank statement (CSV or JSON)
 * POST /api/upload/bank-statement
 */
router.post(
  '/bank-statement',
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).userId; // From auth middleware
      const { bankName, accountNumber } = req.body;

      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
      }

      if (!bankName) {
        return res.status(400).json({ error: 'Bank name is required' });
      }

      const content = req.file.buffer.toString('utf-8');
      const provider = new PrivateBankProvider();

      let statement;
      if (req.file.originalname.endsWith('.json') || req.file.mimetype === 'application/json') {
        const jsonData = JSON.parse(content);
        jsonData.accountNumber = accountNumber;
        statement = provider.parseJSONStatement(jsonData, bankName);
      } else {
        statement = provider.parseGenericCSV(content, bankName);
        if (accountNumber) {
          statement.accountNumber = accountNumber;
        }
      }

      const assets = provider.importStatement(statement);

      // Get or create default portfolio
      let portfolio = await prisma.portfolio.findFirst({
        where: { userId, isDefault: true },
      });

      if (!portfolio) {
        portfolio = await prisma.portfolio.create({
          data: {
            userId,
            name: 'Main Portfolio',
            isDefault: true,
          },
        });
      }

      // Upsert holdings
      const source = `MANUAL:${bankName}`;
      let imported = 0;

      for (const asset of assets) {
        await prisma.holding.upsert({
          where: {
            portfolioId_assetType_symbol_source: {
              portfolioId: portfolio.id,
              assetType: asset.assetType,
              symbol: asset.symbol,
              source,
            },
          },
          update: {
            quantity: asset.quantity,
            costBasis: asset.costBasis,
            name: asset.name,
            currency: asset.currency || 'USD',
            updatedAt: new Date(),
          },
          create: {
            portfolioId: portfolio.id,
            assetType: asset.assetType,
            symbol: asset.symbol,
            name: asset.name,
            quantity: asset.quantity,
            costBasis: asset.costBasis,
            currency: asset.currency || 'USD',
            source,
          },
        });
        imported++;
      }

      res.json({
        success: true,
        message: `Imported ${imported} holdings from ${bankName}`,
        summary: {
          bankName,
          statementDate: statement.statementDate,
          holdingsCount: statement.holdings.length,
          cashBalancesCount: statement.cashBalances.length,
          totalValueReported: statement.totalValueReported,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * Upload Swissquote CSV export
 * POST /api/upload/swissquote
 */
router.post(
  '/swissquote',
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).userId;
      const { type = 'positions' } = req.body; // 'positions' or 'cash'

      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded' });
      }

      const content = req.file.buffer.toString('utf-8');
      const provider = new SwissquoteProvider();

      let assets;
      if (type === 'cash') {
        assets = provider.parseCashStatement(content);
      } else {
        assets = provider.parseCSVStatement(content);
      }

      // Get or create portfolio
      let portfolio = await prisma.portfolio.findFirst({
        where: { userId, isDefault: true },
      });

      if (!portfolio) {
        portfolio = await prisma.portfolio.create({
          data: {
            userId,
            name: 'Main Portfolio',
            isDefault: true,
          },
        });
      }

      const source = 'SWISSQUOTE';
      let imported = 0;

      for (const asset of assets) {
        await prisma.holding.upsert({
          where: {
            portfolioId_assetType_symbol_source: {
              portfolioId: portfolio.id,
              assetType: asset.assetType,
              symbol: asset.symbol,
              source,
            },
          },
          update: {
            quantity: asset.quantity,
            costBasis: asset.costBasis,
            name: asset.name,
            currency: asset.currency || 'CHF',
            updatedAt: new Date(),
          },
          create: {
            portfolioId: portfolio.id,
            assetType: asset.assetType,
            symbol: asset.symbol,
            name: asset.name,
            quantity: asset.quantity,
            costBasis: asset.costBasis,
            currency: asset.currency || 'CHF',
            source,
          },
        });
        imported++;
      }

      res.json({
        success: true,
        message: `Imported ${imported} holdings from Swissquote`,
        assets: assets.map((a) => ({
          symbol: a.symbol,
          name: a.name,
          quantity: a.quantity,
          type: a.assetType,
        })),
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * Manual entry for a single holding
 * POST /api/upload/manual-entry
 */
router.post('/manual-entry', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { symbol, name, quantity, assetType, currency, costBasis, source, notes } = req.body;

    if (!symbol || !name || quantity === undefined) {
      return res.status(400).json({
        error: 'symbol, name, and quantity are required',
      });
    }

    let portfolio = await prisma.portfolio.findFirst({
      where: { userId, isDefault: true },
    });

    if (!portfolio) {
      portfolio = await prisma.portfolio.create({
        data: {
          userId,
          name: 'Main Portfolio',
          isDefault: true,
        },
      });
    }

    const holding = await prisma.holding.upsert({
      where: {
        portfolioId_assetType_symbol_source: {
          portfolioId: portfolio.id,
          assetType: assetType || AssetType.OTHER,
          symbol,
          source: source || 'MANUAL',
        },
      },
      update: {
        quantity,
        costBasis,
        name,
        currency: currency || 'USD',
        notes,
        updatedAt: new Date(),
      },
      create: {
        portfolioId: portfolio.id,
        assetType: assetType || AssetType.OTHER,
        symbol,
        name,
        quantity,
        costBasis,
        currency: currency || 'USD',
        source: source || 'MANUAL',
        notes,
      },
    });

    res.json({
      success: true,
      holding,
    });
  } catch (error) {
    next(error);
  }
});

export const uploadRouter = router;
