import { RouteSkeleton } from "@/components/RouteSkeleton";
import type { Metadata } from "next";
import { Suspense } from "react";
import LoginForm from "./login-form";
import { AccountUnavailable } from "@/components/AccountUnavailable";
import { shareMetadata } from "@/lib/share/metadata";
import { ACCOUNT_MAINTENANCE } from "@/lib/account-status";

export const metadata: Metadata = shareMetadata(
  "/login", ACCOUNT_MAINTENANCE ? "Account Revamp | Hana" : "Sign In | Hana", "Pick up where you left off.",
);

export default function LoginPage() {
  if (ACCOUNT_MAINTENANCE) return <AccountUnavailable />;
  return (
    <Suspense fallback={<RouteSkeleton kind="login" />}>
      <LoginForm />
    </Suspense>
  );
}
