// v4.3.0: shared filter pieces for every list page, so filters look and behave the same everywhere.
//  - filters live in the URL (Back restores them; opening a page from the sidebar starts clean)
//  - OrgFilters: Segment / Business unit / Region multi-selects (options = values used in the masters, plus "Not set")
//  - ActiveFilters: one chip per active filter with x to remove it, and Reset
//  - QuickChips: one-click choices (All / In stock / Low / Out), clicking the active one goes back to All
import type { ReactNode } from 'react';
import { Badge, Button, CloseButton, Group, MultiSelect, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconFilterOff } from '@tabler/icons-react';
import type { SetURLSearchParams } from 'react-router-dom';
import { useMasters } from '../data';

export const NOT_SET = '__none';
/** URL key, field, label */
export const ORG_KEYS: [string, 'segment' | 'businessUnit' | 'region', string][] = [['seg', 'segment', 'Segment'], ['bu', 'businessUnit', 'Business unit'], ['region', 'region', 'Region']];
export const listParam = (p: URLSearchParams, k: string) => (p.get(k) || '').split(',').filter(Boolean);
const showValue = (v: string) => (v === NOT_SET ? 'Not set' : v);

/** the org filter part of an API query string ("seg=Residential&region=TN"), '' when none */
export function orgQuery(params: URLSearchParams, extra: string[] = []) {
  const q = new URLSearchParams();
  for (const k of [...ORG_KEYS.map((x) => x[0]), ...extra]) if (params.get(k)) q.set(k, params.get(k)!);
  return q.toString();
}
export const hasOrg = (params: URLSearchParams) => ORG_KEYS.some(([k]) => !!params.get(k));

/** does a site (with effSegment / effBusinessUnit / effRegion) pass the org filters? (client-side lists) */
export function siteMatchesOrg(params: URLSearchParams, site: { effSegment?: string; effBusinessUnit?: string; effRegion?: string } | undefined) {
  for (const [k, field] of ORG_KEYS) {
    const want = listParam(params, k);
    if (!want.length) continue;
    const v = (site as any)?.[`eff${field[0].toUpperCase()}${field.slice(1)}`] || '';
    if (!want.includes(v || NOT_SET)) return false;
  }
  return true;
}

export function OrgFilters({ params, setParams, size = 'sm', w = 170 }: { params: URLSearchParams; setParams: SetURLSearchParams; size?: string; w?: number }) {
  const { org } = useMasters();
  const set = (k: string, v: string[]) => {
    const p = new URLSearchParams(params);
    if (v.length) p.set(k, v.join(','));
    else p.delete(k);
    setParams(p);
  };
  return (
    <>
      {ORG_KEYS.map(([k, field, label]) => (
        <MultiSelect
          key={k}
          size={size}
          w={w}
          placeholder={listParam(params, k).length ? undefined : `${label}: all`}
          aria-label={label}
          data={[...(org[field] || []).map((v) => ({ value: v, label: v })), { value: NOT_SET, label: 'Not set' }]}
          value={listParam(params, k)}
          onChange={(v) => set(k, v)}
          clearable
          searchable
          maxValues={20}
          data-filter={k}
          comboboxProps={{ withinPortal: true }}
        />
      ))}
    </>
  );
}

export interface ChipDef {
  /** URL key */
  key: string;
  label: string;
  /** shown value; default the raw value (comma lists shown joined) */
  format?: (v: string) => ReactNode;
}
export const ORG_CHIPS: ChipDef[] = ORG_KEYS.map(([k, , label]) => ({ key: k, label, format: (v) => v.split(',').map(showValue).join(', ') }));

/**
 * One chip per active filter (x removes it) and Reset (clears every listed filter). Renders nothing when no filter
 * is set. `keep` lists URL keys that Reset must not touch (for example a tab).
 */
export function ActiveFilters({ params, setParams, defs, extra, onReset }: { params: URLSearchParams; setParams: SetURLSearchParams; defs: ChipDef[]; extra?: ReactNode; onReset?: () => void }) {
  const active = defs.filter((d) => params.get(d.key));
  if (!active.length && !extra) return null;
  const drop = (k: string) => {
    const p = new URLSearchParams(params);
    p.delete(k);
    setParams(p);
  };
  const reset = () => {
    const p = new URLSearchParams(params);
    defs.forEach((d) => p.delete(d.key));
    setParams(p);
    onReset?.();
  };
  return (
    <Group gap={6} mb="sm" wrap="wrap" data-active-filters>
      <Text size="xs" c="dimmed" fw={600}>Filters:</Text>
      {active.map((d) => (
        <Badge key={d.key} variant="light" size="lg" radius="sm" tt="none" fw={500} data-chip={d.key}
          rightSection={<CloseButton size="xs" aria-label={`Remove ${d.label} filter`} onClick={() => drop(d.key)} />}>
          {d.label}: {d.format ? d.format(params.get(d.key)!) : params.get(d.key)}
        </Badge>
      ))}
      {extra}
      <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconFilterOff size={13} />} onClick={reset} data-reset-filters>Reset</Button>
    </Group>
  );
}

/** one-click chips; clicking the active chip (other than All) goes back to All */
export function QuickChips({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string; count?: number; color?: string; tip?: string }[]; label?: string }) {
  return (
    <Group gap={6} wrap="wrap" role="group" aria-label={label} data-quick-chips={label}>
      {options.map((o) => {
        const on = o.value === value;
        const chip = (
          <UnstyledButton
            key={o.value}
            onClick={() => onChange(on && o.value !== '' ? '' : o.value)}
            aria-pressed={on}
            data-chip-value={o.value || 'all'}
            className={`quick-chip${on ? ' quick-chip-on' : ''}`}
            style={{ ['--qc' as any]: `var(--mantine-color-${o.color || 'indigo'}-6)`, ['--qc-light' as any]: `var(--mantine-color-${o.color || 'indigo'}-light)` }}
          >
            {o.label}
            {o.count !== undefined && <span className="quick-chip-count">{o.count}</span>}
          </UnstyledButton>
        );
        return o.tip ? <Tooltip key={o.value} label={o.tip} withArrow>{chip}</Tooltip> : chip;
      })}
    </Group>
  );
}
