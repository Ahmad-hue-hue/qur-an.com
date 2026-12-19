"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { format } from "date-fns";
import { toast } from "sonner";
import { studentApi } from "@/lib/api";
import { formatAssessmentMark } from "@/lib/assessment-mark";
import { formatPhoneDisplay } from "@/lib/phone-auth";
import { downloadResultsRosterPdf } from "@/lib/results-pdf";
import {
  ResultsRosterTable,
  rosterToPdfSections,
} from "@/components/shared/results-roster-table";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Download01Icon,
  ArrowRight01Icon,
  Alert02Icon,
} from "@hugeicons/core-free-icons";
import { attemptFailureReasons } from "@/lib/attempt-reason";

export default function StudentResultsDashboardPage() {
  const [selectedMarhalah, setSelectedMarhalah] = useState<number | null>(null);

  const { data: profile } = useQuery({
    queryKey: ["profile"],
    queryFn: studentApi.getProfile,
  });

  const { data: marhalahs } = useQuery({
    queryKey: ["marhalahs"],
    queryFn: studentApi.getMarhalahs,
  });

  const { data: submissions, isLoading } = useQuery({
    queryKey: ["my-submissions"],
    queryFn: studentApi.getMySubmissions,
  });

  const { data: attemptHistory } = useQuery({
    queryKey: ["my-attempt-history"],
    queryFn: studentApi.getAttemptHistory,
  });

  const phone = formatPhoneDisplay(profile?.phone);
  const registrationPhaseNumber = Number(profile?.registration_number?.split(".")[1]);
  const reachedMarhalahs = (marhalahs ?? []).filter((m) => m.status !== "locked");
  const marhalahNumber =
    selectedMarhalah ?? profile?.current_marhalah ?? 1;
  const { data: roster } = useQuery({
    queryKey: ["student-results-roster", marhalahNumber],
    queryFn: () => studentApi.getMarhalahResultsRoster(marhalahNumber),
    enabled: Boolean(profile),
  });

  const marhalahAttempts = (attemptHistory ?? []).filter(
    (a) =>
      a.marhalah_number === marhalahNumber &&
      a.registration_phase_number === registrationPhaseNumber
  );
  const archivedPhaseResults = (attemptHistory ?? [])
    .filter((attempt) => attempt.registration_phase_number !== registrationPhaseNumber)
    .sort((a, b) => b.concluded_at.localeCompare(a.concluded_at));
  const nextMarhalah = (marhalahs ?? []).find(
    (m) => m.number === marhalahNumber + 1
  );

  const submissionsByMarhalah = Object.entries(
    (submissions ?? []).reduce<Record<number, typeof submissions>>(
      (groups, row) => {
        (groups[row.marhalah_number] ??= []).push(row);
        return groups;
      },
      {}
    )
  )
    .map(([number, rows]) => [Number(number), rows ?? []] as const)
    .sort((a, b) => b[0] - a[0]);

  const handleDownload = async () => {
    if (!roster?.rows.length) {
      toast.error("No results to download yet.");
      return;
    }
    await downloadResultsRosterPdf({
      title: "My Results",
      subtitle: `Marḥalah ${marhalahNumber}`,
      filename: `results-${profile?.registration_number || "student"}.pdf`,
      sections: rosterToPdfSections(roster),
    });
    toast.success("PDF downloaded");
  };

  return (
    <AppShell>
      <PageHeader
        title="My Results"
        subtitle={phone !== "—" ? `Phone ${phone}` : "Your submissions"}
      >
        <Button
          type="button"
          variant="secondary"
          className="mt-3 gap-2 bg-cream/15 text-cream hover:bg-cream/25"
          onClick={handleDownload}
          disabled={!roster?.rows.length}
        >
          <HugeiconsIcon icon={Download01Icon} size={18} />
          Download PDF
        </Button>
      </PageHeader>

      <div className="page-content space-y-3">
        <Card className="card-shadow">
          <CardContent className="p-4 space-y-3">
            <p className="text-sm font-medium text-emerald-deep">
              Marḥalah results
            </p>
            {reachedMarhalahs.length > 1 && (
              <Select
                value={String(marhalahNumber)}
                onValueChange={(v) => setSelectedMarhalah(parseInt(v ?? "1") || 1)}
              >
                <SelectTrigger className="w-full sm:w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {reachedMarhalahs.map((m) => (
                    <SelectItem key={m.number} value={String(m.number)}>
                      {m.title || `Marḥalah ${m.number}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {roster && roster.rows.length > 0 ? (
              <ResultsRosterTable roster={roster} />
            ) : (
              <p className="text-sm text-muted-foreground">
                No results recorded for this Marḥalah yet.
              </p>
            )}

            {marhalahAttempts.length > 0 && (
              <div className="space-y-2 pt-2 border-t">
                <p className="text-sm font-medium text-red-700 flex items-center gap-1.5">
                  <HugeiconsIcon icon={Alert02Icon} size={16} />
                  Failed attempts · Marḥalah {marhalahNumber}
                </p>
                {marhalahAttempts.map((attempt) => (
                  <div
                    key={attempt.id}
                    className="rounded-lg border border-red-200 bg-red-50/60 p-3 text-sm space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <p className="font-medium text-red-900">
                        Attempt {attempt.attempt_number}
                      </p>
                      <p className="font-semibold text-red-900">
                        {attempt.final_score ?? 0}%
                      </p>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {format(new Date(attempt.concluded_at), "MMM d, yyyy · h:mm a")}
                    </p>
                    <ul className="text-xs text-red-800 list-disc list-inside space-y-0.5">
                      {attemptFailureReasons(attempt, nextMarhalah?.unlock_threshold).map((reason) => (
                        <li key={reason}>{reason}</li>
                      ))}
                    </ul>
                    <Link
                      href={`/results/attempt/${attempt.marhalah_number}/${attempt.attempt_number}`}
                      className="inline-block text-xs font-medium text-red-900 underline underline-offset-2 hover:text-red-700"
                    >
                      Review this attempt
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {archivedPhaseResults.length > 0 && (
          <Card className="card-shadow">
            <CardContent className="space-y-3 p-4">
              <div>
                <h2 className="text-sm font-semibold text-emerald-deep">
                  Previous phase results
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Archived marks from earlier registration phases. Your current results are shown above.
                </p>
              </div>
              {archivedPhaseResults.map((attempt) => (
                <div key={attempt.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium text-foreground">
                        Phase {attempt.registration_phase_number ?? "Unknown"} · Marḥalah {attempt.marhalah_number}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Attempt {attempt.attempt_number} · {format(new Date(attempt.concluded_at), "MMM d, yyyy · h:mm a")}
                      </p>
                    </div>
                    <span className="font-semibold text-emerald-deep">
                      {attempt.final_score == null ? "No final mark" : `${attempt.final_score}%`}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Assignments: {attempt.exercise_pct == null ? "—" : `${attempt.exercise_pct}%`}</span>
                    <span>Exam: {attempt.exam_pct == null ? "—" : `${attempt.exam_pct}%`}</span>
                    <span>Ḥalaqah: {attempt.halaqah_pct == null ? "—" : `${attempt.halaqah_pct}%`}</span>
                    <span>Tadrīb: {attempt.tadreeb_pct == null ? "—" : `${attempt.tadreeb_pct}%`}</span>
                    <span>{attempt.passed ? "Passed" : "Not passed"}</span>
                    {attempt.exercises_complete === false && <span>Assignments incomplete</span>}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {isLoading &&
          Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}

        {!isLoading && (submissions?.length ?? 0) === 0 && (
          <Card className="card-shadow">
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No submissions yet. Complete an exercise or exam to see results here.
            </CardContent>
          </Card>
        )}

        {!isLoading &&
          submissionsByMarhalah.map(([number, rows]) => (
            <div key={number} className="space-y-3">
              <p className="text-sm font-medium text-emerald-deep px-1">
                Marḥalah {number}
              </p>
              {rows.map((row) => (
                <Link key={`${row.kind}-${row.id}`} href={row.href}>
                  <Card className="card-shadow hover:shadow-md transition-shadow mb-3">
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{row.title}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.kind === "exam" ? "Exam" : "Exercise"} ·{" "}
                          {format(new Date(row.submitted_at), "MMM d, yyyy · h:mm a")}
                        </p>
                      </div>
                      <p className="shrink-0 font-semibold text-emerald-deep">
                        {formatAssessmentMark(row.score, row.max_score)}
                      </p>
                      <HugeiconsIcon
                        icon={ArrowRight01Icon}
                        size={18}
                        className="shrink-0 text-muted-foreground"
                      />
                    </CardContent>
                  </Card>
                </Link>
              ))}
            </div>
          ))}
      </div>
    </AppShell>
  );
}
