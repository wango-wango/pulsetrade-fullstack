import {
  BrowserRouter,
  Navigate,
  useRoutes,
  type RouteObject,
} from "react-router-dom";
import { MainLayout } from "../components/layout/MainLayout";
import { marketRoutes } from "./modules/market.routes";
import { portfolioRoutes } from "./modules/portfolio.routes";
import { stockRoutes } from "./modules/stock.routes";
import { workbenchRoutes } from "./modules/workbench.routes";

export const routes: RouteObject[] = [
  {
    path: "/",
    element: <MainLayout />,
    children: [
      { index: true, element: <Navigate to="/market" replace /> },
      ...marketRoutes,
      ...stockRoutes,
      ...portfolioRoutes,
      ...workbenchRoutes,
      { path: "*", element: <Navigate to="/market" replace /> },
    ],
  },
];

const RouteElements = () => useRoutes(routes);

export const AppRouter = () => (
  <BrowserRouter>
    <RouteElements />
  </BrowserRouter>
);
