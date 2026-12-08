import { useOutletContext, type RouteObject } from "react-router-dom";
import type { StockOutletContext } from "../../components/layout/MainLayout";
import { AcademyPage } from "../../views/workbench/AcademyPage";
import { WorkbenchPage } from "../../views/workbench/WorkbenchPage";

const WorkbenchRoute = () => {
  const { selected, candles, flows } = useOutletContext<StockOutletContext>();
  return <WorkbenchPage symbol={selected} candles={candles} flows={flows} />;
};

export const workbenchRoutes: RouteObject[] = [
  { path: "workbench", element: <WorkbenchRoute /> },
  { path: "academy", element: <AcademyPage /> },
];
