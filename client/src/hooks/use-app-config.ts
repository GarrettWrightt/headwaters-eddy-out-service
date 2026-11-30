import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/queryClient";

export interface AppConfig {
  betaMode: boolean;
  registrationRestricted: boolean;
  previewMode: boolean;
}

const CLOSED_CONFIG: AppConfig = {
  betaMode: false,
  registrationRestricted: true,
  previewMode: false,
};

export function useAppConfig() {
  const query = useQuery<AppConfig>({
    queryKey: ["/api/app-config"],
    queryFn: async ({ signal }) => {
      const value = await fetchJson<AppConfig>("/api/app-config", { signal });
      return {
        betaMode: value?.betaMode === true,
        registrationRestricted: value?.registrationRestricted === true,
        previewMode: value?.previewMode === true,
      };
    },
    staleTime: 60_000,
    retry: 1,
  });

  return {
    ...query,
    config: query.data ?? CLOSED_CONFIG,
    isConfigReady: query.isSuccess || query.isError,
  };
}
