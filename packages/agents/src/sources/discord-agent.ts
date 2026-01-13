import {
  Client,
  GatewayIntentBits,
  Message,
  TextChannel,
  Partials,
} from 'discord.js';
import {
  BaseAgent,
  AgentConfig,
  AgentSource,
  MarketSignal,
} from '../base/agent';

interface DiscordAgentConfig extends AgentConfig {
  credentials: {
    botToken: string;
  };
  // Guild (server) IDs to monitor
  watchedGuilds?: string[];
  // Channel IDs to monitor (optional, monitors all text channels if not specified)
  watchedChannels?: string[];
  // Channel name patterns to monitor
  channelPatterns?: string[];
}

export class DiscordAgent extends BaseAgent {
  private client?: Client;
  private watchedGuilds: string[];
  private watchedChannels: string[];
  private channelPatterns: string[];
  private messageQueue: Message[] = [];
  private isProcessing: boolean = false;

  constructor(config: Partial<DiscordAgentConfig>) {
    super({
      name: 'Discord Agent',
      source: AgentSource.DISCORD,
      enabled: true,
      scanIntervalMs: 10000, // 10 seconds (Discord pushes messages)
      maxSignalsPerScan: 50,
      ...config,
    } as AgentConfig);

    const discordConfig = config as DiscordAgentConfig;
    this.watchedGuilds = discordConfig.watchedGuilds || [];
    this.watchedChannels = discordConfig.watchedChannels || [];
    this.channelPatterns = discordConfig.channelPatterns || [
      'trading', 'signals', 'calls', 'alpha', 'picks',
      'crypto', 'stocks', 'analysis', 'discussion',
    ];
  }

  async initialize(): Promise<void> {
    const botToken = this.config.credentials?.botToken;
    if (!botToken) {
      throw new Error('Discord bot token required');
    }

    this.client = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
      partials: [Partials.Message, Partials.Channel],
    });

    // Set up message listener
    this.client.on('messageCreate', (message) => {
      this.handleMessage(message);
    });

    // Ready event
    this.client.once('ready', () => {
      console.log(`Discord bot logged in as ${this.client?.user?.tag}`);
      this.emit('initialized', { agent: this.name });
    });

    // Error handling
    this.client.on('error', (error) => {
      console.error('Discord client error:', error);
      this.emit('error', { agent: this.name, error });
    });

    // Login
    await this.client.login(botToken);
  }

  /**
   * Handle incoming Discord message
   */
  private handleMessage(message: Message): void {
    // Ignore bot messages
    if (message.author.bot) return;

    // Check if we're monitoring this guild
    if (
      this.watchedGuilds.length > 0 &&
      message.guild &&
      !this.watchedGuilds.includes(message.guild.id)
    ) {
      return;
    }

    // Check if we're monitoring this channel specifically
    if (
      this.watchedChannels.length > 0 &&
      !this.watchedChannels.includes(message.channel.id)
    ) {
      // Check channel name patterns
      if (!this.matchesChannelPattern(message.channel)) {
        return;
      }
    }

    // Add to queue for processing
    this.messageQueue.push(message);

    // Emit real-time signal
    const signal = this.messageToSignal(message);
    if (signal) {
      this.emit('signal', signal);
    }
  }

  /**
   * Check if channel matches our patterns
   */
  private matchesChannelPattern(channel: any): boolean {
    const channelName = (channel.name || '').toLowerCase();

    return this.channelPatterns.some((pattern) =>
      channelName.includes(pattern.toLowerCase())
    );
  }

  /**
   * Scan processes queued messages (Discord is push-based)
   */
  async scan(): Promise<MarketSignal[]> {
    if (this.isProcessing) return [];

    this.isProcessing = true;
    const signals: MarketSignal[] = [];

    // Process queued messages
    while (this.messageQueue.length > 0) {
      const message = this.messageQueue.shift();
      if (!message) continue;

      const signal = this.messageToSignal(message);
      if (signal) {
        signals.push(signal);
      }
    }

    this.isProcessing = false;
    return signals;
  }

  /**
   * Convert Discord message to market signal
   */
  private messageToSignal(message: Message): MarketSignal | null {
    const text = message.content;
    if (!text || text.length < 10) return null;

    const tickers = this.extractTickers(text);
    const sentiment = this.calculateDiscordSentiment(text, message);

    // Skip low-quality messages
    if (sentiment === 0 && tickers.length === 0) return null;

    const confidence = this.calculateMessageConfidence(message);

    const guildName = message.guild?.name || 'DM';
    const channelName = (message.channel as TextChannel).name || 'unknown';

    return {
      id: this.generateSignalId(`${message.guildId}-${message.channelId}`, message.id),
      source: AgentSource.DISCORD,
      ticker: tickers[0],
      asset: tickers.length === 0 ? this.inferAsset(text) : undefined,
      sentiment,
      confidence,
      content: text.slice(0, 500),
      author: `${message.author.username}#${message.author.discriminator}`,
      authorCredibility: this.calculateAuthorCredibility(message),
      timestamp: message.createdAt,
      url: message.url,
      metadata: {
        allTickers: tickers,
        guild: guildName,
        channel: channelName,
        reactions: message.reactions.cache.size,
        hasAttachments: message.attachments.size > 0,
        hasEmbeds: message.embeds.length > 0,
        mentionsCount: message.mentions.users.size,
      },
    };
  }

  /**
   * Enhanced sentiment for Discord messages
   */
  private calculateDiscordSentiment(text: string, message: Message): number {
    let sentiment = this.calculateSentiment(text);

    // Discord-specific emoji patterns
    const emojiMap: Record<string, number> = {
      '🚀': 0.15,
      '🔥': 0.1,
      '💎': 0.1,
      '🙌': 0.1,
      '📈': 0.15,
      '💰': 0.1,
      '🐂': 0.15,  // Bull
      '📉': -0.15,
      '🔴': -0.1,
      '⚠️': -0.1,
      '🐻': -0.15, // Bear
      '💀': -0.1,
      '😱': -0.1,
    };

    for (const [emoji, value] of Object.entries(emojiMap)) {
      if (text.includes(emoji)) {
        sentiment += value;
      }
    }

    // Reactions analysis
    for (const [, reaction] of message.reactions.cache) {
      const emojiName = reaction.emoji.name || '';
      if (emojiName in emojiMap) {
        sentiment += emojiMap[emojiName] * 0.5 * Math.min(reaction.count, 10);
      }
    }

    // Check for charts/technical analysis
    if (message.attachments.size > 0 || message.embeds.length > 0) {
      // Images often indicate more serious analysis
      sentiment *= 1.1;
    }

    return Math.max(-1, Math.min(1, sentiment));
  }

  /**
   * Calculate message confidence
   */
  private calculateMessageConfidence(message: Message): number {
    let confidence = 0.4; // Base confidence

    // Reactions indicate community validation
    const reactionCount = message.reactions.cache.reduce(
      (sum, r) => sum + r.count,
      0
    );
    confidence += Math.min(reactionCount / 50, 0.2);

    // Attachments (charts, etc.)
    if (message.attachments.size > 0) {
      confidence += 0.15;
    }

    // Message length (more detailed analysis)
    if (message.content.length > 200) {
      confidence += 0.1;
    }

    // Embeds (links to tradingview, etc.)
    if (message.embeds.length > 0) {
      confidence += 0.1;
    }

    return Math.min(confidence, 1);
  }

  /**
   * Calculate author credibility
   */
  private calculateAuthorCredibility(message: Message): number {
    let credibility = 0.3; // Base

    // Check for special roles
    if (message.member) {
      const roles = message.member.roles.cache;

      // Look for credibility-boosting roles
      const credibleRoles = ['mod', 'admin', 'vip', 'verified', 'trader', 'analyst', 'og'];
      for (const [, role] of roles) {
        if (credibleRoles.some((r) => role.name.toLowerCase().includes(r))) {
          credibility += 0.2;
          break;
        }
      }

      // Server owner
      if (message.guild?.ownerId === message.author.id) {
        credibility += 0.3;
      }
    }

    // Account age (proxy via ID snowflake)
    const accountAge = Date.now() - Number((BigInt(message.author.id) >> 22n) + 1420070400000n);
    const yearsOld = accountAge / (365 * 24 * 60 * 60 * 1000);
    credibility += Math.min(yearsOld / 5, 0.2);

    return Math.min(credibility, 1);
  }

  /**
   * Infer asset from text
   */
  private inferAsset(text: string): string | undefined {
    const lowerText = text.toLowerCase();

    if (lowerText.includes('bitcoin') || lowerText.includes('btc')) return 'BTC';
    if (lowerText.includes('ethereum') || lowerText.includes('eth')) return 'ETH';
    if (lowerText.includes('solana') || lowerText.includes('sol')) return 'SOL';

    return undefined;
  }

  async shutdown(): Promise<void> {
    if (this.client) {
      this.client.destroy();
    }
    this.messageQueue = [];
    this.emit('shutdown', { agent: this.name });
  }

  /**
   * Join a guild to monitor
   */
  addGuild(guildId: string): void {
    if (!this.watchedGuilds.includes(guildId)) {
      this.watchedGuilds.push(guildId);
    }
  }

  /**
   * Add specific channel to monitor
   */
  addChannel(channelId: string): void {
    if (!this.watchedChannels.includes(channelId)) {
      this.watchedChannels.push(channelId);
    }
  }

  /**
   * Get list of guilds the bot is in
   */
  getGuilds(): Array<{ id: string; name: string; memberCount: number }> {
    if (!this.client) return [];

    return this.client.guilds.cache.map((guild) => ({
      id: guild.id,
      name: guild.name,
      memberCount: guild.memberCount,
    }));
  }

  /**
   * Get text channels in a guild
   */
  getGuildChannels(guildId: string): Array<{ id: string; name: string }> {
    if (!this.client) return [];

    const guild = this.client.guilds.cache.get(guildId);
    if (!guild) return [];

    return guild.channels.cache
      .filter((c) => c.type === 0) // Text channels
      .map((c) => ({ id: c.id, name: c.name }));
  }
}
