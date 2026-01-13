import { InsightsPanel } from '@/components/insights/insights-panel';

export const metadata = {
  title: 'Market Insights | Net Worth Dashboard',
  description: 'AI-powered sentiment analysis from social media',
};

export default function InsightsPage() {
  return (
    <main className="container mx-auto p-6">
      <InsightsPanel />
    </main>
  );
}
