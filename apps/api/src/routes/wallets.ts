import { Router, Request, Response, NextFunction } from 'express';
import { prisma } from '@networth/database';
import {
  BitcoinWalletTracker,
  EVMWalletTracker,
  SolanaWalletTracker,
  getSupportedEVMNetworks
} from '@networth/integrations';
import { CryptoNetwork, AssetType } from '@networth/shared';

const router = Router();

// Initialize trackers
const btcTracker = new BitcoinWalletTracker();
const evmTracker = new EVMWalletTracker({
  [CryptoNetwork.ETHEREUM]: process.env.ETHERSCAN_API_KEY,
  [CryptoNetwork.POLYGON]: process.env.POLYGONSCAN_API_KEY,
  [CryptoNetwork.ARBITRUM]: process.env.ARBISCAN_API_KEY,
});
const solanaTracker = new SolanaWalletTracker(process.env.HELIUS_API_KEY);

/**
 * Get all user wallets
 * GET /api/wallets
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;

    const wallets = await prisma.wallet.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ wallets });
  } catch (error) {
    next(error);
  }
});

/**
 * Add a new wallet to track
 * POST /api/wallets
 */
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { name, network, address } = req.body;

    if (!name || !network || !address) {
      return res.status(400).json({
        error: 'name, network, and address are required',
      });
    }

    // Validate address format
    if (network === CryptoNetwork.SOLANA && !SolanaWalletTracker.isValidAddress(address)) {
      return res.status(400).json({
        error: 'Invalid Solana address format',
      });
    }

    // Check for duplicate
    const existing = await prisma.wallet.findFirst({
      where: { userId, network, address },
    });

    if (existing) {
      return res.status(400).json({
        error: 'This wallet is already being tracked',
      });
    }

    const wallet = await prisma.wallet.create({
      data: {
        userId,
        name,
        network,
        address,
        isReadOnly: true,
      },
    });

    res.status(201).json({
      success: true,
      wallet,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Get balances for a specific wallet
 * GET /api/wallets/:id/balances
 */
router.get('/:id/balances', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;

    const wallet = await prisma.wallet.findFirst({
      where: { id, userId },
    });

    if (!wallet) {
      return res.status(404).json({ error: 'Wallet not found' });
    }

    let assets;

    switch (wallet.network) {
      case CryptoNetwork.BITCOIN:
        assets = await btcTracker.getWalletBalances(wallet.address);
        break;

      case CryptoNetwork.SOLANA:
        assets = await solanaTracker.getFullWalletState(wallet.address);
        break;

      case CryptoNetwork.ETHEREUM:
      case CryptoNetwork.POLYGON:
      case CryptoNetwork.ARBITRUM:
      case CryptoNetwork.OPTIMISM:
      case CryptoNetwork.BASE:
      case CryptoNetwork.AVALANCHE:
      case CryptoNetwork.BSC:
        assets = await evmTracker.getWalletBalances(wallet.address, wallet.network);
        break;

      default:
        return res.status(400).json({
          error: `Network ${wallet.network} not yet supported`,
        });
    }

    // Update last sync time
    await prisma.wallet.update({
      where: { id },
      data: { lastSyncAt: new Date() },
    });

    res.json({
      wallet: {
        id: wallet.id,
        name: wallet.name,
        network: wallet.network,
        address: wallet.address,
      },
      assets,
      syncedAt: new Date(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Sync all wallets and update holdings
 * POST /api/wallets/sync-all
 */
router.post('/sync-all', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;

    const wallets = await prisma.wallet.findMany({
      where: { userId },
    });

    // Get default portfolio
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

    const results = [];

    for (const wallet of wallets) {
      try {
        let assets;

        switch (wallet.network) {
          case CryptoNetwork.BITCOIN:
            assets = await btcTracker.getWalletBalances(wallet.address);
            break;
          case CryptoNetwork.SOLANA:
            assets = await solanaTracker.getFullWalletState(wallet.address);
            break;
          default:
            if (getSupportedEVMNetworks().includes(wallet.network)) {
              assets = await evmTracker.getWalletBalances(wallet.address, wallet.network);
            }
        }

        if (assets) {
          // Upsert holdings
          for (const asset of assets) {
            const source = `WALLET:${wallet.network}:${wallet.address.slice(0, 8)}`;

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
                name: asset.name,
                updatedAt: new Date(),
              },
              create: {
                portfolioId: portfolio.id,
                assetType: asset.assetType,
                symbol: asset.symbol,
                name: asset.name,
                quantity: asset.quantity,
                currency: 'USD',
                source,
              },
            });
          }

          await prisma.wallet.update({
            where: { id: wallet.id },
            data: { lastSyncAt: new Date() },
          });

          results.push({
            wallet: wallet.name,
            network: wallet.network,
            assetsCount: assets.length,
            status: 'success',
          });
        }
      } catch (err) {
        results.push({
          wallet: wallet.name,
          network: wallet.network,
          status: 'error',
          error: String(err),
        });
      }
    }

    res.json({
      success: true,
      results,
      syncedAt: new Date(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Delete a wallet
 * DELETE /api/wallets/:id
 */
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).userId;
    const { id } = req.params;

    const wallet = await prisma.wallet.findFirst({
      where: { id, userId },
    });

    if (!wallet) {
      return res.status(404).json({ error: 'Wallet not found' });
    }

    await prisma.wallet.delete({
      where: { id },
    });

    res.json({
      success: true,
      message: `Wallet ${wallet.name} deleted`,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Get supported networks
 * GET /api/wallets/networks
 */
router.get('/networks', (req: Request, res: Response) => {
  res.json({
    networks: [
      { network: CryptoNetwork.BITCOIN, name: 'Bitcoin', type: 'utxo' },
      { network: CryptoNetwork.ETHEREUM, name: 'Ethereum', type: 'evm' },
      { network: CryptoNetwork.POLYGON, name: 'Polygon', type: 'evm' },
      { network: CryptoNetwork.ARBITRUM, name: 'Arbitrum', type: 'evm' },
      { network: CryptoNetwork.OPTIMISM, name: 'Optimism', type: 'evm' },
      { network: CryptoNetwork.BASE, name: 'Base', type: 'evm' },
      { network: CryptoNetwork.SOLANA, name: 'Solana', type: 'solana' },
      { network: CryptoNetwork.AVALANCHE, name: 'Avalanche', type: 'evm' },
      { network: CryptoNetwork.BSC, name: 'BNB Chain', type: 'evm' },
    ],
  });
});

export const walletsRouter = router;
