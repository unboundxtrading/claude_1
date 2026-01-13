'use client';

import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip } from 'recharts';
import { formatCurrency } from '@/lib/utils';

interface AllocationChartProps {
  breakdown: Record<string, number>;
}

const COLORS = [
  'hsl(217.2, 91.2%, 59.8%)', // Primary blue
  'hsl(142.1, 76.2%, 36.3%)', // Green
  'hsl(280, 65%, 60%)',       // Purple
  'hsl(38, 92%, 50%)',        // Orange
  'hsl(350, 89%, 60%)',       // Red
  'hsl(180, 70%, 45%)',       // Cyan
  'hsl(60, 70%, 50%)',        // Yellow
];

const ASSET_TYPE_LABELS: Record<string, string> = {
  STOCK: 'Stocks',
  ETF: 'ETFs',
  CRYPTO: 'Crypto',
  STABLECOIN: 'Stablecoins',
  CASH: 'Cash',
  PRIVATE_EQUITY: 'Private Equity',
  BOND: 'Bonds',
  REAL_ESTATE: 'Real Estate',
  OTHER: 'Other',
};

export function AllocationChart({ breakdown }: AllocationChartProps) {
  const data = Object.entries(breakdown)
    .filter(([, value]) => value > 0)
    .map(([type, value]) => ({
      name: ASSET_TYPE_LABELS[type] || type,
      value,
    }))
    .sort((a, b) => b.value - a.value);

  if (data.length === 0) {
    return (
      <div className="h-[300px] flex items-center justify-center text-muted-foreground">
        No allocation data available
      </div>
    );
  }

  const total = data.reduce((sum, item) => sum + item.value, 0);

  return (
    <ResponsiveContainer width="100%" height={300}>
      <PieChart>
        <Pie
          data={data}
          cx="50%"
          cy="50%"
          innerRadius={60}
          outerRadius={100}
          paddingAngle={2}
          dataKey="value"
        >
          {data.map((_, index) => (
            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={{
            backgroundColor: 'hsl(222.2, 84%, 4.9%)',
            border: '1px solid hsl(217.2, 32.6%, 17.5%)',
            borderRadius: '8px',
          }}
          formatter={(value: number) => [
            formatCurrency(value),
            `${((value / total) * 100).toFixed(1)}%`,
          ]}
        />
        <Legend
          layout="vertical"
          align="right"
          verticalAlign="middle"
          formatter={(value: string) => (
            <span style={{ color: 'hsl(210, 40%, 98%)', fontSize: '12px' }}>
              {value}
            </span>
          )}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
