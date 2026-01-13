import { Router } from 'express';
import { prisma, ConnectionStatus, AssetType } from '@networth/database';
import { providerRegistry, BitcoinWalletProvider, priceService } from '@networth/integrations';
import { BrokerCredentials } from '@networth/shared';
import { AppError } from '../middleware/error';

const router = Router();

// Sync all connections for user
router.post('/all', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const connections = await prisma.brokerConnection.findMany({
      where: { userId, status: ConnectionStatus.ACTIVE },
    });

    const wallets = await prisma.wallet.findMany({
      where: { userId },
    });

    const results = [];

    // Sync broker connections
    for (const connection of connections) {
      const result = await syncConnection(connection.id, userId);
      results.push({
        connectionId: connection.id,
        provider: connection.provider,
        ...result,
      });
    }

    // Sync wallets
    for (const wallet of wallets) {
      const result = await syncWallet(wallet, userId);
      results.push({
        walletId: wallet.id,
        network: wallet.network,
        ...result,
      });
    }

    // Create net worth snapshot
    await createNetWorthSnapshot(userId);

    res.json({
      success: true,
      synced: results.length,
      results,
    });
  } catch (error) {
    next(error);
  }
});

// Sync single connection
router.post('/connection/:id', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const { id } = req.params;

    const connection = await prisma.brokerConnection.findUnique({ where: { id } });
    if (!connection) {
      throw new AppError('Connection not found', 404);
    }

    const result = await syncConnection(id, userId);

    res.json(result);
  } catch (error) {
    next(error);
  }
});

// Helper function to sync a broker connection
async function syncConnection(
  connectionId: string,
  userId: string
): Promise<{ success: boolean; itemsSynced: number; error?: string }> {
  const startTime = Date.now();

  try {
    const connection = await prisma.brokerConnection.findUnique({
      where: { id: connectionId },
    });

    if (!connection) {
      return { success: false, itemsSynced: 0, error: 'Connection not found' };
    }

    const provider = providerRegistry.getProvider(connectionId, connection.provider);
    if (!provider) {
      return { success: false, itemsSynced: 0, error: 'Provider not supported' };
    }

    // Connect with stored credentials
    const credentials = connection.credentials as BrokerCredentials;
    const connected = await provider.connect(credentials);

    if (!connected) {
      await prisma.brokerConnection.update({
        where: { id: connectionId },
        data: {
          status: ConnectionStatus.ERROR,
          lastError: 'Failed to authenticate',
        },
      });
      return { success: false, itemsSynced: 0, error: 'Authentication failed' };
    }

    // Sync holdings
    const syncResult = await provider.syncHoldings();

    if (!syncResult.success) {
      await prisma.brokerConnection.update({
        where: { id: connectionId },
        data: {
          status: ConnectionStatus.ERROR,
          lastError: syncResult.errors?.join(', ') || 'Sync failed',
        },
      });

      await prisma.syncLog.create({
        data: {
          connectionId,
          status: 'FAILED',
          errorMessage: syncResult.errors?.join(', '),
          duration: Date.now() - startTime,
          completedAt: new Date(),
        },
      });

      return {
        success: false,
        itemsSynced: 0,
        error: syncResult.errors?.join(', '),
      };
    }

    // Get or create portfolio
    let portfolio = await prisma.portfolio.findFirst({
      where: { userId, isDefault: true },
    });

    if (!portfolio) {
      portfolio = await prisma.portfolio.create({
        data: { userId, name: 'My Portfolio', isDefault: true },
      });
    }

    // Upsert holdings
    if (syncResult.holdings) {
      for (const asset of syncResult.holdings) {
        await prisma.holding.upsert({
          where: {
            portfolioId_assetType_symbol_source: {
              portfolioId: portfolio.id,
              assetType: asset.type,
              symbol: asset.symbol,
              source: asset.source || connection.name,
            },
          },
          update: {
            quantity: asset.quantity,
            updatedAt: new Date(),
          },
          create: {
            portfolioId: portfolio.id,
            assetType: asset.type,
            symbol: asset.symbol,
            name: asset.name,
            quantity: asset.quantity,
            currency: asset.currency,
            source: asset.source || connection.name,
          },
        });
      }
    }

    // Update connection status
    await prisma.brokerConnection.update({
      where: { id: connectionId },
      data: {
        status: ConnectionStatus.ACTIVE,
        lastSyncAt: new Date(),
        lastError: null,
      },
    });

    // Log sync
    await prisma.syncLog.create({
      data: {
        connectionId,
        status: 'SUCCESS',
        itemsSynced: syncResult.itemsSynced,
        duration: Date.now() - startTime,
        completedAt: new Date(),
      },
    });

    return { success: true, itemsSynced: syncResult.itemsSynced };
  } catch (error: any) {
    await prisma.syncLog.create({
      data: {
        connectionId,
        status: 'FAILED',
        errorMessage: error.message,
        duration: Date.now() - startTime,
        completedAt: new Date(),
      },
    });

    return { success: false, itemsSynced: 0, error: error.message };
  }
}

// Helper function to sync a wallet
async function syncWallet(
  wallet: { id: string; network: string; address: string; name: string },
  userId: string
): Promise<{ success: boolean; itemsSynced: number; error?: string }> {
  try {
    if (wallet.network === 'BITCOIN') {
      const provider = new BitcoinWalletProvider([wallet.address]);
      const result = await provider.syncHoldings();

      if (!result.success) {
        return {
          success: false,
          itemsSynced: 0,
          error: result.errors?.join(', '),
        };
      }

      // Get or create portfolio
      let portfolio = await prisma.portfolio.findFirst({
        where: { userId, isDefault: true },
      });

      if (!portfolio) {
        portfolio = await prisma.portfolio.create({
          data: { userId, name: 'My Portfolio', isDefault: true },
        });
      }

      // Upsert BTC holding
      if (result.holdings && result.holdings[0]) {
        await prisma.holding.upsert({
          where: {
            portfolioId_assetType_symbol_source: {
              portfolioId: portfolio.id,
              assetType: AssetType.CRYPTO,
              symbol: 'BTC',
              source: wallet.name,
            },
          },
          update: {
            quantity: result.holdings[0].quantity,
            updatedAt: new Date(),
          },
          create: {
            portfolioId: portfolio.id,
            assetType: AssetType.CRYPTO,
            symbol: 'BTC',
            name: 'Bitcoin',
            quantity: result.holdings[0].quantity,
            currency: 'USD',
            source: wallet.name,
          },
        });
      }

      return { success: true, itemsSynced: 1 };
    }

    // TODO: Implement other networks (Ethereum, etc.)
    return { success: false, itemsSynced: 0, error: 'Network not supported yet' };
  } catch (error: any) {
    return { success: false, itemsSynced: 0, error: error.message };
  }
}

// Create daily net worth snapshot
async function createNetWorthSnapshot(userId: string): Promise<void> {
  try {
    const portfolio = await prisma.portfolio.findFirst({
      where: { userId, isDefault: true },
      include: { holdings: true },
    });

    if (!portfolio || portfolio.holdings.length === 0) return;

    // Get current prices
    const assets = portfolio.holdings.map((h) => ({
      id: h.id,
      type: h.assetType as AssetType,
      symbol: h.symbol,
      name: h.name,
      quantity: Number(h.quantity),
      currentPrice: 0,
      value: 0,
      currency: h.currency,
    }));

    const enrichedAssets = await priceService.enrichAssets(assets);

    // Calculate breakdown by type
    const breakdown: Record<string, number> = {};
    let totalValue = 0;

    enrichedAssets.forEach((asset) => {
      breakdown[asset.type] = (breakdown[asset.type] || 0) + asset.value;
      totalValue += asset.value;
    });

    // Upsert today's snapshot
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    await prisma.netWorthSnapshot.upsert({
      where: {
        userId_date: {
          userId,
          date: today,
        },
      },
      update: {
        totalValue,
        breakdown,
      },
      create: {
        userId,
        date: today,
        totalValue,
        breakdown,
      },
    });
  } catch (error) {
    console.error('Failed to create net worth snapshot:', error);
  }
}

export { router as syncRouter };
