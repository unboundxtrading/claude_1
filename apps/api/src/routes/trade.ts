import { Router } from 'express';
import { prisma, ConnectionStatus } from '@networth/database';
import { providerRegistry, ITradeProvider } from '@networth/integrations';
import { BrokerCredentials } from '@networth/shared';
import { AppError } from '../middleware/error';

const router = Router();

// Check if trade provider supports trading
function isTradeProvider(provider: any): provider is ITradeProvider {
  return provider && provider.supportsTrade === true;
}

// Get open orders across all trading-enabled connections
router.get('/orders', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const connections = await prisma.brokerConnection.findMany({
      where: { userId, status: ConnectionStatus.ACTIVE },
    });

    const allOrders = [];

    for (const connection of connections) {
      const provider = providerRegistry.getProvider(connection.id, connection.provider);

      if (isTradeProvider(provider)) {
        const credentials = connection.credentials as BrokerCredentials;
        await provider.connect(credentials);

        const orders = await provider.getOpenOrders();
        allOrders.push(
          ...orders.map((o) => ({
            ...o,
            connectionId: connection.id,
            provider: connection.provider,
          }))
        );
      }
    }

    res.json(allOrders);
  } catch (error) {
    next(error);
  }
});

// Place order on specific connection
router.post('/order', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const { connectionId, symbol, side, type, quantity, price, stopPrice } = req.body;

    const connection = await prisma.brokerConnection.findUnique({
      where: { id: connectionId },
    });

    if (!connection) {
      throw new AppError('Connection not found', 404);
    }

    if (connection.userId !== userId) {
      throw new AppError('Unauthorized', 403);
    }

    const provider = providerRegistry.getProvider(connection.id, connection.provider);

    if (!isTradeProvider(provider)) {
      throw new AppError('This connection does not support trading', 400);
    }

    const credentials = connection.credentials as BrokerCredentials;
    await provider.connect(credentials);

    const result = await provider.placeOrder({
      symbol,
      side,
      type,
      quantity,
      price,
      stopPrice,
    });

    if (!result.success) {
      throw new AppError(result.message || 'Order failed', 400);
    }

    res.json({
      success: true,
      orderId: result.orderId,
      filledQuantity: result.filledQuantity,
      filledPrice: result.filledPrice,
    });
  } catch (error) {
    next(error);
  }
});

// Cancel order
router.delete('/order/:orderId', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const { orderId } = req.params;
    const { connectionId } = req.body;

    const connection = await prisma.brokerConnection.findUnique({
      where: { id: connectionId },
    });

    if (!connection) {
      throw new AppError('Connection not found', 404);
    }

    if (connection.userId !== userId) {
      throw new AppError('Unauthorized', 403);
    }

    const provider = providerRegistry.getProvider(connection.id, connection.provider);

    if (!isTradeProvider(provider)) {
      throw new AppError('This connection does not support trading', 400);
    }

    const credentials = connection.credentials as BrokerCredentials;
    await provider.connect(credentials);

    const cancelled = await provider.cancelOrder(orderId);

    if (!cancelled) {
      throw new AppError('Failed to cancel order', 400);
    }

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// Get order history
router.get('/orders/history', async (req, res, next) => {
  try {
    const userId = req.headers['x-user-id'] as string;
    if (!userId) {
      throw new AppError('User ID required', 401);
    }

    const limit = parseInt(req.query.limit as string) || 50;

    const connections = await prisma.brokerConnection.findMany({
      where: { userId, status: ConnectionStatus.ACTIVE },
    });

    const allOrders = [];

    for (const connection of connections) {
      const provider = providerRegistry.getProvider(connection.id, connection.provider);

      if (isTradeProvider(provider)) {
        const credentials = connection.credentials as BrokerCredentials;
        await provider.connect(credentials);

        const orders = await provider.getOrderHistory(limit);
        allOrders.push(
          ...orders.map((o) => ({
            ...o,
            connectionId: connection.id,
            provider: connection.provider,
          }))
        );
      }
    }

    // Sort by date descending
    allOrders.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    res.json(allOrders.slice(0, limit));
  } catch (error) {
    next(error);
  }
});

export { router as tradeRouter };
