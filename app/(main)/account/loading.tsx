import { RouteSkeleton } from "@/components/RouteSkeleton";
import { AccountUnavailable } from "@/components/AccountUnavailable";
import { ACCOUNT_MAINTENANCE } from "@/lib/account-status";

export default function AccountLoading() {
  if (ACCOUNT_MAINTENANCE && process.env.NODE_ENV !== "development") return <AccountUnavailable />;
  return <RouteSkeleton kind="account" />;
}
