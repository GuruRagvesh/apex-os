'use client';

// The standalone CRM's /pipeline landing. The route keeps old links working: it sends the person to the fulfilled
// requirements view when they may open it (delivery or requirements access), otherwise to the first Sales CRM page
// they can open. It is a redirect, not a second screen, so nothing is fetched or shown here. The layout above has
// already read the entitlement, so the decision never waits on a request. Published as an exact subpath so the
// route loads only this component, not the whole shell.
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';
import { firstOpenRoute, pipelineTarget } from '../lib/crm-routes';

export default function PipelineRedirect() {
  const router = useRouter();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const target = pipelineTarget(entitlement) ?? firstOpenRoute(entitlement)?.href ?? '/sales-crm/dashboard';

  useEffect(() => {
    router.replace(target);
  }, [router, target]);

  return (
    <div role="status" aria-live="polite" className="p-6 text-sm">
      Opening fulfilled requirements…
    </div>
  );
}
