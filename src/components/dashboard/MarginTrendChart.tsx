"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export interface MarginTrendRow {
  period_month: string;
  respondents: number;
  average_margin_pct: number;
}

export default function MarginTrendChart({ data }: { data: MarginTrendRow[] }) {
  const maxVal = data.reduce(
    (max, row) => Math.max(max, Number(row.average_margin_pct) || 0),
    0
  );
  const yMax = Math.max(22, Math.ceil((maxVal + 4) / 5) * 5);

  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="period_month"
            tick={{ fontSize: 12, fill: "var(--ink-muted)" }}
          />
          <YAxis
            domain={[0, yMax]}
            tickFormatter={(v) => `${v}%`}
            tick={{ fontSize: 12, fill: "var(--ink-muted)" }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border)",
              color: "var(--ink)",
              borderRadius: "10px",
              fontSize: "12px",
            }}
            formatter={(val: number) => [`${val}%`, "Rata-rata Untung"]}
          />
          <Bar
            dataKey="average_margin_pct"
            fill="var(--accent-fg)"
            radius={[6, 6, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
