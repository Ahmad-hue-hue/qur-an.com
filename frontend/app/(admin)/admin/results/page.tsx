"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { adminApi } from "@/lib/api";
import { downloadResultsRosterPdf } from "@/lib/results-pdf";
import {
  ResultsRosterTable,
  rosterToPdfSections,
} from "@/components/shared/results-roster-table";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { SearchInput } from "@/components/layout/search-input";
import { MarhalahSelectWithEdit } from "@/components/admin/marhalah-select-with-edit";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { HugeiconsIcon } from "@hugeicons/react";
import { Download01Icon, Clock01Icon } from "@hugeicons/core-free-icons";
import type { MarhalahResultsRoster } from "@/lib/types";

export default function AdminResultsPage() {
  const [marhalahId, setMarhalahId] = useState("1");
  const [search, setSearch] = useState("");
  const [showPreviousResults, setShowPreviousResults] = useState(false);
  const marhalahNumber = parseInt(marhalahId) || 1;

  const { data: roster, isLoading } = useQuery({
    queryKey: ["admin-results-roster", marhalahNumber],
    queryFn: () => adminApi.getMarhalahResultsRoster(marhalahNumber),
  });
  const { data: previousResults = [], isLoading: previousLoading } = useQuery({
    queryKey: ["admin-archived-phase-results"],
    queryFn: adminApi.getArchivedPhaseResults,
    enabled: showPreviousResults,
  });

  const filteredRoster = useMemo((): MarhalahResultsRoster | undefined => {
    if (!roster) return undefined;
    const term = search.trim().toLowerCase();
    if (!term) return roster;
    return {
      ...roster,
      rows: roster.rows.filter((row) =>
        (row.registration_number ?? "").toLowerCase().includes(term)
      ),
    };
  }, [roster, search]);

  const handleDownload = async () => {
    if (!filteredRoster?.rows.length) {
      toast.error("No results to download yet.");
      return;
    }
    await downloadResultsRosterPdf({
      title: "Marḥalah Results",
      subtitle: `Marḥalah ${marhalahNumber}`,
      filename: `admin-results-m${marhalahNumber}.pdf`,
      sections: rosterToPdfSections(filteredRoster),
    });
    toast.success("PDF downloaded");
  };

  return (
    <AppShell variant="admin">
      <PageHeader
        title="Results"
        subtitle="Lesson scores and final exam by registration number"
      >
        <Button
          type="button"
          variant="secondary"
          className="mt-3 gap-2 bg-cream/15 text-cream hover:bg-cream/25"
          onClick={handleDownload}
          disabled={!filteredRoster?.rows.length}
        >
          <HugeiconsIcon icon={Download01Icon} size={18} />
          Download PDF
        </Button>
      </PageHeader>

      <div className="page-content space-y-4">
        <MarhalahSelectWithEdit
          value={marhalahId}
          onValueChange={(v) => setMarhalahId(v ?? "1")}
        />
        <SearchInput
          value={search}
          onValueChange={setSearch}
          placeholder="Search registration number..."
        />

        <Button
          type="button"
          variant="outline"
          className="gap-2"
          onClick={() => setShowPreviousResults((visible) => !visible)}
        >
          <HugeiconsIcon icon={Clock01Icon} size={17} />
          {showPreviousResults ? "Hide previous results" : "Previous results"}
        </Button>

        {showPreviousResults && (
          <section className="space-y-3 rounded-xl border bg-background p-4">
            <h2 className="font-semibold">Archived phase results</h2>
            {previousLoading ? (
              <Skeleton className="h-24 w-full rounded-xl" />
            ) : previousResults.length === 0 ? (
              <p className="text-sm text-muted-foreground">No archived results found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead><tr className="border-b text-muted-foreground">
                    <th className="p-2">Student</th><th className="p-2">Registration No.</th>
                    <th className="p-2">Phase</th><th className="p-2">Marḥalah</th>
                    <th className="p-2">Assignments</th><th className="p-2">Exam</th>
                    <th className="p-2">Ḥalaqah</th><th className="p-2">Tadrīb</th>
                    <th className="p-2">Final</th><th className="p-2">Saved</th>
                  </tr></thead>
                  <tbody>{previousResults.map((result) => (
                    <tr key={result.id} className="border-b last:border-0">
                      <td className="p-2">{result.student_name || "—"}</td>
                      <td className="p-2">{result.registration_number || "—"}</td>
                      <td className="p-2">{result.registration_phase_number ?? "—"}</td>
                      <td className="p-2">{result.marhalah_number}</td>
                      <td className="p-2">{result.exercise_pct == null ? "—" : `${result.exercise_pct}%`}</td>
                      <td className="p-2">{result.exam_pct == null ? "—" : `${result.exam_pct}%`}</td>
                      <td className="p-2">{result.halaqah_pct == null ? "—" : `${result.halaqah_pct}%`}</td>
                      <td className="p-2">{result.tadreeb_pct == null ? "—" : `${result.tadreeb_pct}%`}</td>
                      <td className="p-2 font-medium">{result.final_score == null ? "—" : `${result.final_score}%`}</td>
                      <td className="p-2">{new Date(result.concluded_at).toLocaleDateString()}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {isLoading && <Skeleton className="h-48 w-full rounded-xl" />}

        {!isLoading && filteredRoster && (
          <ResultsRosterTable roster={filteredRoster} />
        )}
      </div>
    </AppShell>
  );
}
