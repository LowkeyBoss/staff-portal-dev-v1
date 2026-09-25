import { Logo } from "@/components/domain/logo";
import { PublicLoginBackground } from "@/components/domain/public-login-background";
import { LinkButton } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center px-6 text-center">
      <PublicLoginBackground />
      <div className="animate-fade-up">
        <Logo size={56} className="mx-auto" />
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.2em] text-accent">404</p>
        <h1 className="mt-2 font-display text-3xl font-semibold text-fg">This page wandered off</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-muted">The page you&apos;re looking for doesn&apos;t exist or has moved. Let&apos;s get you back to the team.</p>
        <div className="mt-6 flex justify-center">
          <LinkButton href="/dashboard" variant="primary">Back to dashboard</LinkButton>
        </div>
      </div>
    </div>
  );
}
