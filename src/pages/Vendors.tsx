import { Text } from '@mantine/core';
import { useMasters } from '../data';
import MasterPage from '../components/MasterPage';
import MastersTabs from '../components/MastersTabs';

export default function Vendors() {
  const { vendors, reload } = useMasters();
  return (
    <>
    <MastersTabs />
    <MasterPage
      title="Vendors"
      subtitle="Suppliers of uniforms, shoes and accessories"
      collection="vendors"
      singular="Vendor"
      data={vendors}
      reload={reload}
      searchKeys={['name', 'contact', 'phone', 'email', 'gst']}
      columns={[
        { key: 'name', label: 'Vendor', render: (s) => <Text size="sm" fw={500}>{s.name}</Text> },
        { key: 'contact', label: 'Contact person' },
        { key: 'phone', label: 'Phone' },
        { key: 'email', label: 'Email' },
        { key: 'gst', label: 'GSTIN' },
      ]}
      fields={[
        { key: 'name', label: 'Vendor name', required: true, span: 2 },
        { key: 'contact', label: 'Contact person' },
        { key: 'phone', label: 'Phone' },
        { key: 'email', label: 'Email' },
        { key: 'gst', label: 'GSTIN' },
      ]}
    />
    </>
  );
}
