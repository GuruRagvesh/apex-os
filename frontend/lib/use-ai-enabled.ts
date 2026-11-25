import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@apex/shared-auth';

export function useAiEnabled(): boolean {
  const { data, isSuccess } = useQuery({
    queryKey: ['runtime-features'],
    queryFn: () => unwrap<{ aiEnabled: boolean }>(api.get('/health/features')),
    retry: false,
  });

  return isSuccess && data.aiEnabled === true;
}
