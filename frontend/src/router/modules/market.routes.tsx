import type { RouteObject } from "react-router-dom";
import { HeavyweightsPage } from "../../views/market/HeavyweightsPage";
import { MarketOverviewPage } from "../../views/market/MarketOverviewPage";
import { ReportsPage } from "../../views/market/ReportsPage";
import { SectorFlowsPage } from "../../views/market/SectorFlowsPage";
import { WarRoomPage } from "../../views/market/WarRoomPage";

export const marketRoutes: RouteObject[] = [
  { path: "market", element: <MarketOverviewPage /> },
  { path: "market/reports", element: <ReportsPage /> },
  { path: "market/warroom", element: <WarRoomPage /> },
  { path: "market/weights", element: <HeavyweightsPage /> },
  { path: "market/flows", element: <SectorFlowsPage /> },
];
