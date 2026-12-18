// v4.2.0: one colour scheme for every budget vs actual chart (dashboard, budgets, reports). The legend, the tooltip
// swatch and the bar always use the same colour for the same thing:
//   Budget = grey; Actual within budget (< 85%) = green; near the budget (85% to 100%) = amber; over budget = red.
import type { ReactNode } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { compactMoney, money, pct } from '../format';

export const BUDGET_COLORS = {
  Budget: 'var(--mantine-color-gray-4)',
  Within: 'var(--mantine-color-teal-6)',
  Near: 'var(--mantine-color-orange-5)',
  Over: 'var(--mantine-color-red-6)',
  NoBudget: 'var(--mantine-color-blue-6)',
} as const;
export const NEAR_PCT = 85;

export type Health = 'Within' | 'Near' | 'Over' | 'NoBudget';
/** budget status of an actual against its budget (the server's site status wins when given) */
export function healthOf(actual: number, budget: number, status?: string): Health {
  if (status === 'Over' || status === 'Near' || status === 'Within') return status;
  if (!budget) return actual > 0 ? 'NoBudget' : 'Within';
  const p = (actual / budget) * 100;
  return p > 100 ? 'Over' : p >= NEAR_PCT ? 'Near' : 'Within';
}
export const HEALTH_LABEL: Record<Health, string> = { Within: 'Within budget', Near: `Near budget (${NEAR_PCT}%+)`, Over: 'Over budget', NoBudget: 'No budget set' };

export function Swatch({ color, line, dashed }: { color: string; line?: boolean; dashed?: boolean }) {
  if (line) return <span className="chart-legend-swatch" style={{ height: 0, borderTop: `3px ${dashed ? 'dashed' : 'solid'} ${color}`, borderRadius: 0, width: 16 }} />;
  return <span className="chart-legend-swatch" style={{ background: color }} />;
}

/** the legend for budget vs actual bars, plus any extra series */
export function BudgetLegend({ id, extra = [], noBudget }: { id: string; extra?: { label: string; color: string; line?: boolean; dashed?: boolean }[]; noBudget?: boolean }) {
  const items: { label: string; color: string; line?: boolean; dashed?: boolean }[] = [
    { label: 'Budget', color: BUDGET_COLORS.Budget },
    { label: `Actual within budget (< ${NEAR_PCT}%)`, color: BUDGET_COLORS.Within },
    { label: `Actual near budget (${NEAR_PCT}%+)`, color: BUDGET_COLORS.Near },
    { label: 'Actual over budget', color: BUDGET_COLORS.Over },
    ...(noBudget ? [{ label: 'Actual, no budget set', color: BUDGET_COLORS.NoBudget }] : []),
    ...extra,
  ];
  return (
    <div className="chart-legend" data-chart-legend={id} role="list" aria-label="Chart legend">
      {items.map((i) => (
        <span key={i.label} className="chart-legend-item" role="listitem"><Swatch color={i.color} line={i.line} dashed={i.dashed} />{i.label}</span>
      ))}
    </div>
  );
}

/** tooltip body for one budget vs actual mark: swatches use exactly the bar colours */
export function BudgetTip({ title, budget, actual, status, extra = [], hint }: { title: ReactNode; budget: number; actual: number; status?: string; extra?: [ReactNode, ReactNode, string?][]; hint?: string }) {
  const h = healthOf(actual, budget, status);
  const variance = actual - budget;
  const used = budget ? (actual / budget) * 100 : null;
  const row = (sw: ReactNode, label: ReactNode, value: ReactNode, key: string) => (
    <Group key={key} justify="space-between" gap="lg" wrap="nowrap">
      <Group gap={6} wrap="nowrap">{sw}<Text size="xs">{label}</Text></Group>
      <Text size="xs" fw={600} className="num">{value}</Text>
    </Group>
  );
  return (
    <Box className="chart-tip">
      <Text size="xs" fw={700} mb={4}>{title}</Text>
      {row(<Swatch color={BUDGET_COLORS.Budget} />, 'Budget', money(budget), 'b')}
      {row(<Swatch color={BUDGET_COLORS[h]} />, `Actual (${HEALTH_LABEL[h].toLowerCase()})`, money(actual), 'a')}
      {extra.map(([l, v, c], i) => row(c ? <Swatch color={c} line /> : <span style={{ width: 12 }} />, l, v, `e${i}`))}
      {row(<span style={{ width: 12 }} />, 'Variance', `${variance > 0 ? '+' : ''}${money(variance)}`, 'v')}
      {row(<span style={{ width: 12 }} />, '% of budget used', used === null ? 'no budget' : pct(used, 1), 'p')}
      {hint && <Text size="xs" c="dimmed" mt={4}>{hint}</Text>}
    </Box>
  );
}

/** short money for data labels: 1.2 L, 45.0 K, 3.10 Cr */
export const shortMoney = (v: number) => compactMoney(v).replace('₹', '');
