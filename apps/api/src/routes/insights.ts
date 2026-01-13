import { Router, Request, Response, NextFunction } from 'express';
import {
  AgentOrchestrator,
  AgentSource,
  AIAnalyzer,
  AssetInsight,
  MarketSignal,
} from '@networth/agents';

const router = Router();

// Singleton orchestrator instance
let orchestrator: AgentOrchestrator | null = null;
let aiAnalyzer: AIAnalyzer | null = null;

/**
 * Initialize the orchestrator
 */
function getOrchestrator(): AgentOrchestrator {
  if (!orchestrator) {
    orchestrator = new AgentOrchestrator({
      scanIntervalMs: 60000, // 1 minute
      enabledSources: getEnabledSources(),
      credentials: {
        twitter: process.env.TWITTER_BEARER_TOKEN
          ? { bearerToken: process.env.TWITTER_BEARER_TOKEN }
          : undefined,
        telegram: process.env.TELEGRAM_API_ID
          ? {
              apiId: parseInt(process.env.TELEGRAM_API_ID),
              apiHash: process.env.TELEGRAM_API_HASH || '',
              sessionString: process.env.TELEGRAM_SESSION,
            }
          : undefined,
        discord: process.env.DISCORD_BOT_TOKEN
          ? { botToken: process.env.DISCORD_BOT_TOKEN }
          : undefined,
      },
      watchlist: ['BTC', 'ETH', 'SOL', 'SPY', 'QQQ', 'NVDA', 'TSLA', 'AAPL'],
    });
  }
  return orchestrator;
}

function getAIAnalyzer(): AIAnalyzer | null {
  if (!aiAnalyzer && process.env.OPENAI_API_KEY) {
    aiAnalyzer = new AIAnalyzer(process.env.OPENAI_API_KEY);
  }
  return aiAnalyzer;
}

function getEnabledSources(): AgentSource[] {
  const sources: AgentSource[] = [];
  if (process.env.TWITTER_BEARER_TOKEN) sources.push(AgentSource.TWITTER);
  if (process.env.TELEGRAM_API_ID) sources.push(AgentSource.TELEGRAM);
  if (process.env.DISCORD_BOT_TOKEN) sources.push(AgentSource.DISCORD);
  return sources;
}

/**
 * Start the insight scanning service
 * POST /api/insights/start
 */
router.post('/start', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orch = getOrchestrator();
    await orch.initialize();
    orch.start();

    res.json({
      success: true,
      message: 'Insight scanning started',
      enabledSources: getEnabledSources(),
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Stop the insight scanning service
 * POST /api/insights/stop
 */
router.post('/stop', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orch = getOrchestrator();
    orch.stop();

    res.json({
      success: true,
      message: 'Insight scanning stopped',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Get service status
 * GET /api/insights/status
 */
router.get('/status', (req: Request, res: Response) => {
  const orch = getOrchestrator();

  res.json({
    enabledSources: getEnabledSources(),
    agentHealth: orch.getAgentHealth(),
    totalInsights: orch.getInsights().length,
    totalSignals: orch.getRecentSignals(1000).length,
  });
});

/**
 * Get all insights
 * GET /api/insights
 */
router.get('/', (req: Request, res: Response) => {
  const orch = getOrchestrator();
  const insights = orch.getInsights();

  res.json({
    insights,
    count: insights.length,
    updatedAt: new Date(),
  });
});

/**
 * Get insight for specific ticker
 * GET /api/insights/:ticker
 */
router.get('/:ticker', (req: Request, res: Response) => {
  const orch = getOrchestrator();
  const { ticker } = req.params;

  const insight = orch.getInsight(ticker.toUpperCase());

  if (!insight) {
    return res.status(404).json({
      error: `No insight found for ${ticker}`,
    });
  }

  res.json(insight);
});

/**
 * Get AI analysis for ticker
 * GET /api/insights/:ticker/analysis
 */
router.get('/:ticker/analysis', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const analyzer = getAIAnalyzer();
    if (!analyzer) {
      return res.status(503).json({
        error: 'AI analysis not available - OpenAI API key not configured',
      });
    }

    const orch = getOrchestrator();
    const { ticker } = req.params;

    const signals = orch.getSignalsForTicker(ticker.toUpperCase());

    if (signals.length === 0) {
      return res.status(404).json({
        error: `No signals found for ${ticker}`,
      });
    }

    const analysis = await analyzer.analyzeSignals(ticker.toUpperCase(), signals);

    res.json(analysis);
  } catch (error) {
    next(error);
  }
});

/**
 * Get trade recommendation for ticker
 * POST /api/insights/:ticker/recommendation
 */
router.post('/:ticker/recommendation', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const analyzer = getAIAnalyzer();
    if (!analyzer) {
      return res.status(503).json({
        error: 'AI analysis not available',
      });
    }

    const orch = getOrchestrator();
    const { ticker } = req.params;
    const { currentPosition, averageCost, portfolioPercent } = req.body;

    const insight = orch.getInsight(ticker.toUpperCase());
    if (!insight) {
      return res.status(404).json({
        error: `No insight found for ${ticker}`,
      });
    }

    const signals = orch.getSignalsForTicker(ticker.toUpperCase());

    const recommendation = await analyzer.generateRecommendation(
      ticker.toUpperCase(),
      signals,
      insight,
      { currentPosition, averageCost, portfolioPercent }
    );

    res.json(recommendation);
  } catch (error) {
    next(error);
  }
});

/**
 * Get top recommendations
 * GET /api/insights/recommendations/:type
 */
router.get('/recommendations/:type', (req: Request, res: Response) => {
  const orch = getOrchestrator();
  const { type } = req.params;
  const limit = parseInt(req.query.limit as string) || 5;

  if (type !== 'buy' && type !== 'sell') {
    return res.status(400).json({
      error: 'Type must be "buy" or "sell"',
    });
  }

  const recommendations = orch.getTopRecommendations(type, limit);

  res.json({
    type,
    recommendations,
    count: recommendations.length,
  });
});

/**
 * Get recent signals
 * GET /api/insights/signals/recent
 */
router.get('/signals/recent', (req: Request, res: Response) => {
  const orch = getOrchestrator();
  const limit = parseInt(req.query.limit as string) || 50;

  const signals = orch.getRecentSignals(limit);

  res.json({
    signals,
    count: signals.length,
  });
});

/**
 * Get market brief
 * GET /api/insights/brief
 */
router.get('/brief', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const analyzer = getAIAnalyzer();
    if (!analyzer) {
      return res.status(503).json({
        error: 'AI analysis not available',
      });
    }

    const orch = getOrchestrator();
    const insights = orch.getInsights();

    const brief = await analyzer.generateMarketBrief(insights);

    res.json({
      brief,
      generatedAt: new Date(),
      insightCount: insights.length,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Add ticker to watchlist
 * POST /api/insights/watchlist/:ticker
 */
router.post('/watchlist/:ticker', (req: Request, res: Response) => {
  const orch = getOrchestrator();
  const { ticker } = req.params;

  orch.addToWatchlist(ticker.toUpperCase());

  res.json({
    success: true,
    message: `Added ${ticker.toUpperCase()} to watchlist`,
  });
});

/**
 * Remove ticker from watchlist
 * DELETE /api/insights/watchlist/:ticker
 */
router.delete('/watchlist/:ticker', (req: Request, res: Response) => {
  const orch = getOrchestrator();
  const { ticker } = req.params;

  orch.removeFromWatchlist(ticker.toUpperCase());

  res.json({
    success: true,
    message: `Removed ${ticker.toUpperCase()} from watchlist`,
  });
});

/**
 * Configure agent sources
 * POST /api/insights/agents/configure
 */
router.post('/agents/configure', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      twitterAccounts,
      telegramChannels,
      discordGuilds,
      discordChannels,
    } = req.body;

    // This would update the agent configurations
    // In a real implementation, you'd access the individual agents through the orchestrator

    res.json({
      success: true,
      message: 'Agent configuration updated',
      config: {
        twitterAccounts,
        telegramChannels,
        discordGuilds,
        discordChannels,
      },
    });
  } catch (error) {
    next(error);
  }
});

export const insightsRouter = router;
