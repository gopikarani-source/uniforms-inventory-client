import { useMemo } from 'react';
import { Select, SimpleGrid, Text } from '@mantine/core';
import { useMasters } from '../data';
import { money } from '../format';

export interface HierarchyValue {
  customerCode?: string;
  siteId?: string;
  contractCode?: string;
  opManager?: string;
  siteManager?: string;
}

// Cascading Customer -> Site -> Contract. OP manager is filled from the contract (or site) and can be changed.
export default function Hierarchy({ value, onChange, required = true }: { value: HierarchyValue; onChange: (patch: HierarchyValue) => void; required?: boolean }) {
  const { sites, customers, omNames, siteById } = useMasters();
  const usable = useMemo(() => sites.filter((s) => s.active !== false || s.id === value.siteId), [sites, value.siteId]);

  const customerOptions = useMemo(() => {
    const withSites = new Set(usable.map((s) => s.customerCode).filter(Boolean));
    return customers.filter((c) => withSites.has(c.code)).map((c) => ({ value: c.code, label: c.name })).sort((a, b) => a.label.localeCompare(b.label));
  }, [customers, usable]);

  const siteOptions = useMemo(
    () => usable
      .filter((s) => !value.customerCode || s.customerCode === value.customerCode)
      .map((s) => ({ value: s.id, label: s.name + (s.siteCode ? ` · ${s.siteCode}` : '') }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    [usable, value.customerCode],
  );

  const site = value.siteId ? siteById.get(value.siteId) : undefined;
  const contracts = (site?.contracts || []).filter((c) => c.active !== false || c.code === value.contractCode);
  const contract = contracts.find((c) => c.code === value.contractCode);

  const pickSite = (id: string | null) => {
    const s = id ? siteById.get(id) : undefined;
    const active = (s?.contracts || []).filter((c) => c.active !== false);
    const c = active.length === 1 ? active[0] : undefined;
    onChange({ siteId: id || undefined, customerCode: s?.customerCode || value.customerCode, contractCode: c?.code, opManager: c?.opManager || s?.opManager || '', siteManager: s?.siteManager || '' });
  };
  const pickContract = (code: string | null) => {
    const c = contracts.find((x) => x.code === code);
    onChange({ contractCode: code || undefined, opManager: c?.opManager || site?.opManager || value.opManager || '' });
  };

  return (
    <>
      <Select
        label="Customer"
        placeholder="All customers"
        data={customerOptions}
        value={value.customerCode || null}
        onChange={(v) => onChange({
          customerCode: v || undefined,
          ...(v && site && site.customerCode !== v ? { siteId: undefined, contractCode: undefined, opManager: '', siteManager: '' } : {}),
        })}
        searchable
        clearable
      />
      <Select
        label="Site"
        placeholder="Search site"
        data={siteOptions}
        value={value.siteId || null}
        onChange={pickSite}
        searchable
        required={required}
        nothingFoundMessage="No site found. Add it under Masters > Sites."
        maxDropdownHeight={300}
      />
      <SimpleGrid cols={{ base: 1, xs: 2 }}>
        <Select
          label="Contract"
          placeholder={site ? (contracts.length ? 'Choose contract' : 'No contracts') : 'Choose a site first'}
          data={contracts.map((c) => ({ value: c.code, label: c.name }))}
          value={value.contractCode || null}
          onChange={pickContract}
          disabled={!site || !contracts.length}
          searchable
          clearable
        />
        <Select
          label="OP manager"
          placeholder="Auto from contract"
          data={[...new Set([...(value.opManager ? [value.opManager] : []), ...omNames])]}
          value={value.opManager || null}
          onChange={(v) => onChange({ opManager: v || '' })}
          searchable
          clearable
        />
      </SimpleGrid>
      {contract && (
        <Text size="xs" c="dimmed" mt={-6}>
          {contract.code} · budget {money(contract.monthlyBudget)}/month{contract.approvedPoHeadcount ? ` (${contract.approvedPoHeadcount} HC)` : ''}
        </Text>
      )}
    </>
  );
}
