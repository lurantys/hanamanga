// Accounts stay in maintenance until the Supabase keys are configured, so a
// deploy without them shows the maintenance screen instead of broken sign-in.
// NEXT_PUBLIC_ values are inlined at build time, so server routes and client
// auth agree without a backend call.
export const ACCOUNT_MAINTENANCE = !(
  process.env.NEXT_PUBLIC_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);

export const ACCOUNT_UNAVAILABLE_MESSAGE =
  "The account system is temporarily unavailable. We're working on a revamp and will be back soon.";
