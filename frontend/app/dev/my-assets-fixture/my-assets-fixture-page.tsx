'use client';

// DEV ONLY. The design's sample employee (invented names and items, copied from
// the design file), shown with the design's own top bar so the whole page can be
// compared pixel for pixel. Sending does nothing.
import { hrFont } from '@/components/hr-management/hr-font';
import { MyAssetsView, type MyAssetsData } from '@/components/hr-management/assets/my-assets';

const DATA: MyAssetsData = {
  me: { name: 'Aarav S.', designation: 'Trainer', department: 'Corporate Training', employeeCode: 'OWN0010', manager: 'Meera J.' },
  items: [
    { assetId: 'f1', tag: 'TE-LAP-001', type: 'Laptop', brandModel: 'Dell Vostro 3520', spec: 'i5 12th gen · 16 GB · 512 GB SSD', since: '13 Jan 2026', inRepair: false },
    { assetId: 'f2', tag: 'TE-MON-001', type: 'Monitor', brandModel: 'Dell 22MP410', spec: '27" · QHD', since: '08 Dec 2025', inRepair: false },
    { assetId: 'f3', tag: 'TE-MOB-001', type: 'Mobile', brandModel: 'Honor A14', spec: null, since: '31 Aug 2026', inRepair: false },
    { assetId: 'f4', tag: 'TE-SIM-001', type: 'SIM', brandModel: 'Airtel Postpaid ₹399', spec: null, since: '20 Sept 2026', inRepair: false },
    { assetId: 'f5', tag: 'TE-MS-001', type: 'Mouse', brandModel: 'Logitech B100', spec: 'Wired', since: '27 May 2026', inRepair: false },
    { assetId: 'f6', tag: 'TE-PC-001', type: 'Desktop PC', brandModel: 'Zotac Gaming PC i5-14600K', spec: 'i5 14th gen · 32 GB · 954 GB SSD', since: '01 Oct 2026', inRepair: false },
  ],
  types: ['Laptop', 'Desktop PC', 'Monitor', 'Keyboard', 'Mouse', 'Headset', 'Cables', 'Charger', 'Mobile', 'SIM'],
  handler: null,
  requests: [],
};

export function MyAssetsFixturePage() {
  return (
    <div className={hrFont.variable}>
      <style>{'html,body{margin:0;background:#F6F7F3}'}</style>
      <MyAssetsView data={DATA} top onSend={async () => ({ ticketCode: 'TKT-0000' })} />
    </div>
  );
}
