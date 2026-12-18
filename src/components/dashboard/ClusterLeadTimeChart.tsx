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

export interface ClusterLeadTimeRow {
  cluster: string;
  avg_drying_days: number;
  est_fulfillment_days: number;
  weekly_capacity_units: number;
}

export default function ClusterLeadTimeChart({
  data,
}: {
  data: ClusterLeadTimeRow[];
}) {
  return (
    <div className="h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis
            dataKey="cluster"
            tick={{ fill: "var(--ink-muted)", fontSize: 12 }}
          />
          <YAxis unit=" hr" tick={{ fill: "var(--ink-muted)", fontSize: 12 }} />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border)",
              color: "var(--ink)",
              borderRadius: "10px",
              fontSize: "12px",
            }}
          />
          <Bar
            dataKey="est_fulfillment_days"
            name="Perkiraan selesai (hari)"
            fill="var(--accent-fg)"
            radius={[6, 6, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
