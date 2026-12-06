import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { NewAgentScreen } from "@/screens/new-agent-screen";

export default function NewAgentRoute() {
  return (
    <HostRouteBootstrapBoundary>
      <NewAgentScreen />
    </HostRouteBootstrapBoundary>
  );
}
