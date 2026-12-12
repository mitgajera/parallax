"use client";

import { useAccount } from "@/components/app/account";
import { AccountCard } from "./account-card";
import { ActivityCard } from "./activity-card";
import { AlertsCard } from "./alerts-card";
import { DeviceCard } from "./device-card";
import { PortfolioCard } from "./portfolio-card";
import { WatchlistCard } from "./watchlist-card";

export function ProfileView() {
  const { address } = useAccount();
  return (
    <div className="pf">
      <AccountCard />
      <div className="pf-grid">
        <PortfolioCard address={address} />
        <ActivityCard address={address} />
        <AlertsCard />
        <WatchlistCard />
        <DeviceCard />
      </div>
    </div>
  );
}
