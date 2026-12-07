import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { CheckoutTurn } from "@getpaseo/protocol/messages";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useFetchQuery } from "@/data/query";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { checkoutTurnsQueryKey } from "@/git/query-keys";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { useSessionStore, type SessionState } from "@/stores/session-store";
import { normalizeWorkspacePath } from "@/utils/workspace-identity";

// Turn starts and ends refresh the list (useTurnsFreshness), so this only bounds how
// long a list fetched before a reconnect can linger.
const CHECKOUT_TURNS_STALE_TIME = 30_000;
// The daemon captures a turn's checkpoints shortly after the turn starts or ends, so a
// fetch right at the change can miss them; these follow-ups pick them up.
const TURN_CAPTURE_SETTLE_MS = 3_000;

interface UseCheckoutTurnsQueryOptions {
  serverId: string;
  cwd: string;
  limit: number;
  enabled?: boolean;
}

export type CheckoutTurnsQueryResult =
  | { status: "unsupported" }
  | { status: "idle" }
  | { status: "connecting" }
  | { status: "loading" }
  | { status: "error"; error: Error }
  | { status: "loaded"; turns: CheckoutTurn[] };

export function useCheckoutTurnsQuery({
  serverId,
  cwd,
  limit,
  enabled = true,
}: UseCheckoutTurnsQueryOptions): CheckoutTurnsQueryResult {
  const retainedPanelActive = useRetainedPanelActive();
  const queryEnabledByCaller = enabled && retainedPanelActive;
  const client = useHostRuntimeClient(serverId);
  const isConnected = useHostRuntimeIsConnected(serverId);
  // COMPAT(checkoutTurns): added after v0.20.1, remove gate after 2027-06-07.
  // Single capability-detection site; downstream reads a clean load-state union.
  // A host with turn snapshots switched off records none, so it reads as unsupported too.
  const featurePresent = useHostFeature(serverId, "checkoutTurns");
  const { config } = useDaemonConfig(serverId);
  const capabilityPresent = featurePresent && config?.turnCheckpoints !== false;
  const canFetch = Boolean(cwd) && Boolean(client) && isConnected;
  const queryEnabled = queryEnabledByCaller && capabilityPresent && canFetch;
  const queryKey = useMemo(() => checkoutTurnsQueryKey(serverId, cwd), [serverId, cwd]);
  const refetchInterval = useTurnsFreshness({ serverId, cwd, queryKey, enabled: queryEnabled });

  const query = useFetchQuery<CheckoutTurn[]>({
    queryKey: [...queryKey, "limit", limit],
    queryFn: async () => {
      if (!client) {
        throw new Error("Host disconnected");
      }
      return client.listCheckoutTurns(cwd, { limit });
    },
    enabled: queryEnabled,
    refetchInterval,
    staleTimeMs: CHECKOUT_TURNS_STALE_TIME,
    dataShape: "list",
  });

  if (!capabilityPresent) return { status: "unsupported" };
  if (query.data && !query.isPlaceholderData) return { status: "loaded", turns: query.data };
  if (!queryEnabledByCaller) return { status: "idle" };
  if (!canFetch) return { status: "connecting" };
  if (query.error) return { status: "error", error: query.error };
  return { status: "loading" };
}

/**
 * Refetches the list when an agent in this checkout starts or ends a turn, again once the
 * daemon has had time to capture the checkpoint, and returns a poll interval while a turn runs.
 */
function useTurnsFreshness(input: {
  serverId: string;
  cwd: string;
  queryKey: readonly unknown[];
  enabled: boolean;
}): number | false {
  const { serverId, cwd, queryKey, enabled } = input;
  const signature = useSessionStore((state) =>
    enabled ? agentTurnsSignature(state.sessions[serverId], cwd) : null,
  );
  const queryClient = useQueryClient();
  const scope = `${serverId}\0${cwd}`;
  const seen = useRef<SeenTurnSignature | null>(null);
  useEffect(() => {
    const { next, changed } = observeTurnSignature(seen.current, { scope, signature });
    seen.current = next;
    if (!changed) return;
    void queryClient.invalidateQueries({ queryKey });
    const settle = setTimeout(
      () => void queryClient.invalidateQueries({ queryKey }),
      TURN_CAPTURE_SETTLE_MS,
    );
    return () => clearTimeout(settle);
  }, [queryClient, queryKey, scope, signature]);
  return signature?.includes("=open:") ? TURN_CAPTURE_SETTLE_MS : false;
}

export interface SeenTurnSignature {
  scope: string;
  signature: string;
}

/**
 * Whether the turn signature changed since it was last seen for the same server and checkout.
 * The first signature after enabling or switching checkouts is only recorded: the query has just
 * fetched for it. Disabling forgets it.
 */
export function observeTurnSignature(
  seen: SeenTurnSignature | null,
  current: { scope: string; signature: string | null },
): { next: SeenTurnSignature | null; changed: boolean } {
  if (current.signature === null) return { next: null, changed: false };
  const next = { scope: current.scope, signature: current.signature };
  const changed = seen?.scope === current.scope && seen.signature !== current.signature;
  return { next, changed };
}

/** Changes whenever an agent in this checkout starts or ends a turn. */
function agentTurnsSignature(session: SessionState | undefined, cwd: string): string {
  if (!session) return "";
  const checkout = normalizeWorkspacePath(cwd) ?? cwd;
  const parts: string[] = [];
  for (const agent of session.agents.values()) {
    if ((normalizeWorkspacePath(agent.cwd) ?? agent.cwd) !== checkout) continue;
    const turn = agent.turn.phase === "open" ? `open:${agent.turn.turnId ?? ""}` : "idle";
    parts.push(`${agent.id}=${turn}`);
  }
  return parts.sort().join(",");
}
