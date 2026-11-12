'use client';

// The standalone CRM's /pipeline landing was the client directory. The route keeps old links working: it sends the
// person to Clients when they may open it, otherwise to the first Sales CRM page they can open. The layout above
// has already read the entitlement, so the decision never waits on a request. Published as an exact subpath so the
// route loads only this component, not the whole shell.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { firstOpenRoute } from '../lib/crm-routes';

export default function PipelineRedirect() {
  const router = useRouter();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const canOpenClients = Boolean(entitlement?.hasWorkspaceAccess) && (entitlement?.actions ?? []).includes('clients.view');
  const target = canOpenClients ? '/sales-crm/clients' : firstOpenRoute(entitlement)?.href ?? '/sales-crm/dashboard';

  useEffect(() => {
    router.replace(target);
  }, [router, target]);

  return (
    <div role="status" aria-live="polite" className="p-6 text-sm">
      Opening the client directory…
    </div>
  );
}
