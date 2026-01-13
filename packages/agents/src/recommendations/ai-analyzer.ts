import OpenAI from 'openai';
import { MarketSignal, AssetInsight } from '../base/agent';

interface AnalysisResult {
  ticker: string;
  summary: string;
  sentiment: 'bullish' | 'bearish' | 'neutral';
  confidence: number;
  keyPoints: string[];
  risks: string[];
  catalysts: string[];
  suggestedAction: string;
  priceTarget?: {
    short: string;
    medium: string;
  };
}

interface TradeRecommendation {
  ticker: string;
  action: 'BUY' | 'SELL' | 'HOLD';
  conviction: 'HIGH' | 'MEDIUM' | 'LOW';
  entryPrice?: string;
  targetPrice?: string;
  stopLoss?: string;
  timeframe: string;
  reasoning: string;
  risks: string[];
}

/**
 * AI-powered signal analyzer using GPT-4
 */
export class AIAnalyzer {
  private openai: OpenAI;
  private model: string;

  constructor(apiKey: string, model: string = 'gpt-4-turbo-preview') {
    this.openai = new OpenAI({ apiKey });
    this.model = model;
  }

  /**
   * Analyze signals for a specific ticker using AI
   */
  async analyzeSignals(
    ticker: string,
    signals: MarketSignal[],
    context?: {
      currentPrice?: number;
      marketCap?: number;
      sector?: string;
    }
  ): Promise<AnalysisResult> {
    const signalSummary = signals
      .slice(0, 20)
      .map((s) => ({
        source: s.source,
        author: s.author,
        sentiment: s.sentiment > 0 ? 'bullish' : s.sentiment < 0 ? 'bearish' : 'neutral',
        content: s.content.slice(0, 200),
        confidence: s.confidence,
        timestamp: s.timestamp.toISOString(),
      }));

    const prompt = `Analyze these social media signals for ${ticker} and provide a comprehensive analysis.

Signals:
${JSON.stringify(signalSummary, null, 2)}

${context ? `Context:
- Current Price: ${context.currentPrice || 'N/A'}
- Market Cap: ${context.marketCap || 'N/A'}
- Sector: ${context.sector || 'N/A'}` : ''}

Provide analysis in this JSON format:
{
  "summary": "2-3 sentence summary of the overall sentiment and key themes",
  "sentiment": "bullish|bearish|neutral",
  "confidence": 0.0-1.0,
  "keyPoints": ["point1", "point2", "point3"],
  "risks": ["risk1", "risk2"],
  "catalysts": ["catalyst1", "catalyst2"],
  "suggestedAction": "brief action recommendation",
  "priceTarget": {
    "short": "short-term target with reasoning",
    "medium": "medium-term target with reasoning"
  }
}

Consider:
1. Signal source credibility and diversity
2. Consistency of sentiment across sources
3. Specific catalysts or events mentioned
4. Unusual activity or divergence from market
5. Historical accuracy of similar signals`;

    const response = await this.openai.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content:
            'You are a financial analyst specializing in sentiment analysis and market signals. Provide objective, data-driven analysis. Always respond with valid JSON.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
      response_format: { type: 'json_object' },
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No response from AI');
    }

    const analysis = JSON.parse(content);

    return {
      ticker,
      ...analysis,
    };
  }

  /**
   * Generate trade recommendation based on signals and analysis
   */
  async generateRecommendation(
    ticker: string,
    signals: MarketSignal[],
    insight: AssetInsight,
    portfolio?: {
      currentPosition?: number;
      averageCost?: number;
      portfolioPercent?: number;
    }
  ): Promise<TradeRecommendation> {
    const prompt = `Generate a trade recommendation for ${ticker} based on this data:

Sentiment Analysis:
- Overall Sentiment: ${insight.overallSentiment.toFixed(2)}
- Signal Count: ${insight.signalCount}
- Current Recommendation: ${insight.recommendation}
- Confidence: ${insight.confidence.toFixed(2)}

Recent Signals Summary:
${insight.signals
  .slice(0, 10)
  .map((s) => `- [${s.source}] ${s.author}: ${s.content.slice(0, 100)}... (sentiment: ${s.sentiment.toFixed(2)})`)
  .join('\n')}

${
  portfolio
    ? `Current Portfolio Position:
- Current Position: ${portfolio.currentPosition || 'None'}
- Average Cost: ${portfolio.averageCost || 'N/A'}
- Portfolio %: ${portfolio.portfolioPercent || 0}%`
    : ''
}

Provide a trade recommendation in this JSON format:
{
  "action": "BUY|SELL|HOLD",
  "conviction": "HIGH|MEDIUM|LOW",
  "entryPrice": "suggested entry price or range",
  "targetPrice": "target price",
  "stopLoss": "stop loss level",
  "timeframe": "suggested holding period",
  "reasoning": "detailed reasoning for the recommendation",
  "risks": ["risk1", "risk2", "risk3"]
}

Consider:
1. Current portfolio exposure (if any)
2. Risk/reward ratio
3. Market conditions implied by signals
4. Appropriate position sizing`;

    const response = await this.openai.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content:
            'You are a portfolio manager providing trade recommendations. Be conservative with risk and always include stop losses. Respond with valid JSON.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
      response_format: { type: 'json_object' },
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No response from AI');
    }

    const recommendation = JSON.parse(content);

    return {
      ticker,
      ...recommendation,
    };
  }

  /**
   * Generate daily market brief
   */
  async generateMarketBrief(insights: AssetInsight[]): Promise<string> {
    const topBullish = insights
      .filter((i) => i.overallSentiment > 0)
      .slice(0, 5);
    const topBearish = insights
      .filter((i) => i.overallSentiment < 0)
      .slice(0, 5);

    const prompt = `Generate a concise daily market brief based on social sentiment data.

Most Bullish Assets:
${topBullish.map((i) => `- ${i.ticker}: sentiment ${(i.overallSentiment * 100).toFixed(0)}%, ${i.signalCount} signals`).join('\n')}

Most Bearish Assets:
${topBearish.map((i) => `- ${i.ticker}: sentiment ${(i.overallSentiment * 100).toFixed(0)}%, ${i.signalCount} signals`).join('\n')}

Write a brief (3-4 paragraphs) covering:
1. Overall market sentiment theme
2. Key bullish opportunities and why
3. Caution areas and risks
4. Summary and suggested focus areas

Write in a professional but accessible tone.`;

    const response = await this.openai.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content:
            'You are a financial market analyst writing a daily sentiment brief. Be concise, objective, and actionable.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.5,
    });

    return response.choices[0]?.message?.content || 'Unable to generate brief.';
  }

  /**
   * Analyze divergence between social sentiment and price action
   */
  async analyzeDivergence(
    ticker: string,
    sentiment: number,
    priceChange24h: number,
    priceChange7d: number
  ): Promise<{
    hasDivergence: boolean;
    type: 'bullish_divergence' | 'bearish_divergence' | 'none';
    analysis: string;
    opportunity: string;
  }> {
    // Detect divergence
    const sentimentDirection = sentiment > 0.1 ? 'bullish' : sentiment < -0.1 ? 'bearish' : 'neutral';
    const priceDirection = priceChange24h > 2 ? 'up' : priceChange24h < -2 ? 'down' : 'flat';

    const hasDivergence =
      (sentimentDirection === 'bullish' && priceDirection === 'down') ||
      (sentimentDirection === 'bearish' && priceDirection === 'up');

    if (!hasDivergence) {
      return {
        hasDivergence: false,
        type: 'none',
        analysis: 'Sentiment and price action are aligned.',
        opportunity: 'No divergence opportunity detected.',
      };
    }

    const prompt = `Analyze this sentiment-price divergence for ${ticker}:

- Social Sentiment: ${(sentiment * 100).toFixed(0)}% (${sentimentDirection})
- 24h Price Change: ${priceChange24h.toFixed(2)}%
- 7d Price Change: ${priceChange7d.toFixed(2)}%

The sentiment is ${sentimentDirection} but price is moving ${priceDirection}.

Explain:
1. What could cause this divergence?
2. Is this likely a leading indicator?
3. What should traders watch for?
4. Potential opportunity or trap?`;

    const response = await this.openai.chat.completions.create({
      model: this.model,
      messages: [
        {
          role: 'system',
          content:
            'You are a technical analyst specializing in sentiment divergence analysis.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.4,
    });

    const analysis = response.choices[0]?.message?.content || '';

    return {
      hasDivergence: true,
      type: sentimentDirection === 'bullish' ? 'bullish_divergence' : 'bearish_divergence',
      analysis,
      opportunity:
        sentimentDirection === 'bullish'
          ? 'Potential accumulation opportunity if sentiment is a leading indicator.'
          : 'Potential distribution - consider taking profits or hedging.',
    };
  }
}
