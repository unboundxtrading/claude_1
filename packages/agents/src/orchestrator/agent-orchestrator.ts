import { EventEmitter } from 'events';
import {
  BaseAgent,
  MarketSignal,
  AssetInsight,
  AgentSource,
  AgentStatus,
} from '../base/agent';
import { TwitterAgent } from '../sources/twitter-agent';
import { TelegramAgent } from '../sources/telegram-agent';
import { DiscordAgent } from '../sources/discord-agent';

interface OrchestratorConfig {
  scanIntervalMs: number;
  enabledSources: AgentSource[];
  credentials: {
    twitter?: { bearerToken: string };
    telegram?: { apiId: number; apiHash: string; sessionString?: string };
    discord?: { botToken: string };
  };
  // Asset tickers to track
  watchlist: string[];
}

interface AgentHealth {
  source: AgentSource;
  status: AgentStatus;
  lastScan?: Date;
  signalCount: number;
  errorCount: number;
}

/**
 * Orchestrator coordinates multiple agents and aggregates signals
 */
export class AgentOrchestrator extends EventEmitter {
  private config: OrchestratorConfig;
  private agents: Map<AgentSource, BaseAgent> = new Map();
  private allSignals: MarketSignal[] = [];
  private insights: Map<string, AssetInsight> = new Map();
  private scanInterval?: NodeJS.Timeout;
  private isRunning: boolean = false;

  constructor(config: OrchestratorConfig) {
    super();
    this.config = config;
  }

  /**
   * Initialize all enabled agents
   */
  async initialize(): Promise<void> {
    const { enabledSources, credentials } = this.config;

    // Initialize Twitter agent
    if (enabledSources.includes(AgentSource.TWITTER) && credentials.twitter) {
      const twitterAgent = new TwitterAgent({
        credentials: credentials.twitter,
      });
      await this.initializeAgent(twitterAgent);
    }

    // Initialize Telegram agent
    if (enabledSources.includes(AgentSource.TELEGRAM) && credentials.telegram) {
      const telegramAgent = new TelegramAgent({
        credentials: credentials.telegram,
      });
      await this.initializeAgent(telegramAgent);
    }

    // Initialize Discord agent
    if (enabledSources.includes(AgentSource.DISCORD) && credentials.discord) {
      const discordAgent = new DiscordAgent({
        credentials: credentials.discord,
      });
      await this.initializeAgent(discordAgent);
    }

    this.emit('initialized', {
      agents: Array.from(this.agents.keys()),
    });
  }

  /**
   * Initialize a single agent and set up event handlers
   */
  private async initializeAgent(agent: BaseAgent): Promise<void> {
    try {
      // Set up signal handler
      agent.on('signal', (signal: MarketSignal) => {
        this.handleSignal(signal);
      });

      // Set up error handler
      agent.on('scan:error', (data) => {
        this.emit('agent:error', data);
      });

      await agent.initialize();
      this.agents.set(agent.source, agent);

      console.log(`Initialized ${agent.name}`);
    } catch (error) {
      console.error(`Failed to initialize ${agent.name}:`, error);
      this.emit('agent:init:failed', { agent: agent.name, error });
    }
  }

  /**
   * Handle incoming signal from any agent
   */
  private handleSignal(signal: MarketSignal): void {
    // Add to all signals
    this.allSignals.push(signal);

    // Keep only last 24h of signals
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    this.allSignals = this.allSignals.filter((s) => s.timestamp.getTime() > cutoff);

    // Update insights for the ticker
    if (signal.ticker) {
      this.updateInsight(signal.ticker);
    }

    // Emit real-time signal
    this.emit('signal', signal);
  }

  /**
   * Update insight for a specific ticker
   */
  private updateInsight(ticker: string): void {
    const tickerSignals = this.allSignals.filter(
      (s) => s.ticker === ticker || s.asset === ticker
    );

    if (tickerSignals.length === 0) {
      this.insights.delete(ticker);
      return;
    }

    // Calculate weighted sentiment
    let totalWeight = 0;
    let weightedSentiment = 0;

    for (const signal of tickerSignals) {
      const weight = signal.confidence * (signal.authorCredibility || 0.5);
      weightedSentiment += signal.sentiment * weight;
      totalWeight += weight;
    }

    const overallSentiment = totalWeight > 0 ? weightedSentiment / totalWeight : 0;

    // Determine recommendation
    const recommendation = this.sentimentToRecommendation(overallSentiment);

    // Generate reasoning
    const reasoning = this.generateReasoning(ticker, tickerSignals, overallSentiment);

    // Calculate overall confidence
    const avgConfidence =
      tickerSignals.reduce((sum, s) => sum + s.confidence, 0) / tickerSignals.length;

    const insight: AssetInsight = {
      ticker,
      assetName: this.getAssetName(ticker),
      overallSentiment,
      signalCount: tickerSignals.length,
      signals: tickerSignals.slice(-10), // Last 10 signals
      recommendation,
      reasoning,
      confidence: avgConfidence,
      updatedAt: new Date(),
    };

    this.insights.set(ticker, insight);
    this.emit('insight:updated', insight);
  }

  /**
   * Convert sentiment score to recommendation
   */
  private sentimentToRecommendation(
    sentiment: number
  ): AssetInsight['recommendation'] {
    if (sentiment >= 0.6) return 'STRONG_BUY';
    if (sentiment >= 0.2) return 'BUY';
    if (sentiment <= -0.6) return 'STRONG_SELL';
    if (sentiment <= -0.2) return 'SELL';
    return 'HOLD';
  }

  /**
   * Generate human-readable reasoning
   */
  private generateReasoning(
    ticker: string,
    signals: MarketSignal[],
    sentiment: number
  ): string {
    const sourceBreakdown: Record<string, number> = {};
    for (const signal of signals) {
      sourceBreakdown[signal.source] = (sourceBreakdown[signal.source] || 0) + 1;
    }

    const sources = Object.entries(sourceBreakdown)
      .map(([source, count]) => `${source}: ${count}`)
      .join(', ');

    const direction = sentiment > 0 ? 'bullish' : sentiment < 0 ? 'bearish' : 'neutral';
    const strength = Math.abs(sentiment) > 0.5 ? 'strong' : 'moderate';

    // Find most influential signal
    const topSignal = signals.reduce((best, s) =>
      (s.confidence * (s.authorCredibility || 0.5)) >
      (best.confidence * (best.authorCredibility || 0.5))
        ? s
        : best
    );

    let reasoning = `${signals.length} signals detected across sources (${sources}). `;
    reasoning += `Overall ${strength} ${direction} sentiment (${(sentiment * 100).toFixed(0)}%). `;

    if (topSignal.author) {
      reasoning += `Most influential: ${topSignal.author} - "${topSignal.content.slice(0, 100)}..."`;
    }

    return reasoning;
  }

  /**
   * Get asset name from ticker
   */
  private getAssetName(ticker: string): string {
    const names: Record<string, string> = {
      BTC: 'Bitcoin',
      ETH: 'Ethereum',
      SOL: 'Solana',
      DOGE: 'Dogecoin',
      XRP: 'Ripple',
      ADA: 'Cardano',
      DOT: 'Polkadot',
      LINK: 'Chainlink',
      AVAX: 'Avalanche',
      MATIC: 'Polygon',
      SPY: 'S&P 500 ETF',
      QQQ: 'Nasdaq 100 ETF',
      AAPL: 'Apple Inc.',
      TSLA: 'Tesla Inc.',
      NVDA: 'NVIDIA Corp.',
      MSFT: 'Microsoft Corp.',
      GOOGL: 'Alphabet Inc.',
      AMZN: 'Amazon.com Inc.',
      META: 'Meta Platforms Inc.',
    };

    return names[ticker] || ticker;
  }

  /**
   * Start continuous scanning
   */
  start(): void {
    if (this.isRunning) return;

    this.isRunning = true;
    this.emit('started');

    // Initial scan
    this.runScanCycle();

    // Set up interval
    this.scanInterval = setInterval(
      () => this.runScanCycle(),
      this.config.scanIntervalMs
    );
  }

  /**
   * Run a single scan cycle across all agents
   */
  private async runScanCycle(): Promise<void> {
    this.emit('scan:cycle:start');

    const results: Array<{ source: AgentSource; signals: number; error?: string }> = [];

    for (const [source, agent] of this.agents) {
      try {
        const signals = await agent.runScan();
        results.push({ source, signals: signals.length });
      } catch (error) {
        results.push({ source, signals: 0, error: String(error) });
      }
    }

    // Update all insights
    for (const ticker of this.config.watchlist) {
      this.updateInsight(ticker);
    }

    this.emit('scan:cycle:complete', { results });
  }

  /**
   * Stop scanning
   */
  stop(): void {
    if (!this.isRunning) return;

    this.isRunning = false;

    if (this.scanInterval) {
      clearInterval(this.scanInterval);
      this.scanInterval = undefined;
    }

    this.emit('stopped');
  }

  /**
   * Shutdown all agents
   */
  async shutdown(): Promise<void> {
    this.stop();

    for (const agent of this.agents.values()) {
      try {
        await agent.shutdown();
      } catch (error) {
        console.error(`Error shutting down ${agent.name}:`, error);
      }
    }

    this.agents.clear();
    this.allSignals = [];
    this.insights.clear();

    this.emit('shutdown');
  }

  // === Query Methods ===

  /**
   * Get all current insights
   */
  getInsights(): AssetInsight[] {
    return Array.from(this.insights.values()).sort(
      (a, b) => Math.abs(b.overallSentiment) - Math.abs(a.overallSentiment)
    );
  }

  /**
   * Get insight for specific ticker
   */
  getInsight(ticker: string): AssetInsight | undefined {
    return this.insights.get(ticker);
  }

  /**
   * Get top recommendations
   */
  getTopRecommendations(
    type: 'buy' | 'sell',
    limit: number = 5
  ): AssetInsight[] {
    const insights = this.getInsights();

    if (type === 'buy') {
      return insights
        .filter((i) => i.overallSentiment > 0)
        .slice(0, limit);
    } else {
      return insights
        .filter((i) => i.overallSentiment < 0)
        .slice(0, limit);
    }
  }

  /**
   * Get all signals for a ticker
   */
  getSignalsForTicker(ticker: string): MarketSignal[] {
    return this.allSignals.filter(
      (s) => s.ticker === ticker || s.asset === ticker
    );
  }

  /**
   * Get recent signals across all sources
   */
  getRecentSignals(limit: number = 50): MarketSignal[] {
    return [...this.allSignals]
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, limit);
  }

  /**
   * Get agent health status
   */
  getAgentHealth(): AgentHealth[] {
    return Array.from(this.agents.entries()).map(([source, agent]) => ({
      source,
      status: agent.getStatus(),
      signalCount: agent.getSignals().length,
      errorCount: 0, // Would need to track this
    }));
  }

  /**
   * Add ticker to watchlist
   */
  addToWatchlist(ticker: string): void {
    if (!this.config.watchlist.includes(ticker)) {
      this.config.watchlist.push(ticker);
    }
  }

  /**
   * Remove ticker from watchlist
   */
  removeFromWatchlist(ticker: string): void {
    this.config.watchlist = this.config.watchlist.filter((t) => t !== ticker);
    this.insights.delete(ticker);
  }
}
