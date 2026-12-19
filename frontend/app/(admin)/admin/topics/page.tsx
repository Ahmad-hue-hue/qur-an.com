"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Link from "next/link";
import { adminApi } from "@/lib/api";
import { matchesTextSearch } from "@/lib/student-search";
import { AppShell } from "@/components/layout/app-shell";
import { PageHeader } from "@/components/layout/page-header";
import { SearchInput } from "@/components/layout/search-input";
import { Card, CardContent } from "@/components/ui/card";
import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { MarhalahSelectWithEdit } from "@/components/admin/marhalah-select-with-edit";
import { MarhalahExamPanel } from "@/components/admin/marhalah-exam-panel";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  DragDropVerticalIcon,
  Edit02Icon,
  Delete02Icon,
  Add01Icon,
  LockIcon,
  SquareUnlock01Icon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function AdminTopicsPage() {
  const [marhalahId, setMarhalahId] = useState("1");
  const [search, setSearch] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{
    id: number;
    title: string;
  } | null>(null);
  const queryClient = useQueryClient();
  const [registrationPhaseDraft, setRegistrationPhaseDraft] = useState<{
    savedValue: number | undefined;
    value: string;
  }>({ savedValue: undefined, value: "" });
  const [registrationPhaseOpen, setRegistrationPhaseOpen] = useState(false);

  const {
    data: registrationPhaseNumber,
    isLoading: isRegistrationPhaseLoading,
    isError: isRegistrationPhaseUnavailable,
    error: registrationPhaseError,
    refetch: refetchRegistrationPhase,
  } = useQuery({
    queryKey: ["registration-phase-number"],
    queryFn: adminApi.getRegistrationPhaseNumber,
  });

  const registrationPhaseInput =
    registrationPhaseDraft.savedValue === registrationPhaseNumber
      ? registrationPhaseDraft.value
      : String(registrationPhaseNumber ?? "");

  const registrationPhaseMutation = useMutation({
    mutationFn: () => {
      const value = Number(registrationPhaseInput);
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new Error("Enter a whole number greater than or equal to 0.");
      }
      return adminApi.updateRegistrationPhaseNumber(value);
    },
    onSuccess: (value) => {
      queryClient.setQueryData(["registration-phase-number"], value);
      setRegistrationPhaseDraft({ savedValue: value, value: String(value) });
      toast.success("Registration phase saved");
    },
    onError: (err: Error) => toast.error(err.message || "Update failed"),
  });

  const { data: topics, isLoading } = useQuery({
    queryKey: ["admin-topics", marhalahId],
    queryFn: () => adminApi.getTopics(parseInt(marhalahId)),
  });

  const filteredTopics = useMemo(
    () =>
      topics?.filter((topic) =>
        matchesTextSearch(
          [topic.title, topic.arabic_title, topic.content],
          search
        )
      ) ?? [],
    [topics, search]
  );

  const deleteMutation = useMutation({
    mutationFn: (id: number) => adminApi.deleteTopic(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-topics"] });
      setPendingDelete(null);
      toast.success("Topic deleted");
    },
    onError: (err: Error) => toast.error(err.message || "Delete failed"),
  });

  const unlockMutation = useMutation({
    mutationFn: ({ id, unlocked }: { id: number; unlocked: boolean }) =>
      adminApi.setTopicUnlocked(id, unlocked),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["admin-topics", marhalahId] });
      toast.success(vars.unlocked ? "Unlocked" : "Locked");
    },
    onError: (err: Error) => toast.error(err.message || "Update failed"),
  });

  return (
    <AppShell variant="admin">
      <PageHeader title="Manage Topics">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mt-3">
          <MarhalahSelectWithEdit
            value={marhalahId}
            onValueChange={(v) => setMarhalahId(v ?? "1")}
            triggerClassName="bg-emerald-mid/30 border-cream/20 text-cream"
          />
          <Link href="/admin/lessons/new">
            <Button
              size="sm"
              className="bg-gold text-emerald-deep hover:bg-gold/90 gap-1"
            >
              <HugeiconsIcon icon={Add01Icon} size={16} />
              Add Topic
            </Button>
          </Link>
        </div>
      </PageHeader>

      <div className="page-content space-y-3">
        <section className="rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="section-title mb-1">Registration phase</h2>
                <p className="text-sm text-muted-foreground">
                  Current phase: {isRegistrationPhaseLoading ? "Loading…" : registrationPhaseNumber ?? "Unavailable"}
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => setRegistrationPhaseOpen((open) => !open)}>
                {registrationPhaseOpen ? "Cancel phase change" : "Change phase number"}
              </Button>
            </div>
            {registrationPhaseOpen && (
              <div className="mt-4 border-t pt-4">
                <p className="mb-4 text-sm text-muted-foreground">
                  This controls the middle number in registration numbers, such as 1.7.1A. Changing phase archives existing students’ marks and quiz or assignment work, gives them new registration numbers, and restarts their current Marḥalah with a clean results board. If this phase was selected before the reset migration was installed, save it once after the migration to move students still carrying an older phase number.
                </p>
                {isRegistrationPhaseUnavailable && (
                  <div className="mb-4 space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                    <p className="text-sm font-medium text-destructive">
                      Database setup needed before this setting can be saved.
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Run <code>supabase/migrations/20261209000000_registration_phase_setting.sql</code> in Supabase SQL Editor, then reload this page.
                      {registrationPhaseError instanceof Error
                        ? ` Details: ${registrationPhaseError.message}`
                        : ""}
                    </p>
                    <Button type="button" size="sm" variant="outline" onClick={() => refetchRegistrationPhase()}>
                      Check setup again
                    </Button>
                  </div>
                )}
                <form
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                  onSubmit={(event) => {
                    event.preventDefault();
                    registrationPhaseMutation.mutate();
                  }}
                >
                  <div className="max-w-xs flex-1 space-y-1.5">
                    <Label htmlFor="registration-phase-number">Phase No:</Label>
                    <Input
                      id="registration-phase-number"
                      type="number"
                      min={0}
                      step={1}
                      value={registrationPhaseInput}
                      onChange={(event) =>
                        setRegistrationPhaseDraft({
                          savedValue: registrationPhaseNumber,
                          value: event.target.value,
                        })
                      }
                    />
                  </div>
                  <Button type="submit" disabled={registrationPhaseMutation.isPending || registrationPhaseNumber == null || isRegistrationPhaseLoading || isRegistrationPhaseUnavailable}>
                    {registrationPhaseMutation.isPending
                      ? "Saving…"
                      : isRegistrationPhaseUnavailable
                        ? "Migration required"
                        : registrationPhaseNumber == null
                          ? "Loading…"
                          : "Save number"}
                  </Button>
                </form>
              </div>
            )}
          </section>
        <p className="text-xs text-muted-foreground">
          Tap the lock to show or hide a lesson for students.
        </p>
        <SearchInput
          value={search}
          onValueChange={setSearch}
          placeholder="Search topics..."
        />

        {isLoading && (
          <p className="text-sm text-muted-foreground text-center py-8">
            Loading topics...
          </p>
        )}
        {!isLoading && filteredTopics.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-8">
            {search.trim() ? "No topics match your search." : "No topics yet."}
          </p>
        )}
        {filteredTopics.map((topic) => {
          const unlocked = Boolean(topic.is_unlocked);
          return (
            <Card key={topic.id} className="card-shadow">
              <CardContent className="p-3 sm:p-4">
                <div className="flex items-center gap-3">
                  <HugeiconsIcon
                    icon={DragDropVerticalIcon}
                    size={18}
                    className="shrink-0 text-muted-foreground/70 cursor-grab"
                  />

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <p className="font-medium text-sm truncate leading-snug">
                      <span className="text-muted-foreground tabular-nums mr-1.5">
                        {topic.order}.
                      </span>
                      {topic.title}
                    </p>
                    {topic.arabic_title ? (
                      <p className="font-arabic text-sm text-muted-foreground truncate leading-relaxed">
                        {topic.arabic_title}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className={cn(
                        unlocked
                          ? "text-emerald-deep hover:text-emerald-deep"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                      disabled={unlockMutation.isPending}
                      aria-label={unlocked ? "Lock lesson" : "Unlock lesson"}
                      title={unlocked ? "Lock" : "Unlock"}
                      onClick={() =>
                        unlockMutation.mutate({
                          id: topic.id,
                          unlocked: !unlocked,
                        })
                      }
                    >
                      <HugeiconsIcon
                        icon={unlocked ? SquareUnlock01Icon : LockIcon}
                        size={18}
                      />
                    </Button>
                    <Link
                      href={`/admin/lessons/${topic.id}`}
                      className={buttonVariants({
                        variant: "ghost",
                        size: "icon",
                      })}
                      aria-label="Edit lesson"
                    >
                      <HugeiconsIcon icon={Edit02Icon} size={16} />
                    </Link>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive"
                      aria-label="Delete lesson"
                      onClick={() =>
                        setPendingDelete({ id: topic.id, title: topic.title })
                      }
                      disabled={deleteMutation.isPending}
                    >
                      <HugeiconsIcon icon={Delete02Icon} size={16} />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="page-content pt-0">
        <MarhalahExamPanel marhalahNumber={parseInt(marhalahId)} />
      </div>

      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Delete lesson?"
        description={pendingDelete?.title}
        confirmLabel="Delete"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() =>
          pendingDelete && deleteMutation.mutate(pendingDelete.id)
        }
      />
    </AppShell>
  );
}
