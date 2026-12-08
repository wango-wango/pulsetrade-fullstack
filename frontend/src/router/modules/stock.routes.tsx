import { useOutletContext, type RouteObject } from "react-router-dom";
import type { StockOutletContext } from "../../components/layout/MainLayout";
import { ChipsPage } from "../../views/stock/ChipsPage";
import { FundamentalsPage } from "../../views/stock/FundamentalsPage";
import { LivePage } from "../../views/stock/LivePage";
import { MomentumPage } from "../../views/stock/MomentumPage";
import { OverviewPage } from "../../views/stock/OverviewPage";
import { ValuationPage } from "../../views/stock/ValuationPage";

const LiveRoute = () => {
  const { selected } = useOutletContext<StockOutletContext>();
  return <LivePage symbol={selected} />;
};

const OverviewRoute = () => {
  const { selected, candles, flows, loadingCandles } =
    useOutletContext<StockOutletContext>();
  return (
    <OverviewPage
      symbol={selected}
      candles={candles}
      flows={flows}
      loading={loadingCandles}
    />
  );
};

const MomentumRoute = () => {
  const { selected, candles, flows } = useOutletContext<StockOutletContext>();
  return <MomentumPage symbol={selected} candles={candles} flows={flows} />;
};

const FundamentalsRoute = () => {
  const { selected, candles, fundamentals, loadingFundamentals } =
    useOutletContext<StockOutletContext>();
  return (
    <FundamentalsPage
      symbol={selected}
      candles={candles}
      fundamentals={fundamentals}
      loading={loadingFundamentals}
    />
  );
};

const ValuationRoute = () => {
  const { selected, candles, fundamentals, loadingFundamentals } =
    useOutletContext<StockOutletContext>();
  return (
    <ValuationPage
      symbol={selected}
      candles={candles}
      fundamentals={fundamentals}
      loading={loadingFundamentals}
    />
  );
};

const ChipsRoute = () => {
  const { selected, candles, flows, loadingInstitutional } =
    useOutletContext<StockOutletContext>();
  return (
    <ChipsPage
      symbol={selected}
      candles={candles}
      flows={flows}
      loading={loadingInstitutional}
    />
  );
};

export const stockRoutes: RouteObject[] = [
  { path: "stock/live", element: <LiveRoute /> },
  { path: "stock/overview", element: <OverviewRoute /> },
  { path: "stock/momentum", element: <MomentumRoute /> },
  { path: "stock/fundamentals", element: <FundamentalsRoute /> },
  { path: "stock/valuation", element: <ValuationRoute /> },
  { path: "stock/chips", element: <ChipsRoute /> },
];
