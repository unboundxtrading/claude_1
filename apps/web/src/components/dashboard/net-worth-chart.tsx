'use client';

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { NetWorthHistory } from '@/lib/api';
import { formatCompactNumber } from '@/lib/utils';

interface NetWorthChartProps {
  data: NetWorthHistory[];
}

export function NetWorthChart({ data }: NetWorthChartProps) {
  if (data.length === 0) {
    return (
      <div className="h-[300px] flex items-center justify-center text-muted-foreground">
        No historical data available
      </div>
    );
  }

  const chartData = data.map((d) => ({
    date: new Date(d.date).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    }),
    value: d.totalValue,
  }));

  const minValue = Math.min(...data.map((d) => d.totalValue)) * 0.95;
  const maxValue = Math.max(...data.map((d) => d.totalValue)) * 1.05;

  return (
    <ResponsiveContainer width="100%" height={300}>
      <AreaChart
        data={chartData}
        margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
      >
        <defs>
          <linearGradient id="colorValue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="hsl(217.2, 91.2%, 59.8%)" stopOpacity={0.3} />
            <stop offset="95%" stopColor="hsl(217.2, 91.2%, 59.8%)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="hsl(217.2, 32.6%, 17.5%)" />
        <XAxis
          dataKey="date"
          stroke="hsl(215, 20.2%, 65.1%)"
          fontSize={12}
          tickLine={false}
          axisLine={false}
        />
        <YAxis
          stroke="hsl(215, 20.2%, 65.1%)"
          fontSize={12}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value) => formatCompactNumber(value)}
          domain={[minValue, maxValue]}
        />
        <Tooltip
          contentStyle={{
            backgroundColor: 'hsl(222.2, 84%, 4.9%)',
            border: '1px solid hsl(217.2, 32.6%, 17.5%)',
            borderRadius: '8px',
          }}
          labelStyle={{ color: 'hsl(210, 40%, 98%)' }}
          formatter={(value: number) => [
            `$${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`,
            'Net Worth',
          ]}
        />
        <Area
          type="monotone"
          dataKey="value"
          stroke="hsl(217.2, 91.2%, 59.8%)"
          strokeWidth={2}
          fillOpacity={1}
          fill="url(#colorValue)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
