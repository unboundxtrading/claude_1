'use client';

import { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

interface Signal {
  id: string;
  source: string;
  ticker?: string;
  sentiment: number;
  confidence: number;
  content: string;
  author?: string;
  timestamp: string;
  url?: string;
}

interface AssetInsight {
  ticker: string;
  assetName: string;
  overallSentiment: number;
  signalCount: number;
  recommendation: string;
  reasoning: string;
  confidence: number;
  updatedAt: string;
  signals: Signal[];
}

interface AgentHealth {
  source: string;
  status: string;
  signalCount: number;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export function InsightsPanel() {
  const [insights, setInsights] = useState<AssetInsight[]>([]);
  const [recentSignals, setRecentSignals] = useState<Signal[]>([]);
  const [agentHealth, setAgentHealth] = useState<AgentHealth[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);

  // Fetch status on mount
  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchInsights, 30000);
    return () => clearInterval(interval);
  }, []);

  async function fetchStatus() {
    try {
      const res = await fetch(`${API_URL}/api/insights/status`);
      const data = await res.json();
      setAgentHealth(data.agentHealth || []);
      setIsRunning(data.totalInsights > 0);
    } catch (err) {
      console.error('Failed to fetch status:', err);
    }
  }

  async function fetchInsights() {
    try {
      const [insightsRes, signalsRes] = await Promise.all([
        fetch(`${API_URL}/api/insights`),
        fetch(`${API_URL}/api/insights/signals/recent?limit=20`),
      ]);

      const insightsData = await insightsRes.json();
      const signalsData = await signalsRes.json();

      setInsights(insightsData.insights || []);
      setRecentSignals(signalsData.signals || []);
    } catch (err) {
      console.error('Failed to fetch insights:', err);
    }
  }

  async function startScanning() {
    setLoading(true);
    try {
      await fetch(`${API_URL}/api/insights/start`, { method: 'POST' });
      setIsRunning(true);
      await fetchInsights();
    } catch (err) {
      console.error('Failed to start scanning:', err);
    }
    setLoading(false);
  }

  async function stopScanning() {
    setLoading(true);
    try {
      await fetch(`${API_URL}/api/insights/stop`, { method: 'POST' });
      setIsRunning(false);
    } catch (err) {
      console.error('Failed to stop scanning:', err);
    }
    setLoading(false);
  }

  function getSentimentColor(sentiment: number): string {
    if (sentiment >= 0.3) return 'text-green-500';
    if (sentiment <= -0.3) return 'text-red-500';
    return 'text-gray-500';
  }

  function getSentimentBg(sentiment: number): string {
    if (sentiment >= 0.3) return 'bg-green-500/10';
    if (sentiment <= -0.3) return 'bg-red-500/10';
    return 'bg-gray-500/10';
  }

  function getRecommendationBadge(rec: string): string {
    const badges: Record<string, string> = {
      STRONG_BUY: 'bg-green-600 text-white',
      BUY: 'bg-green-500/20 text-green-400',
      HOLD: 'bg-gray-500/20 text-gray-400',
      SELL: 'bg-red-500/20 text-red-400',
      STRONG_SELL: 'bg-red-600 text-white',
    };
    return badges[rec] || badges.HOLD;
  }

  function formatTimestamp(ts: string): string {
    const date = new Date(ts);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);

    if (minutes < 1) return 'just now';
    if (minutes < 60) return `${minutes}m ago`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
    return date.toLocaleDateString();
  }

  function getSourceIcon(source: string): string {
    const icons: Record<string, string> = {
      twitter: '𝕏',
      telegram: '✈️',
      discord: '💬',
    };
    return icons[source] || '📡';
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Market Insights</h2>
          <p className="text-muted-foreground">
            AI-powered sentiment analysis from social media
          </p>
        </div>
        <div className="flex items-center gap-4">
          {/* Agent Status Indicators */}
          <div className="flex gap-2">
            {agentHealth.map((agent) => (
              <div
                key={agent.source}
                className={`px-2 py-1 rounded text-xs ${
                  agent.status === 'running'
                    ? 'bg-green-500/20 text-green-400'
                    : agent.status === 'error'
                    ? 'bg-red-500/20 text-red-400'
                    : 'bg-gray-500/20 text-gray-400'
                }`}
              >
                {getSourceIcon(agent.source)} {agent.signalCount}
              </div>
            ))}
          </div>
          <Button
            onClick={isRunning ? stopScanning : startScanning}
            disabled={loading}
            variant={isRunning ? 'destructive' : 'default'}
          >
            {loading ? '...' : isRunning ? 'Stop Scanning' : 'Start Scanning'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Insights List */}
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Top Insights</CardTitle>
            </CardHeader>
            <CardContent>
              {insights.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">
                  No insights yet. Start scanning to collect signals.
                </p>
              ) : (
                <div className="space-y-3">
                  {insights.slice(0, 10).map((insight) => (
                    <div
                      key={insight.ticker}
                      className={`p-4 rounded-lg cursor-pointer transition-colors ${
                        selectedTicker === insight.ticker
                          ? 'ring-2 ring-primary'
                          : ''
                      } ${getSentimentBg(insight.overallSentiment)}`}
                      onClick={() => setSelectedTicker(insight.ticker)}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="text-2xl font-bold">
                            {insight.ticker}
                          </div>
                          <div className="text-sm text-muted-foreground">
                            {insight.assetName}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <div
                            className={`text-xl font-bold ${getSentimentColor(
                              insight.overallSentiment
                            )}`}
                          >
                            {insight.overallSentiment > 0 ? '+' : ''}
                            {(insight.overallSentiment * 100).toFixed(0)}%
                          </div>
                          <span
                            className={`px-2 py-1 rounded text-xs font-medium ${getRecommendationBadge(
                              insight.recommendation
                            )}`}
                          >
                            {insight.recommendation.replace('_', ' ')}
                          </span>
                        </div>
                      </div>
                      <div className="mt-2 flex items-center gap-4 text-sm text-muted-foreground">
                        <span>{insight.signalCount} signals</span>
                        <span>
                          {(insight.confidence * 100).toFixed(0)}% confidence
                        </span>
                        <span>{formatTimestamp(insight.updatedAt)}</span>
                      </div>
                      <p className="mt-2 text-sm line-clamp-2">
                        {insight.reasoning}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Recent Signals */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Live Feed</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 max-h-[600px] overflow-y-auto">
                {recentSignals.length === 0 ? (
                  <p className="text-muted-foreground text-center py-4">
                    No signals yet
                  </p>
                ) : (
                  recentSignals.map((signal) => (
                    <div
                      key={signal.id}
                      className="p-3 rounded-lg bg-muted/50 text-sm"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <div className="flex items-center gap-2">
                          <span>{getSourceIcon(signal.source)}</span>
                          {signal.ticker && (
                            <span className="font-bold">${signal.ticker}</span>
                          )}
                        </div>
                        <span
                          className={`font-medium ${getSentimentColor(
                            signal.sentiment
                          )}`}
                        >
                          {signal.sentiment > 0 ? '↑' : signal.sentiment < 0 ? '↓' : '→'}
                          {(Math.abs(signal.sentiment) * 100).toFixed(0)}%
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mb-1">
                        {signal.author} • {formatTimestamp(signal.timestamp)}
                      </p>
                      <p className="line-clamp-2">{signal.content}</p>
                      {signal.url && (
                        <a
                          href={signal.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-400 hover:underline mt-1 block"
                        >
                          View source →
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Selected Insight Detail */}
      {selectedTicker && (
        <Card>
          <CardHeader>
            <CardTitle>
              {selectedTicker} - Detailed Analysis
              <Button
                variant="ghost"
                size="sm"
                className="ml-4"
                onClick={() => setSelectedTicker(null)}
              >
                ✕
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {insights
              .filter((i) => i.ticker === selectedTicker)
              .map((insight) => (
                <div key={insight.ticker} className="space-y-4">
                  <p>{insight.reasoning}</p>
                  <div>
                    <h4 className="font-medium mb-2">Recent Signals</h4>
                    <div className="space-y-2">
                      {insight.signals.slice(0, 5).map((signal) => (
                        <div
                          key={signal.id}
                          className="p-2 rounded bg-muted/30 text-sm"
                        >
                          <div className="flex justify-between">
                            <span>
                              {getSourceIcon(signal.source)} {signal.author}
                            </span>
                            <span
                              className={getSentimentColor(signal.sentiment)}
                            >
                              {(signal.sentiment * 100).toFixed(0)}%
                            </span>
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            {signal.content.slice(0, 200)}...
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
