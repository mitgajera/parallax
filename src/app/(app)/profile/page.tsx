import type { Metadata } from "next";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { ProfileView } from "@/components/profile/profile-view";
import { pageMetadata } from "@/lib/share/metadata";
import "./profile.css";

export const metadata: Metadata = pageMetadata({
  title: "Profile",
  description: "Your connected wallet, portfolio snapshot, alerts, watchlist and the data Parallax keeps on this device.",
  path: "/profile",
});

const INFO = (
  <>
    <h4>Your account on Parallax</h4>
    <ul>
      <li>
        <b>Connected</b> means a Solana wallet is linked to this tab. Parallax reads the address only; every trade still opens in your wallet to sign.
      </li>
      <li>
        <b>Portfolio</b> is the same live lookup as Holdings, for the connected wallet.
      </li>
      <li>
        <b>Activity, watchlist and terms</b> are stored in this browser only. Another device or browser starts empty.
      </li>
    </ul>
  </>
);

export default function ProfilePage() {
  return (
    <>
      <TopBar title="Profile" info={INFO} />
      <div className="s-prof">
        <ProfileView />
      </div>
      <PageKeysFoot sources={["coingecko", "finnhub", "solana"]} advice />
    </>
  );
}
