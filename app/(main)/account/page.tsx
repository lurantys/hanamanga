import { RouteSkeleton } from "@/components/RouteSkeleton";
import type { Metadata } from "next";
import { Suspense } from "react";
import AccountContent from "./account-content";
import { AccountUnavailable } from "@/components/AccountUnavailable";
import { shareMetadata } from "@/lib/share/metadata";
import { ACCOUNT_MAINTENANCE } from "@/lib/account-status";

export const metadata: Metadata = shareMetadata("/account", "Account | Hana", "Your Hana profile and settings.");

export default function AccountPage() {
  const preview = process.env.NODE_ENV === "development" && ACCOUNT_MAINTENANCE;
  if (ACCOUNT_MAINTENANCE && !preview) return <AccountUnavailable />;
  return (
    <Suspense fallback={<RouteSkeleton kind="account" />}>
      <AccountContent localPreview={preview} />
    </Suspense>
  );
}
