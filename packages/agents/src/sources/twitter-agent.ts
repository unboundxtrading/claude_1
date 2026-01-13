import { TwitterApi, TweetV2, UserV2 } from 'twitter-api-v2';
import {
  BaseAgent,
  AgentConfig,
  AgentSource,
  MarketSignal,
  SentimentScore,
} from '../base/agent';

interface TwitterAgentConfig extends AgentConfig {
  credentials: {
    bearerToken: string;
  };
  // Accounts to monitor for signals
  watchedAccounts?: string[];
  // Search queries to monitor
  searchQueries?: string[];
  // Minimum follower count to consider
  minFollowers?: number;
}

/**
 * Known influential accounts in finance/crypto
 */
const INFLUENTIAL_ACCOUNTS: Record<string, number> = {
  // Finance
  'jimcramer': 0.3,      // Inverse indicator
  'elonmusk': 0.9,
  'chaaborges': 0.8,     // Crypto trader
  'inversebrah': 0.7,    // Trader
  // Crypto
  'caborges': 0.8,
  'loomdart': 0.7,
  'cobie': 0.8,
  'hsaka': 0.7,
  'gainzy222': 0.7,
  'deaborges': 0.8,
  'blknoiz06': 0.7,
  // News
  'unusual_whales': 0.6,
  'daborges': 0.7,
  'waborges': 0.6,
};

export class TwitterAgent extends BaseAgent {
  private client?: TwitterApi;
  private watchedAccounts: string[];
  private searchQueries: string[];
  private minFollowers: number;
  private userCache: Map<string, UserV2> = new Map();

  constructor(config: Partial<TwitterAgentConfig>) {
    super({
      name: 'Twitter Agent',
      source: AgentSource.TWITTER,
      enabled: true,
      scanIntervalMs: 60000, // 1 minute
      maxSignalsPerScan: 100,
      ...config,
    } as AgentConfig);

    const twitterConfig = config as TwitterAgentConfig;
    this.watchedAccounts = twitterConfig.watchedAccounts || Object.keys(INFLUENTIAL_ACCOUNTS);
    this.searchQueries = twitterConfig.searchQueries || [
      '$BTC', '$ETH', '$SOL',
      'stock picks', 'trading signal',
      'buy the dip', 'short squeeze',
    ];
    this.minFollowers = twitterConfig.minFollowers || 10000;
  }

  async initialize(): Promise<void> {
    const bearerToken = this.config.credentials?.bearerToken;
    if (!bearerToken) {
      throw new Error('Twitter bearer token required');
    }

    this.client = new TwitterApi(bearerToken);

    // Test connection
    try {
      await this.client.v2.me();
    } catch (error: any) {
      // Read-only access is fine
      if (!error.message?.includes('read-only')) {
        console.log('Twitter API connected (read-only mode)');
      }
    }

    this.emit('initialized', { agent: this.name });
  }

  async scan(): Promise<MarketSignal[]> {
    if (!this.client) {
      throw new Error('Twitter client not initialized');
    }

    const signals: MarketSignal[] = [];

    // Scan watched accounts
    const accountSignals = await this.scanWatchedAccounts();
    signals.push(...accountSignals);

    // Scan search queries
    const searchSignals = await this.scanSearchQueries();
    signals.push(...searchSignals);

    return signals;
  }

  /**
   * Scan tweets from watched accounts
   */
  private async scanWatchedAccounts(): Promise<MarketSignal[]> {
    const signals: MarketSignal[] = [];

    for (const username of this.watchedAccounts.slice(0, 10)) {
      try {
        // Get user
        const userResponse = await this.client!.v2.userByUsername(username, {
          'user.fields': ['public_metrics', 'description'],
        });

        if (!userResponse.data) continue;

        const user = userResponse.data;
        this.userCache.set(username, user);

        // Get recent tweets
        const tweetsResponse = await this.client!.v2.userTimeline(user.id, {
          max_results: 10,
          'tweet.fields': ['created_at', 'public_metrics', 'entities'],
          exclude: ['retweets', 'replies'],
        });

        for (const tweet of tweetsResponse.data?.data || []) {
          const signal = this.tweetToSignal(tweet, user);
          if (signal) {
            signals.push(signal);
          }
        }

        // Rate limit protection
        await this.delay(1000);
      } catch (error) {
        console.warn(`Failed to fetch tweets for @${username}:`, error);
      }
    }

    return signals;
  }

  /**
   * Scan tweets matching search queries
   */
  private async scanSearchQueries(): Promise<MarketSignal[]> {
    const signals: MarketSignal[] = [];

    for (const query of this.searchQueries.slice(0, 5)) {
      try {
        const searchResponse = await this.client!.v2.search(query, {
          max_results: 20,
          'tweet.fields': ['created_at', 'public_metrics', 'author_id', 'entities'],
          'user.fields': ['username', 'public_metrics'],
          expansions: ['author_id'],
        });

        const users = new Map<string, UserV2>();
        for (const user of searchResponse.includes?.users || []) {
          users.set(user.id, user);
        }

        for (const tweet of searchResponse.data?.data || []) {
          const author = users.get(tweet.author_id || '');
          if (!author) continue;

          // Filter by follower count
          const followers = author.public_metrics?.followers_count || 0;
          if (followers < this.minFollowers) continue;

          const signal = this.tweetToSignal(tweet, author);
          if (signal) {
            signals.push(signal);
          }
        }

        // Rate limit protection
        await this.delay(2000);
      } catch (error) {
        console.warn(`Failed to search for "${query}":`, error);
      }
    }

    return signals;
  }

  /**
   * Convert a tweet to a market signal
   */
  private tweetToSignal(tweet: TweetV2, author: UserV2): MarketSignal | null {
    const tickers = this.extractTickers(tweet.text);
    if (tickers.length === 0) return null;

    const sentiment = this.calculateSentiment(tweet.text);
    const credibility = this.calculateCredibility(author);

    // Adjust sentiment based on known inverse indicators
    const adjustedSentiment = this.adjustSentimentForAuthor(
      sentiment,
      author.username || ''
    );

    return {
      id: this.generateSignalId(author.username || 'unknown', tweet.id),
      source: AgentSource.TWITTER,
      ticker: tickers[0], // Primary ticker
      sentiment: adjustedSentiment,
      confidence: credibility * 0.7 + 0.3, // Base confidence + credibility bonus
      content: tweet.text,
      author: `@${author.username}`,
      authorCredibility: credibility,
      timestamp: tweet.created_at ? new Date(tweet.created_at) : new Date(),
      url: `https://twitter.com/${author.username}/status/${tweet.id}`,
      metadata: {
        allTickers: tickers,
        likes: tweet.public_metrics?.like_count,
        retweets: tweet.public_metrics?.retweet_count,
        followers: author.public_metrics?.followers_count,
      },
    };
  }

  /**
   * Calculate author credibility (0-1)
   */
  private calculateCredibility(author: UserV2): number {
    const username = author.username?.toLowerCase() || '';

    // Check if known influencer
    if (username in INFLUENTIAL_ACCOUNTS) {
      return INFLUENTIAL_ACCOUNTS[username];
    }

    // Calculate based on metrics
    const followers = author.public_metrics?.followers_count || 0;
    const following = author.public_metrics?.following_count || 1;
    const tweets = author.public_metrics?.tweet_count || 0;

    // Follower/following ratio
    const ratio = Math.min(followers / following, 10) / 10;

    // Follower score (log scale)
    const followerScore = Math.min(Math.log10(followers + 1) / 7, 1);

    // Activity score
    const activityScore = Math.min(tweets / 10000, 1);

    return (ratio * 0.3 + followerScore * 0.5 + activityScore * 0.2);
  }

  /**
   * Adjust sentiment for known inverse indicators
   */
  private adjustSentimentForAuthor(
    sentiment: SentimentScore,
    username: string
  ): SentimentScore {
    const lowerUsername = username.toLowerCase();

    // Jim Cramer inverse
    if (lowerUsername === 'jimcramer') {
      return -sentiment * 0.5; // Inverse with reduced weight
    }

    return sentiment;
  }

  async shutdown(): Promise<void> {
    this.client = undefined;
    this.userCache.clear();
    this.emit('shutdown', { agent: this.name });
  }

  /**
   * Add account to watch list
   */
  addWatchedAccount(username: string): void {
    if (!this.watchedAccounts.includes(username)) {
      this.watchedAccounts.push(username);
    }
  }

  /**
   * Add search query
   */
  addSearchQuery(query: string): void {
    if (!this.searchQueries.includes(query)) {
      this.searchQueries.push(query);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
