import { AuthProvider } from "@/providers/auth-provider";
import { LoginClient } from "./login-client";

/** Public sign-in route. Existing backend sessions are checked in the browser. */
export default function LoginPage() {
  return (
    <AuthProvider autoValidate>
      <LoginClient />
    </AuthProvider>
  );
}
