import { EventEmitter } from 'events';

/**
 * Sentiment score from -1 (very bearish) to +1 (very bullish)
 */
export type SentimentScore = number;

/**
 * A single piece of market intelligence from any source
 */
export interface MarketSignal {
  id: string;
  source: AgentSource;
  ticker?: string;
  asset?: string;
  sentiment: SentimentScore;
  confidence: number; // 0-1
  content: string;
  author?: string;
  authorCredibility?: number; // 0-1
  timestamp: Date;
  url?: string;
  metadata?: Record<string, any>;
}

/**
 * Aggregated insight for a specific asset
 */
export interface AssetInsight {
  ticker: string;
  assetName: string;
  overallSentiment: SentimentScore;
  signalCount: number;
  signals: MarketSignal[];
  recommendation: 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';
  reasoning: string;
  confidence: number;
  updatedAt: Date;
}

export enum AgentSource {
  TWITTER = 'twitter',
  TELEGRAM = 'telegram',
  DISCORD = 'discord',
  NEWS = 'news',
  REDDIT = 'reddit',
}

export enum AgentStatus {
  IDLE = 'idle',
  RUNNING = 'running',
  ERROR = 'error',
  RATE_LIMITED = 'rate_limited',
}

export interface AgentConfig {
  name: string;
  source: AgentSource;
  enabled: boolean;
  scanIntervalMs: number;
  maxSignalsPerScan: number;
  credentials?: Record<string, string>;
}

/**
 * Base class for all sentiment analysis agents
 */
export abstract class BaseAgent extends EventEmitter {
  protected config: AgentConfig;
  protected status: AgentStatus = AgentStatus.IDLE;
  protected lastScanAt?: Date;
  protected errorCount: number = 0;
  protected signals: MarketSignal[] = [];

  constructor(config: AgentConfig) {
    super();
    this.config = config;
  }

  get name(): string {
    return this.config.name;
  }

  get source(): AgentSource {
    return this.config.source;
  }

  getStatus(): AgentStatus {
    return this.status;
  }

  getSignals(): MarketSignal[] {
    return [...this.signals];
  }

  /**
   * Initialize the agent (connect to APIs, etc)
   */
  abstract initialize(): Promise<void>;

  /**
   * Scan for new signals
   */
  abstract scan(): Promise<MarketSignal[]>;

  /**
   * Clean up resources
   */
  abstract shutdown(): Promise<void>;

  /**
   * Run a single scan cycle
   */
  async runScan(): Promise<MarketSignal[]> {
    if (!this.config.enabled) {
      return [];
    }

    try {
      this.status = AgentStatus.RUNNING;
      this.emit('scan:start', { agent: this.name });

      const newSignals = await this.scan();

      // Dedupe and add to signals
      for (const signal of newSignals) {
        if (!this.signals.find((s) => s.id === signal.id)) {
          this.signals.push(signal);
          this.emit('signal', signal);
        }
      }

      // Keep only recent signals (last 24h)
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      this.signals = this.signals.filter((s) => s.timestamp.getTime() > cutoff);

      this.lastScanAt = new Date();
      this.status = AgentStatus.IDLE;
      this.errorCount = 0;

      this.emit('scan:complete', {
        agent: this.name,
        newSignals: newSignals.length,
        totalSignals: this.signals.length,
      });

      return newSignals;
    } catch (error) {
      this.errorCount++;
      this.status = AgentStatus.ERROR;

      this.emit('scan:error', {
        agent: this.name,
        error,
        errorCount: this.errorCount,
      });

      // Check if rate limited
      if (this.isRateLimitError(error)) {
        this.status = AgentStatus.RATE_LIMITED;
      }

      throw error;
    }
  }

  /**
   * Check if error is a rate limit error
   */
  protected isRateLimitError(error: any): boolean {
    const message = error?.message?.toLowerCase() || '';
    return (
      message.includes('rate limit') ||
      message.includes('too many requests') ||
      error?.status === 429
    );
  }

  /**
   * Calculate sentiment score from text using simple heuristics
   * Override this for more sophisticated analysis
   */
  protected calculateSentiment(text: string): SentimentScore {
    const bullishWords = [
      'buy', 'bullish', 'moon', 'pump', 'long', 'breakout', 'rally',
      'rocket', 'gain', 'profit', 'green', 'up', 'surge', 'soar',
      'strong', 'beat', 'exceed', 'outperform', 'upgrade', 'accumulate',
    ];

    const bearishWords = [
      'sell', 'bearish', 'dump', 'short', 'crash', 'drop', 'fall',
      'red', 'down', 'loss', 'plunge', 'weak', 'miss', 'downgrade',
      'underperform', 'avoid', 'risk', 'fear', 'panic', 'collapse',
    ];

    const lowerText = text.toLowerCase();
    let score = 0;
    let matches = 0;

    for (const word of bullishWords) {
      if (lowerText.includes(word)) {
        score += 0.1;
        matches++;
      }
    }

    for (const word of bearishWords) {
      if (lowerText.includes(word)) {
        score -= 0.1;
        matches++;
      }
    }

    // Normalize to -1 to 1 range
    return Math.max(-1, Math.min(1, score));
  }

  /**
   * Extract ticker symbols from text
   */
  protected extractTickers(text: string): string[] {
    // Match $TICKER pattern
    const cashtagPattern = /\$([A-Z]{1,5})\b/g;
    const cashtags = [...text.matchAll(cashtagPattern)].map((m) => m[1]);

    // Match common crypto tickers
    const cryptoPattern = /\b(BTC|ETH|SOL|DOGE|XRP|ADA|DOT|LINK|AVAX|MATIC|UNI|AAVE)\b/gi;
    const cryptos = [...text.matchAll(cryptoPattern)].map((m) => m[1].toUpperCase());

    return [...new Set([...cashtags, ...cryptos])];
  }

  /**
   * Generate unique signal ID
   */
  protected generateSignalId(source: string, contentHash: string): string {
    return `${this.source}-${source}-${contentHash}`;
  }

  /**
   * Simple hash for deduplication
   */
  protected hashContent(content: string): string {
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      const char = content.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash).toString(36);
  }
}
