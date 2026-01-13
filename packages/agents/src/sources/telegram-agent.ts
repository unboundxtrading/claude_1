import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions';
import {
  BaseAgent,
  AgentConfig,
  AgentSource,
  MarketSignal,
} from '../base/agent';

interface TelegramAgentConfig extends AgentConfig {
  credentials: {
    apiId: number;
    apiHash: string;
    sessionString?: string;
    phoneNumber?: string;
  };
  // Channels/groups to monitor
  watchedChannels?: string[];
  // Keywords to filter messages
  keywords?: string[];
}

/**
 * Known trading/crypto Telegram channels
 */
const DEFAULT_CHANNELS = [
  // Add your channel usernames here
  // These are examples - replace with actual channels you have access to
];

export class TelegramAgent extends BaseAgent {
  private client?: TelegramClient;
  private session: StringSession;
  private watchedChannels: string[];
  private keywords: string[];
  private channelCache: Map<string, Api.Channel | Api.Chat> = new Map();
  private lastMessageIds: Map<string, number> = new Map();

  constructor(config: Partial<TelegramAgentConfig>) {
    super({
      name: 'Telegram Agent',
      source: AgentSource.TELEGRAM,
      enabled: true,
      scanIntervalMs: 30000, // 30 seconds
      maxSignalsPerScan: 50,
      ...config,
    } as AgentConfig);

    const telegramConfig = config as TelegramAgentConfig;
    this.watchedChannels = telegramConfig.watchedChannels || DEFAULT_CHANNELS;
    this.keywords = telegramConfig.keywords || [
      'buy', 'sell', 'long', 'short', 'signal', 'alert',
      'breakout', 'pump', 'dump', 'moon', 'dip',
      '$BTC', '$ETH', '$SOL', 'bitcoin', 'ethereum',
    ];
    this.session = new StringSession(telegramConfig.credentials?.sessionString || '');
  }

  async initialize(): Promise<void> {
    const creds = this.config.credentials as TelegramAgentConfig['credentials'];

    if (!creds?.apiId || !creds?.apiHash) {
      throw new Error('Telegram API credentials required (apiId, apiHash)');
    }

    this.client = new TelegramClient(
      this.session,
      creds.apiId,
      creds.apiHash,
      {
        connectionRetries: 5,
      }
    );

    await this.client.start({
      phoneNumber: async () => creds.phoneNumber || '',
      password: async () => '',
      phoneCode: async () => {
        // In production, implement proper code input
        throw new Error('Phone code required - use session string instead');
      },
      onError: (err) => console.error('Telegram auth error:', err),
    });

    // Save session for future use
    const sessionString = this.client.session.save() as unknown as string;
    console.log('Telegram session saved. Store this for future use:', sessionString.slice(0, 20) + '...');

    this.emit('initialized', { agent: this.name });
  }

  async scan(): Promise<MarketSignal[]> {
    if (!this.client) {
      throw new Error('Telegram client not initialized');
    }

    const signals: MarketSignal[] = [];

    for (const channelUsername of this.watchedChannels) {
      try {
        const channelSignals = await this.scanChannel(channelUsername);
        signals.push(...channelSignals);

        // Rate limit protection
        await this.delay(500);
      } catch (error) {
        console.warn(`Failed to scan channel ${channelUsername}:`, error);
      }
    }

    return signals;
  }

  /**
   * Scan a single channel for new messages
   */
  private async scanChannel(username: string): Promise<MarketSignal[]> {
    const signals: MarketSignal[] = [];

    // Get channel entity
    let channel = this.channelCache.get(username);
    if (!channel) {
      try {
        const entity = await this.client!.getEntity(username);
        if (entity instanceof Api.Channel || entity instanceof Api.Chat) {
          channel = entity;
          this.channelCache.set(username, channel);
        }
      } catch {
        console.warn(`Could not find channel: ${username}`);
        return [];
      }
    }

    if (!channel) return [];

    // Get last seen message ID for this channel
    const lastId = this.lastMessageIds.get(username) || 0;

    // Fetch recent messages
    const messages = await this.client!.getMessages(channel, {
      limit: 20,
      minId: lastId,
    });

    for (const message of messages) {
      if (!message.message) continue;

      // Check if message contains relevant keywords
      if (!this.containsKeyword(message.message)) continue;

      const signal = this.messageToSignal(message, username);
      if (signal) {
        signals.push(signal);
      }

      // Update last message ID
      if (message.id > (this.lastMessageIds.get(username) || 0)) {
        this.lastMessageIds.set(username, message.id);
      }
    }

    return signals;
  }

  /**
   * Check if message contains relevant keywords
   */
  private containsKeyword(text: string): boolean {
    const lowerText = text.toLowerCase();
    return this.keywords.some((keyword) =>
      lowerText.includes(keyword.toLowerCase())
    );
  }

  /**
   * Convert Telegram message to market signal
   */
  private messageToSignal(
    message: Api.Message,
    channelUsername: string
  ): MarketSignal | null {
    const text = message.message || '';
    const tickers = this.extractTickers(text);

    // Even without explicit ticker, analyze crypto/trading keywords
    const sentiment = this.calculateTelegramSentiment(text);

    // Calculate confidence based on message characteristics
    const confidence = this.calculateMessageConfidence(message);

    return {
      id: this.generateSignalId(channelUsername, message.id.toString()),
      source: AgentSource.TELEGRAM,
      ticker: tickers[0],
      asset: tickers.length === 0 ? this.inferAsset(text) : undefined,
      sentiment,
      confidence,
      content: text.slice(0, 500), // Truncate long messages
      author: channelUsername,
      authorCredibility: 0.6, // Base credibility for Telegram channels
      timestamp: new Date(message.date * 1000),
      url: `https://t.me/${channelUsername}/${message.id}`,
      metadata: {
        allTickers: tickers,
        views: message.views,
        forwards: message.forwards,
        hasMedia: !!message.media,
        replyTo: message.replyTo?.replyToMsgId,
      },
    };
  }

  /**
   * Enhanced sentiment analysis for Telegram messages
   */
  private calculateTelegramSentiment(text: string): number {
    let sentiment = this.calculateSentiment(text);

    // Telegram-specific patterns
    const lowerText = text.toLowerCase();

    // Strong buy signals
    if (lowerText.includes('🚀') || lowerText.includes('💎')) sentiment += 0.2;
    if (lowerText.includes('entry') && lowerText.includes('now')) sentiment += 0.15;
    if (lowerText.includes('all in')) sentiment += 0.2;

    // Strong sell signals
    if (lowerText.includes('🔴') || lowerText.includes('⚠️')) sentiment -= 0.2;
    if (lowerText.includes('exit') || lowerText.includes('take profit')) sentiment -= 0.1;
    if (lowerText.includes('stop loss hit')) sentiment -= 0.3;

    // Target/price levels increase confidence but not sentiment direction
    if (lowerText.includes('target:') || lowerText.includes('tp:')) {
      sentiment *= 1.1;
    }

    return Math.max(-1, Math.min(1, sentiment));
  }

  /**
   * Calculate confidence based on message characteristics
   */
  private calculateMessageConfidence(message: Api.Message): number {
    let confidence = 0.5; // Base confidence

    // More views = more confidence
    if (message.views) {
      confidence += Math.min(message.views / 10000, 0.2);
    }

    // Forwards indicate valuable content
    if (message.forwards) {
      confidence += Math.min(message.forwards / 100, 0.15);
    }

    // Messages with charts/images often more detailed
    if (message.media) {
      confidence += 0.1;
    }

    // Longer messages with analysis
    const length = message.message?.length || 0;
    if (length > 200) {
      confidence += 0.1;
    }

    return Math.min(confidence, 1);
  }

  /**
   * Try to infer the asset being discussed
   */
  private inferAsset(text: string): string | undefined {
    const lowerText = text.toLowerCase();

    if (lowerText.includes('bitcoin') || lowerText.includes('btc')) return 'BTC';
    if (lowerText.includes('ethereum') || lowerText.includes('eth')) return 'ETH';
    if (lowerText.includes('solana') || lowerText.includes('sol')) return 'SOL';
    if (lowerText.includes('stock') || lowerText.includes('market')) return 'STOCKS';
    if (lowerText.includes('spy') || lowerText.includes('s&p')) return 'SPY';
    if (lowerText.includes('nasdaq') || lowerText.includes('qqq')) return 'QQQ';

    return undefined;
  }

  async shutdown(): Promise<void> {
    if (this.client) {
      await this.client.disconnect();
    }
    this.channelCache.clear();
    this.lastMessageIds.clear();
    this.emit('shutdown', { agent: this.name });
  }

  /**
   * Add channel to watch list
   */
  addChannel(username: string): void {
    if (!this.watchedChannels.includes(username)) {
      this.watchedChannels.push(username);
    }
  }

  /**
   * Remove channel from watch list
   */
  removeChannel(username: string): void {
    this.watchedChannels = this.watchedChannels.filter((c) => c !== username);
    this.channelCache.delete(username);
    this.lastMessageIds.delete(username);
  }

  /**
   * Get current session string (for persistence)
   */
  getSessionString(): string {
    return this.session.save() as unknown as string;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
