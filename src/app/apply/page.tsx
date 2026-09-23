"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, ClipboardList, HeartHandshake, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { IS_PRODUCTION } from "@/config/app.config";
import type { ApplicationSubmitInput } from "@/lib/applications";
import { applicationsService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { ApplicationFormRenderer } from "@/components/domain/application-form-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Spinner } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

export default function PublicApplicationPage() {
  const { data: state, loading, error: loadError, reload } = useAsync(() => applicationsService.getPublic(), [], { key: "applications:public" });
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [receipt, setReceipt] = useState("");
  const toast = useToast();

  const submit = async (input: ApplicationSubmitInput) => {
    setSending(true);
    try {
      const response = await applicationsService.submitPublic(input);
      setReceipt(response.message);
      setSubmitted(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Your application could not be submitted. Please try again.";
      toast.error("Application not submitted", message);
    } finally { setSending(false); }
  };

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-accent/10 via-bg to-bg px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <Link href="/" className="mb-5 inline-flex items-center gap-2 text-sm text-muted transition hover:text-fg"><ArrowLeft className="h-4 w-4" /> Pride Haven</Link>
        <Card padding="none" className="overflow-hidden border-border/80 shadow-xl">
          <div className="border-b border-border bg-surface-2/50 px-5 py-6 sm:px-8 sm:py-8">
            <div className="flex items-start gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><HeartHandshake className="h-6 w-6" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-[0.15em] text-accent">Join our team</p>
                <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-fg sm:text-3xl">Staff applications</h1>
                <p className="mt-2 max-w-xl text-sm leading-6 text-muted">We are looking for thoughtful people who care about building a safe, inclusive community. Your answers are reviewed privately by authorized staff.</p>
              </div>
            </div>
          </div>
          <div className="px-5 py-6 sm:px-8 sm:py-8">
            {!IS_PRODUCTION && <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-3 text-xs leading-5 text-amber-900 dark:text-amber-200"><Sparkles className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Demo only.</strong> This is synthetic sample content. A demo response is not sent to a real Pride Haven review team.</span></div>}
            {loading ? <div className="flex min-h-48 items-center justify-center gap-3 text-sm text-muted"><Spinner /> Loading the current application form…</div>
              : loadError ? <div className="rounded-2xl border border-danger/25 bg-danger/5 px-5 py-8 text-center"><p className="font-semibold text-fg">Unable to load the application form</p><p className="mt-2 text-sm text-muted">{loadError}</p><Button className="mt-4" variant="secondary" onClick={() => reload()} leftIcon={<RefreshCw className="h-4 w-4" />}>Try again</Button></div>
                : submitted ? <div className="mx-auto max-w-lg py-7 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-500/12 text-emerald-600"><CheckCircle2 className="h-7 w-7" /></span><h2 className="mt-4 font-display text-xl font-semibold text-fg">Thank you for applying</h2><p className="mt-2 text-sm leading-6 text-muted">{receipt || "Your application has been received."}</p><p className="mt-4 flex items-center justify-center gap-2 text-xs text-muted"><ShieldCheck className="h-4 w-4" /> Your application is stored privately.</p></div>
                  : state?.open && state.form ? <>
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-2"><Badge tone="success">Accepting applications</Badge><span className="text-xs text-subtle">Form version {state.form.versionLabel}</span></div>
                    <ApplicationFormRenderer key={state.form.id} form={state.form} onSubmit={submit} submitting={sending} />
                  </> : <div className="mx-auto max-w-lg py-7 text-center"><span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-surface-2 text-muted"><ClipboardList className="h-7 w-7" /></span><Badge tone="warning" className="mt-4">Applications currently closed</Badge><h2 className="mt-3 font-display text-xl font-semibold text-fg">Thanks for your interest</h2><p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted">{state?.closedMessage || "Staff applications are currently closed. Please check back later."}</p>{state?.opensAt && <p className="mt-2 text-xs text-subtle">Expected reopening: {new Date(state.opensAt).toLocaleDateString(undefined, { dateStyle: "long" })}</p>}</div>}
          </div>
          {!submitted && <div className="flex flex-col gap-2 border-t border-border bg-surface-2/40 px-5 py-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8"><span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-accent" /> Applications are private and not published on your profile.</span><span>Questions? Contact the community team.</span></div>}
        </Card>
        <p className="mt-4 text-center text-[11px] text-subtle">Pride Haven Staff Portal{IS_PRODUCTION ? " · Protected application service" : " · Synthetic demonstration"}</p>
      </div>
    </main>
  );
}
