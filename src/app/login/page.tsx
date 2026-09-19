import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { bootstrapIfAuthenticated, renewedCookieMaxAgeSeconds } from "@/server/bootstrap";
import { safeReturnPath } from "@/server/oauth-state";
import { AuthProvider } from "@/providers/auth-provider";
import { LoginClient } from "./login-client";

/**
 * Public sign-in route.
 *
 * Phase 2: in production the server checks the session cookie itself. Already-signed-in
 * visitors are redirected before the login screen renders; everyone else gets the login
 * form WITHOUT any client-side protected-session initialization (no session fetch, no
 * "validating" state). Demo/beta keeps the existing client-side mock behavior.
 */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  const next = safeReturnPath(params.next);

  if (IS_PRODUCTION) {
    const headerList = await headers();
    const authed = await bootstrapIfAuthenticated(headerList.get("cookie"));
    if (authed) {
      if (authed.renewed) {
        const store = await cookies();
        store.set(APP_CONFIG.auth.cookieName, authed.renewed.token, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: true,
          maxAge: renewedCookieMaxAgeSeconds(authed.renewed),
        });
      }
      redirect(next);
    }
  }

  return (
    <AuthProvider autoValidate={!IS_PRODUCTION}>
      <LoginClient />
    </AuthProvider>
  );
}
