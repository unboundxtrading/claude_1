import { Router } from 'express';
import { prisma, BrokerProvider, ConnectionStatus } from '@networth/database';
import { providerRegistry } from '@networth/integrations';
import { AppError } from '../middleware/error';

const router = Router();

// Get all connections for user
router.get('/', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const connections = await prisma.brokerConnection.findMany({
      where: { userId },
      select: {
        id: true,
        provider: true,
        name: true,
        status: true,
        lastSyncAt: true,
        lastError: true,
        createdAt: true,
      },
    });

    res.json(connections);
  } catch (error) {
    next(error);
  }
});

// Get supported providers
router.get('/providers', (_req, res) => {
  const providers = providerRegistry.getSupportedProviders();
  res.json(providers);
});

// Create new connection
router.post('/', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const { provider, name, credentials } = req.body;

    // Validate provider
    if (!providerRegistry.isSupported(provider as BrokerProvider)) {
      throw new AppError(`Provider ${provider} not supported`, 400);
    }

    // Test connection before saving
    const providerInstance = providerRegistry.createProvider(provider as BrokerProvider);
    if (!providerInstance) {
      throw new AppError('Failed to create provider instance', 500);
    }

    const isConnected = await providerInstance.connect(credentials);
    if (!isConnected) {
      throw new AppError('Failed to connect. Please check your credentials.', 400);
    }

    // Save connection (credentials should be encrypted in production)
    const connection = await prisma.brokerConnection.create({
      data: {
        userId,
        provider: provider as BrokerProvider,
        name,
        credentials, // TODO: Encrypt before storing
        status: ConnectionStatus.ACTIVE,
      },
    });

    res.status(201).json({
      id: connection.id,
      provider: connection.provider,
      name: connection.name,
      status: connection.status,
    });
  } catch (error) {
    next(error);
  }
});

// Update connection
router.put('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, credentials } = req.body;

    const connection = await prisma.brokerConnection.findUnique({ where: { id } });
    if (!connection) {
      throw new AppError('Connection not found', 404);
    }

    // If credentials are provided, test connection
    if (credentials) {
      const providerInstance = providerRegistry.createProvider(connection.provider);
      if (providerInstance) {
        const isConnected = await providerInstance.connect(credentials);
        if (!isConnected) {
          throw new AppError('Failed to connect with new credentials', 400);
        }
      }
    }

    const updated = await prisma.brokerConnection.update({
      where: { id },
      data: {
        name,
        ...(credentials && { credentials }),
        status: ConnectionStatus.ACTIVE,
        lastError: null,
      },
    });

    res.json({
      id: updated.id,
      provider: updated.provider,
      name: updated.name,
      status: updated.status,
    });
  } catch (error) {
    next(error);
  }
});

// Delete connection
router.delete('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    const connection = await prisma.brokerConnection.findUnique({ where: { id } });
    if (!connection) {
      throw new AppError('Connection not found', 404);
    }

    // Disconnect provider
    await providerRegistry.removeProvider(id, connection.provider);

    // Delete from database
    await prisma.brokerConnection.delete({ where: { id } });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// Get wallets
router.get('/wallets', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const wallets = await prisma.wallet.findMany({
      where: { userId },
    });

    res.json(wallets);
  } catch (error) {
    next(error);
  }
});

// Add wallet
router.post('/wallets', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const { name, network, address } = req.body;

    const wallet = await prisma.wallet.create({
      data: {
        userId,
        name,
        network,
        address,
      },
    });

    res.status(201).json(wallet);
  } catch (error) {
    next(error);
  }
});

// Delete wallet
router.delete('/wallets/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    await prisma.wallet.delete({ where: { id } });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

export { router as connectionsRouter };
