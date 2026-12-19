import { getSupabase, getSupabaseUrl } from "@/lib/supabase/client";
import { invokeEdgeFunction } from "@/lib/supabase/edge-functions";
import { resolveMarhalahIdByNumber, resolveMarhalahNumberById } from "@/lib/supabase/marhalah";
import {
  mapProfileRow,
  normalizePhone,
  SupabaseApiError,
  throwIfError,
} from "@/lib/supabase/utils";
import {
  defaultExamDates,
  defaultExerciseDates,
  isLastLessonOrder,
} from "@/lib/topic-assessment";
import { normalizeQuestionMarks } from "@/lib/question-marks";
import { resolveLessonAudioContentType } from "@/lib/lesson-audio";
import type {
  AdminStats,
  CreateExamData,
  CreateExerciseData,
  CreateQuestionData,
  CreateStudentData,
  CreateTeacherData,
  UpdateTeacherData,
  Exam,
  ExamDetail,
  ExamSubmissionAdmin,
  Exercise,
  ExerciseDetail,
  ExerciseSubmissionAdmin,
  Question,
  QuestionAdmin,
  StudentProfile,
  Topic,
  UpdateStudentData,
  User,
  MarhalahAdmin,
  UpdateMarhalahData,
  MarhalahResultsRoster,
} from "@/lib/types";

export interface CreateTopicData {
  marhalah: number;
  order: number;
  title: string;
  arabic_title?: string;
  content?: string;
  arabic_content: string;
  examples?: string;
  audio?: File | null;
  pdf?: File | null;
}

async function uploadLessonFile(
  bucket: "lesson-audio" | "lesson-pdfs",
  file: File,
  topicId: number
) {
  const supabase = getSupabase();
  const ext = file.name.split(".").pop() ?? "bin";
  const path = `topics/${topicId}/${Date.now()}.${ext}`;
  const contentType =
    bucket === "lesson-audio"
      ? resolveLessonAudioContentType(file)
      : file.type || "application/pdf";

  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    upsert: true,
    contentType,
  });
  if (error) throw new SupabaseApiError(error.message);
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

function mapQuestionRow(q: Record<string, unknown>): QuestionAdmin {
  return {
    id: q.id as number,
    type: q.type as QuestionAdmin["type"],
    text: q.text as string,
    arabic_text: (q.arabic_text as string) || undefined,
    options: (q.options as string[]) ?? [],
    correct_answer: (q.correct_answer as string) || undefined,
    order: q.order as number,
    max_score: normalizeQuestionMarks(q.max_score),
    exercise: (q.exercise_id as number) ?? undefined,
    exam: (q.exam_id as number) ?? undefined,
  };
}

async function resetExerciseSubmissions(exerciseId: number): Promise<void> {
  throwIfError(
    await getSupabase().rpc("reset_exercise_submissions", {
      p_exercise_id: exerciseId,
    })
  );
}

async function resetExamSubmissions(examId: number): Promise<void> {
  throwIfError(
    await getSupabase().rpc("reset_exam_submissions", {
      p_exam_id: examId,
    })
  );
}

async function enrichTopicWithAssessment(topic: Topic): Promise<Topic> {
  const supabase = getSupabase();
  const marhalahId = await resolveMarhalahIdByNumber(topic.marhalah);
  const siblings = throwIfError(
    await supabase.from("topics").select("order").eq("marhalah_id", marhalahId)
  ) as { order: number }[];
  const is_last_lesson = isLastLessonOrder(
    topic.order,
    siblings.map((row) => row.order)
  );

  const exercise = (
    await supabase
      .from("exercises")
      .select("id")
      .eq("topic_id", topic.id)
      .maybeSingle()
  ).data;

  let exercise_question_count = 0;
  if (exercise?.id) {
    exercise_question_count =
      (
        await supabase
          .from("questions")
          .select("id", { count: "exact", head: true })
          .eq("exercise_id", exercise.id)
      ).count ?? 0;
  }

  return {
    ...topic,
    is_last_lesson,
    exercise_id: exercise?.id,
    exercise_question_count,
  };
}

async function buildStudentProfile(studentId: string): Promise<StudentProfile> {
  const supabase = getSupabase();
  const profile = throwIfError(
    await supabase.from("profiles").select("*").eq("id", studentId).single()
  );

  const marhalah = throwIfError(
    await supabase
      .from("marhalahs")
      .select("id, title")
      .eq("number", profile.current_marhalah)
      .single()
  ) as { id: number; title: string };

  const topics = throwIfError(
    await supabase
      .from("topics")
      .select("id")
      .eq("marhalah_id", marhalah.id)
      .eq("is_published", true)
  ) as { id: number }[];

  const completions = throwIfError(
    await supabase
      .from("topic_completions")
      .select("topic_id")
      .eq("student_id", studentId)
      .eq("is_current", true)
      .in(
        "topic_id",
        topics.map((t) => t.id)
      )
  ) as { topic_id: number }[];

  const total = topics.length;
  const completed = completions.length;

  return {
    ...mapProfileRow(profile),
    current_marhalah: profile.current_marhalah,
    current_marhalah_title: marhalah.title,
    progress_percent: total ? Math.round((completed / total) * 100) : 0,
    topics_completed: completed,
    total_topics: total,
    has_attempted_exercise: profile.has_attempted_exercise,
  };
}

export const adminApi = {
  getRegistrationPhaseNumber: async (): Promise<number> => {
    const value = throwIfError(
      await getSupabase().rpc("get_registration_phase_number")
    );
    return Number(value);
  },

  updateRegistrationPhaseNumber: async (value: number): Promise<number> => {
    const result = throwIfError(
      await getSupabase().rpc("set_registration_phase_number", {
        p_phase_number: value,
      })
    );
    return Number(result);
  },

  getStats: async (): Promise<AdminStats> => {
    const supabase = getSupabase();
    const [students, marhalahs, topics, exercises, exams] = await Promise.all([
      supabase
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "student"),
      supabase.from("marhalahs").select("id", { count: "exact", head: true }),
      supabase.from("topics").select("id", { count: "exact", head: true }),
      supabase.from("exercises").select("id", { count: "exact", head: true }),
      supabase.from("exams").select("id", { count: "exact", head: true }),
    ]);

    return {
      total_students: students.count ?? 0,
      total_marhalahs: marhalahs.count ?? 0,
      total_topics: topics.count ?? 0,
      total_assessments: (exercises.count ?? 0) + (exams.count ?? 0),
    };
  },

  getMarhalahs: async (): Promise<MarhalahAdmin[]> => {
    const rows = throwIfError(
      await getSupabase().from("marhalahs").select("*").order("order")
    ) as Record<string, unknown>[];

    const result: MarhalahAdmin[] = [];
    for (const row of rows) {
      const { count, error } = await getSupabase()
        .from("topics")
        .select("id", { count: "exact", head: true })
        .eq("marhalah_id", row.id as number);
      if (error) throw new SupabaseApiError(error.message);
      result.push({
        id: row.id as number,
        number: row.number as number,
        title: row.title as string,
        description: (row.description as string) ?? "",
        unlock_threshold: row.unlock_threshold as number,
        order: row.order as number,
        topics_count: count ?? 0,
      });
    }
    return result;
  },

  getMarhalah: async (number: number): Promise<MarhalahAdmin> => {
    const row = throwIfError(
      await getSupabase().from("marhalahs").select("*").eq("number", number).single()
    ) as Record<string, unknown>;

    const { count, error: topicsError } = await getSupabase()
      .from("topics")
      .select("id", { count: "exact", head: true })
      .eq("marhalah_id", row.id as number);
    if (topicsError) throw new SupabaseApiError(topicsError.message);

    return {
      id: row.id as number,
      number: row.number as number,
      title: row.title as string,
      description: (row.description as string) ?? "",
      unlock_threshold: row.unlock_threshold as number,
      order: row.order as number,
      topics_count: count ?? 0,
    };
  },

  updateMarhalah: async (
    number: number,
    data: UpdateMarhalahData
  ): Promise<MarhalahAdmin> => {
    const payload: Record<string, unknown> = {};
    if (data.title != null) payload.title = data.title.trim();
    if (data.description != null) payload.description = data.description.trim();
    if (data.unlock_threshold != null) payload.unlock_threshold = data.unlock_threshold;
    if (data.order != null) payload.order = data.order;

    const row = throwIfError(
      await getSupabase()
        .from("marhalahs")
        .update(payload)
        .eq("number", number)
        .select("*")
        .single()
    ) as Record<string, unknown>;

    const { count, error: topicsError } = await getSupabase()
      .from("topics")
      .select("id", { count: "exact", head: true })
      .eq("marhalah_id", row.id as number);
    if (topicsError) throw new SupabaseApiError(topicsError.message);

    return {
      id: row.id as number,
      number: row.number as number,
      title: row.title as string,
      description: (row.description as string) ?? "",
      unlock_threshold: row.unlock_threshold as number,
      order: row.order as number,
      topics_count: count ?? 0,
    };
  },

  getStudents: async (): Promise<User[]> => {
    const rows = throwIfError(
      await getSupabase()
        .from("profiles")
        .select("*")
        .eq("role", "student")
        .order("created_at", { ascending: false })
    );
    return (rows ?? []).map((row) => mapProfileRow(row));
  },

  createStudent: async (
    data: CreateStudentData
  ): Promise<User & { login_phone?: string; temporary_password?: string }> => {
    const phone = normalizePhone(data.phone);
    const registrationNumber = data.registration_number?.trim() || undefined;
    const result = await invokeEdgeFunction<{
      profile: Record<string, unknown>;
      login_phone?: string;
      temporary_password?: string;
    }>("create-student", {
      first_name: data.first_name,
      last_name: data.last_name,
      phone,
      gender: data.gender,
      current_marhalah: data.current_marhalah,
      password: data.password,
      registration_number: registrationNumber,
    });

    const profile = mapProfileRow(result.profile);

    if (!registrationNumber && profile.registration_number) {
      const phaseNumber = await adminApi.getRegistrationPhaseNumber();
      const match = profile.registration_number.match(/^(\d+)\.(\d+)\.(\d+[A-Z])$/);
      if (match && match[2] !== String(phaseNumber)) {
        const adjustedNumber = `${match[1]}.${phaseNumber}.${match[3]}`;
        const { data: duplicate } = await getSupabase()
          .from("profiles")
          .select("id")
          .eq("registration_number", adjustedNumber)
          .neq("id", profile.id)
          .maybeSingle();
        if (duplicate) {
          throw new SupabaseApiError("Registration number already in use", 400);
        }
        throwIfError(
          await getSupabase()
            .from("profiles")
            .update({ registration_number: adjustedNumber })
            .eq("id", profile.id)
        );
        profile.registration_number = adjustedNumber;
      }
    }

    if (
      registrationNumber &&
      profile.registration_number !== registrationNumber
    ) {
      const { data: taken } = await getSupabase()
        .from("profiles")
        .select("id")
        .eq("registration_number", registrationNumber)
        .neq("id", profile.id)
        .maybeSingle();
      if (taken) {
        throw new SupabaseApiError("Registration number already in use", 400);
      }
      throwIfError(
        await getSupabase()
          .from("profiles")
          .update({ registration_number: registrationNumber })
          .eq("id", profile.id)
      );
      profile.registration_number = registrationNumber;
    }

    return {
      ...profile,
      login_phone: result.login_phone ?? phone,
      temporary_password: result.temporary_password,
    };
  },

  getTeachers: async (): Promise<User[]> => {
    const rows = throwIfError(
      await getSupabase()
        .from("profiles")
        .select("*")
        .eq("role", "teacher")
        .order("created_at", { ascending: false })
    );
    return (rows ?? []).map((row) => mapProfileRow(row));
  },

  getTeacher: async (id: string): Promise<User> => {
    const row = throwIfError(
      await getSupabase()
        .from("profiles")
        .select("*")
        .eq("id", id)
        .eq("role", "teacher")
        .maybeSingle()
    );
    if (!row) throw new SupabaseApiError("Teacher not found", 404);
    return mapProfileRow(row);
  },

  createTeacher: async (
    data: CreateTeacherData
  ): Promise<User & { login_phone?: string; temporary_password?: string }> => {
    const phone = normalizePhone(data.phone);
    const result = await invokeEdgeFunction<{
      profile: Record<string, unknown>;
      login_phone?: string;
      temporary_password?: string;
    }>("create-teacher", {
      phone,
      password: data.password.trim(),
      first_name: data.first_name,
      last_name: data.last_name,
      gender: data.gender,
      managed_marhalah: data.managed_marhalah,
    });
    return {
      ...mapProfileRow(result.profile),
      login_phone: result.login_phone ?? phone,
      temporary_password: result.temporary_password,
    };
  },

  updateTeacher: async (
    id: string,
    data: UpdateTeacherData
  ): Promise<User & { login_phone?: string }> => {
    const result = await invokeEdgeFunction<{
      profile: Record<string, unknown>;
      login_phone?: string;
    }>("update-teacher", {
      teacher_id: id,
      phone: data.phone ? normalizePhone(data.phone) : undefined,
      password: data.change_password ? data.password?.trim() : undefined,
      first_name: data.first_name,
      last_name: data.last_name,
      gender: data.gender,
      managed_marhalah: data.managed_marhalah,
    });
    return {
      ...mapProfileRow(result.profile),
      login_phone: result.login_phone,
    };
  },

  getStudent: async (id: string): Promise<StudentProfile> => buildStudentProfile(id),

  updateStudent: async (
    id: string,
    data: UpdateStudentData
  ): Promise<StudentProfile> => {
    await invokeEdgeFunction("update-student", {
      student_id: id,
      ...data,
      ...(data.phone ? { phone: normalizePhone(data.phone) } : {}),
    });
    return buildStudentProfile(id);
  },

  manuallyPromoteStudent: async (
    id: string,
    expectedCurrentMarhalah: number
  ): Promise<number> => {
    const nextMarhalah = throwIfError(
      await getSupabase().rpc("admin_manually_promote_student", {
        p_student_id: id,
        p_expected_current_marhalah: expectedCurrentMarhalah,
      })
    );
    return Number(nextMarhalah);
  },

  deleteStudent: async (id: string): Promise<void> => {
    await invokeEdgeFunction("delete-student", { student_id: id });
  },

  deleteTeacher: async (id: string): Promise<void> => {
    await invokeEdgeFunction("delete-teacher", { teacher_id: id });
  },

  upsertManualScore: async (data: {
    student_id: string;
    marhalah: number;
    type: "halaqah" | "tadreeb";
    score: number;
    max_score?: number;
    notes?: string;
  }) => {
    const marhalahId = await resolveMarhalahIdByNumber(data.marhalah);
    throwIfError(
      await getSupabase().rpc("upsert_manual_score", {
        p_student_id: data.student_id,
        p_marhalah_id: marhalahId,
        p_type: data.type,
        p_score: data.score,
        p_max_score: data.max_score ?? 20,
        p_notes: data.notes ?? "",
      })
    );
  },

  getManualScores: async (studentId: string, marhalah: number) => {
    const marhalahId = await resolveMarhalahIdByNumber(marhalah);
    const rows = throwIfError(
      await getSupabase()
        .from("manual_scores")
        .select("*")
        .eq("student_id", studentId)
        .eq("marhalah_id", marhalahId)
        .eq("is_current", true)
    );
    return (rows ?? []) as Array<{
      type: string;
      score: number;
      max_score: number;
    }>;
  },

  assignRegistrationNumber: async (id: string): Promise<StudentProfile> => {
    throwIfError(
      await getSupabase().rpc("admin_assign_registration_number", {
        p_student_id: id,
      })
    );
    return buildStudentProfile(id);
  },

  getTopics: async (marhalahNumber?: number): Promise<Topic[]> => {
    let query = getSupabase().from("topics").select("*").order("order");
    if (marhalahNumber != null) {
      const marhalahId = await resolveMarhalahIdByNumber(marhalahNumber);
      query = query.eq("marhalah_id", marhalahId);
    }
    const rows = throwIfError(await query) as Record<string, unknown>[];
    const topics: Topic[] = [];
    for (const t of rows) {
      const marhalahNumberValue = await resolveMarhalahNumberById(t.marhalah_id as number);
      topics.push({
        id: t.id as number,
        marhalah: marhalahNumberValue,
        order: t.order as number,
        title: t.title as string,
        arabic_title: (t.arabic_title as string) || undefined,
        content: (t.content as string) || undefined,
        arabic_content: (t.arabic_content as string) || "",
        examples: (t.examples as string) || undefined,
        audio_url: (t.audio_url as string) ?? undefined,
        pdf_url: (t.pdf_url as string) ?? undefined,
        is_completed: false,
        status: "active",
        is_unlocked: Boolean(t.is_published),
      });
    }
    return topics;
  },

  createTopic: async (data: CreateTopicData): Promise<Topic> => {
    const supabase = getSupabase();
    const marhalahId = await resolveMarhalahIdByNumber(data.marhalah);

    let audio_url: string | null = null;
    let pdf_url: string | null = null;

    const inserted = throwIfError(
      await supabase.rpc("admin_create_topic", {
        p_marhalah_id: marhalahId,
        p_order: data.order,
        p_title: data.title,
        p_arabic_title: data.arabic_title ?? "",
        p_content: data.content ?? "",
        p_arabic_content: data.arabic_content ?? "",
        p_examples: data.examples ?? "",
      })
    ) as Record<string, unknown>;

    const topicId = inserted.id as number;

    if (data.audio) {
      audio_url = await uploadLessonFile("lesson-audio", data.audio, topicId);
    }
    if (data.pdf) {
      pdf_url = await uploadLessonFile("lesson-pdfs", data.pdf, topicId);
    }

    if (audio_url || pdf_url) {
      throwIfError(
        await supabase.rpc("admin_update_topic", {
          p_id: topicId,
          p_marhalah_id: marhalahId,
          p_order: data.order,
          p_title: data.title,
          p_arabic_title: data.arabic_title ?? "",
          p_content: data.content ?? "",
          p_arabic_content: data.arabic_content ?? "",
          p_examples: data.examples ?? "",
          p_audio_url: audio_url,
          p_pdf_url: pdf_url,
        })
      );
    }

    return adminApi.getTopic(topicId);
  },

  getTopic: async (id: number): Promise<Topic> => {
    const row = throwIfError(
      await getSupabase().from("topics").select("*").eq("id", id).single()
    ) as Record<string, unknown>;
    const marhalahNumber = await resolveMarhalahNumberById(row.marhalah_id as number);
    return enrichTopicWithAssessment({
      id: row.id as number,
      marhalah: marhalahNumber,
      order: row.order as number,
      title: row.title as string,
      arabic_title: (row.arabic_title as string) || undefined,
      content: (row.content as string) || undefined,
      arabic_content: (row.arabic_content as string) || "",
      examples: (row.examples as string) || undefined,
      audio_url: (row.audio_url as string) ?? undefined,
      pdf_url: (row.pdf_url as string) ?? undefined,
      is_completed: false,
      status: "active",
      is_unlocked: Boolean(row.is_published),
    });
  },

  setTopicUnlocked: async (id: number, unlocked: boolean): Promise<Topic> => {
    throwIfError(
      await getSupabase().rpc("set_topic_unlocked", {
        p_topic_id: id,
        p_unlocked: unlocked,
      })
    );
    return adminApi.getTopic(id);
  },

  ensureTopicExercise: async (topicId: number): Promise<ExerciseDetail> => {
    const topic = await adminApi.getTopic(topicId);
    if (topic.exercise_id) {
      return adminApi.getExercise(topic.exercise_id);
    }

    const dates = defaultExerciseDates();
    const created = await adminApi.createExercise({
      marhalah: topic.marhalah,
      topic_id: topicId,
      title: `${topic.title} — Exercise`,
      start_date: dates.start_date,
      end_date: dates.end_date,
    });
    return adminApi.getExercise(created.id);
  },

  ensureMarhalahExam: async (marhalahNumber: number): Promise<ExamDetail> => {
    const existing = (await adminApi.getExams(marhalahNumber))[0];
    if (existing) {
      return adminApi.getExam(existing.id);
    }

    const dates = defaultExamDates();
    const created = await adminApi.createExam({
      marhalah: marhalahNumber,
      title: `Marḥalah ${marhalahNumber} Exam`,
      duration_minutes: 60,
      start_date: dates.start_date,
      end_date: dates.end_date,
    });
    return adminApi.getExam(created.id);
  },

  updateTopic: async (data: CreateTopicData & { id: number }): Promise<Topic> => {
    const supabase = getSupabase();
    const marhalahId = await resolveMarhalahIdByNumber(data.marhalah);
    const existing = await adminApi.getTopic(data.id);
    let audio_url = existing.audio_url ?? null;
    let pdf_url = existing.pdf_url ?? null;

    if (data.audio) {
      audio_url = await uploadLessonFile("lesson-audio", data.audio, data.id);
    }
    if (data.pdf) {
      pdf_url = await uploadLessonFile("lesson-pdfs", data.pdf, data.id);
    }

    throwIfError(
      await supabase.rpc("admin_update_topic", {
        p_id: data.id,
        p_marhalah_id: marhalahId,
        p_order: data.order,
        p_title: data.title,
        p_arabic_title: data.arabic_title ?? "",
        p_content: data.content ?? "",
        p_arabic_content: data.arabic_content ?? "",
        p_examples: data.examples ?? "",
        p_audio_url: audio_url,
        p_pdf_url: pdf_url,
      })
    );

    return adminApi.getTopic(data.id);
  },

  deleteTopic: async (id: number): Promise<void> => {
    throwIfError(await getSupabase().rpc("admin_delete_topic", { p_id: id }));
  },

  getExercises: async (marhalahNumber?: number): Promise<Exercise[]> => {
    const supabase = getSupabase();
    let query = supabase.from("exercises").select("*").order("start_date");
    if (marhalahNumber != null) {
      const marhalahId = await resolveMarhalahIdByNumber(marhalahNumber);
      query = query.eq("marhalah_id", marhalahId);
    }
    const rows = throwIfError(await query) as Record<string, unknown>[];

    const exercises: Exercise[] = [];
    for (const e of rows) {
      const exerciseId = e.id as number;
      const questionCount = (
        await supabase
          .from("questions")
          .select("id", { count: "exact", head: true })
          .eq("exercise_id", exerciseId)
      ).count;
      const submissionCount = (
        await supabase
          .from("exercise_submissions")
          .select("id", { count: "exact", head: true })
          .eq("exercise_id", exerciseId)
          .eq("is_current", true)
      ).count;

      exercises.push({
        id: exerciseId,
        marhalah: e.marhalah_id as number,
        topic_id: (e.topic_id as number) ?? undefined,
        title: e.title as string,
        description: (e.description as string) || undefined,
        start_date: e.start_date as string,
        end_date: e.end_date as string,
        status: "open",
        question_count: questionCount ?? 0,
        has_submitted: false,
        submission_count: submissionCount ?? 0,
      });
    }
    return exercises;
  },

  createExercise: async (data: CreateExerciseData): Promise<Exercise> => {
    const supabase = getSupabase();
    const marhalahId = await resolveMarhalahIdByNumber(data.marhalah);
    const inserted = throwIfError(
      await supabase
        .from("exercises")
        .insert({
          marhalah_id: marhalahId,
          topic_id: data.topic_id ?? null,
          title: data.title,
          description: data.description ?? "",
          start_date: data.start_date,
          end_date: data.end_date,
        })
        .select("*")
        .single()
    ) as Record<string, unknown>;

    if (data.question_text?.trim()) {
      const qType = data.question_type ?? "mcq";
      throwIfError(
        await supabase.from("questions").insert({
          exercise_id: inserted.id,
          type: qType,
          text: data.question_text.trim(),
          options: qType === "mcq" ? (data.question_options ?? []) : [],
          correct_answer:
            qType === "true_false"
              ? data.correct_answer || "true"
              : (data.correct_answer ?? data.question_options?.[0] ?? ""),
          order: 1,
          max_score: normalizeQuestionMarks(data.question_max_score),
        })
      );
    }

    return {
      id: inserted.id as number,
      marhalah: inserted.marhalah_id as number,
      title: inserted.title as string,
      description: (inserted.description as string) || undefined,
      start_date: inserted.start_date as string,
      end_date: inserted.end_date as string,
      status: "open",
      question_count: data.question_text ? 1 : 0,
      has_submitted: false,
    };
  },

  updateExercise: async (
    id: number,
    data: Partial<CreateExerciseData>
  ): Promise<Exercise> => {
    const payload: Record<string, unknown> = {};
    if (data.marhalah != null) {
      payload.marhalah_id = await resolveMarhalahIdByNumber(data.marhalah);
    }
    if (data.title != null) payload.title = data.title;
    if (data.description != null) payload.description = data.description;
    if (data.start_date != null) payload.start_date = data.start_date;
    if (data.end_date != null) payload.end_date = data.end_date;
    throwIfError(
      await getSupabase().from("exercises").update(payload).eq("id", id)
    );
    const rows = await adminApi.getExercises();
    return rows.find((e) => e.id === id)!;
  },

  deleteExercise: async (id: number): Promise<void> => {
    throwIfError(await getSupabase().from("exercises").delete().eq("id", id));
  },

  getExercise: async (id: number): Promise<ExerciseDetail> => {
    const exercise = throwIfError(
      await getSupabase().from("exercises").select("*").eq("id", id).single()
    ) as Record<string, unknown>;
    const questions = throwIfError(
      await getSupabase()
        .from("questions")
        .select("*")
        .eq("exercise_id", id)
        .order("order")
    ) as Record<string, unknown>[];
    const marhalahNumber = await resolveMarhalahNumberById(exercise.marhalah_id as number);

    return {
      id: exercise.id as number,
      marhalah: marhalahNumber,
      title: exercise.title as string,
      description: (exercise.description as string) || undefined,
      start_date: exercise.start_date as string,
      end_date: exercise.end_date as string,
      status: "open",
      question_count: questions.length,
      has_submitted: false,
      questions: questions.map(mapQuestionRow),
    };
  },

  addExerciseQuestion: async (
    exerciseId: number,
    data: CreateQuestionData
  ): Promise<Question> => {
    const supabase = getSupabase();
    let order = data.order;
    if (order == null) {
      const last = (
        await supabase
          .from("questions")
          .select("order")
          .eq("exercise_id", exerciseId)
          .order("order", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data;
      order = last ? Number(last.order) + 1 : 1;
    }

    const row = throwIfError(
      await supabase
        .from("questions")
        .insert({
          exercise_id: exerciseId,
          type: data.type,
          text: data.text,
          arabic_text: data.arabic_text ?? "",
          options: data.options ?? [],
          correct_answer: data.correct_answer ?? "",
          order,
          max_score: normalizeQuestionMarks(data.max_score),
        })
        .select("*")
        .single()
    );
    await resetExerciseSubmissions(exerciseId);
    return mapQuestionRow(row);
  },

  updateExerciseQuestion: async (
    exerciseId: number,
    questionId: number,
    data: Partial<CreateQuestionData>
  ): Promise<Question> => {
    const payload: Record<string, unknown> = {};
    if (data.type != null) payload.type = data.type;
    if (data.text != null) payload.text = data.text;
    if (data.arabic_text != null) payload.arabic_text = data.arabic_text;
    if (data.options != null) payload.options = data.options;
    if (data.correct_answer != null) payload.correct_answer = data.correct_answer;
    if (data.order != null) payload.order = data.order;
    if (data.max_score !== undefined) {
      payload.max_score = normalizeQuestionMarks(data.max_score);
    }

    const row = throwIfError(
      await getSupabase()
        .from("questions")
        .update(payload)
        .eq("id", questionId)
        .eq("exercise_id", exerciseId)
        .select("*")
        .single()
    );
    await resetExerciseSubmissions(exerciseId);
    return mapQuestionRow(row);
  },

  deleteExerciseQuestion: async (
    exerciseId: number,
    questionId: number
  ): Promise<void> => {
    throwIfError(
      await getSupabase()
        .from("questions")
        .delete()
        .eq("id", questionId)
        .eq("exercise_id", exerciseId)
    );
    await resetExerciseSubmissions(exerciseId);
  },

  getExerciseSubmissions: async (
    exerciseId: number,
    pendingOnly?: boolean
  ): Promise<ExerciseSubmissionAdmin[]> => {
    const supabase = getSupabase();
    let query = supabase
      .from("exercise_submissions")
      .select(
        `
        *,
        profiles:student_id ( first_name, last_name, phone ),
        exercise_answer_grades (
          id, question_id, answer_text, score, max_score, feedback, graded_at,
          questions:question_id ( text, type, correct_answer )
        )
      `
      )
      .eq("exercise_id", exerciseId)
      .eq("is_current", true)
      .order("submitted_at", { ascending: false });

    if (pendingOnly) {
      query = query.eq("grading_status", "pending_manual");
    }

    const rows = throwIfError(await query) as Record<string, unknown>[];

    return rows.map((row) => {
      const profile = row.profiles as {
        first_name: string;
        last_name: string;
        phone?: string | null;
      };
      const grades = (row.exercise_answer_grades as Record<string, unknown>[]) ?? [];
      const phone = (profile?.phone ?? "").replace(/\D/g, "");
      return {
        id: row.id as number,
        student: row.student_id as string,
        student_name: phone || `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim(),
        student_phone: phone,
        exercise: row.exercise_id as number,
        answers: row.answers as Record<string, string>,
        score: Number(row.score),
        max_score: Number(row.max_score),
        grading_status: row.grading_status as ExerciseSubmissionAdmin["grading_status"],
        submitted_at: row.submitted_at as string,
        answer_grades: grades.map((g) => {
          const question = g.questions as {
            text: string;
            type: string;
            correct_answer?: string;
          };
          return {
            id: g.id as number,
            question_id: g.question_id as number,
            question_text: question?.text ?? "",
            question_type: question?.type as ExerciseSubmissionAdmin["answer_grades"][0]["question_type"],
            answer_text: g.answer_text as string,
            correct_answer: question?.correct_answer || undefined,
            score: g.score != null ? Number(g.score) : null,
            max_score: Number(g.max_score),
            feedback: (g.feedback as string) || undefined,
            graded_at: (g.graded_at as string) ?? null,
          };
        }),
      };
    });
  },

  gradeExerciseAnswer: async (
    gradeId: number,
    data: { score: number; feedback?: string }
  ) => {
    const result = throwIfError(
      await getSupabase().rpc("grade_exercise_answer", {
        p_grade_id: gradeId,
        p_score: data.score,
        p_feedback: data.feedback ?? "",
      })
    );
    return result;
  },

  getExams: async (marhalahNumber?: number): Promise<Exam[]> => {
    let query = getSupabase().from("exams").select("*").order("start_date");
    if (marhalahNumber != null) {
      const marhalahId = await resolveMarhalahIdByNumber(marhalahNumber);
      query = query.eq("marhalah_id", marhalahId);
    }
    const rows = throwIfError(await query) as Record<string, unknown>[];
    const supabase = getSupabase();
    const exams: Exam[] = [];
    for (const e of rows) {
      const examId = e.id as number;
      const { count, error } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("exam_id", examId);
      if (error) throw new SupabaseApiError(error.message);
      const submissionCount = (
        await supabase
          .from("exam_submissions")
          .select("id", { count: "exact", head: true })
          .eq("exam_id", examId)
          .eq("is_current", true)
          .not("submitted_at", "is", null)
      ).count;
      const marhalahNumber = await resolveMarhalahNumberById(e.marhalah_id as number);
      exams.push({
        id: examId,
        marhalah: marhalahNumber,
        title: e.title as string,
        description: (e.description as string) || undefined,
        duration_minutes: Number(e.duration_minutes),
        start_date: e.start_date as string,
        end_date: e.end_date as string,
        status: "open",
        is_locked: Boolean(e.is_locked),
        question_count: count ?? 0,
        has_submitted: false,
        submission_count: submissionCount ?? 0,
      });
    }
    return exams;
  },

  createExam: async (data: CreateExamData): Promise<Exam> => {
    const marhalahId = await resolveMarhalahIdByNumber(data.marhalah);
    const row = throwIfError(
      await getSupabase()
        .from("exams")
        .insert({
          marhalah_id: marhalahId,
          title: data.title,
          description: data.description ?? "",
          duration_minutes: data.duration_minutes ?? 60,
          start_date: data.start_date,
          end_date: data.end_date,
        })
        .select("*")
        .single()
    ) as Record<string, unknown>;
    const marhalahNumber = await resolveMarhalahNumberById(row.marhalah_id as number);
    return {
      id: row.id as number,
      marhalah: marhalahNumber,
      title: row.title as string,
      description: (row.description as string) || undefined,
      duration_minutes: Number(row.duration_minutes),
      start_date: row.start_date as string,
      end_date: row.end_date as string,
      status: "open",
      is_locked: Boolean(row.is_locked),
      question_count: 0,
      has_submitted: false,
    };
  },

  setExamLock: async (id: number, locked: boolean): Promise<Exam> => {
    throwIfError(
      await getSupabase().rpc("admin_set_exam_lock", {
        p_exam_id: id,
        p_locked: locked,
      })
    );
    const rows = await adminApi.getExams();
    return rows.find((e) => e.id === id)!;
  },

  updateExam: async (
    id: number,
    data: Partial<CreateExamData>
  ): Promise<Exam> => {
    const payload: Record<string, unknown> = {};
    if (data.marhalah != null) {
      payload.marhalah_id = await resolveMarhalahIdByNumber(data.marhalah);
    }
    if (data.title != null) payload.title = data.title;
    if (data.description != null) payload.description = data.description;
    if (data.duration_minutes != null) payload.duration_minutes = data.duration_minutes;
    if (data.start_date != null) payload.start_date = data.start_date;
    if (data.end_date != null) payload.end_date = data.end_date;
    throwIfError(await getSupabase().from("exams").update(payload).eq("id", id));
    const rows = await adminApi.getExams();
    return rows.find((e) => e.id === id)!;
  },

  deleteExam: async (id: number): Promise<void> => {
    throwIfError(await getSupabase().from("exams").delete().eq("id", id));
  },

  getExam: async (id: number): Promise<ExamDetail> => {
    const exam = throwIfError(
      await getSupabase().from("exams").select("*").eq("id", id).single()
    ) as Record<string, unknown>;
    const questions = throwIfError(
      await getSupabase()
        .from("questions")
        .select("*")
        .eq("exam_id", id)
        .order("order")
    ) as Record<string, unknown>[];
    const marhalahNumber = await resolveMarhalahNumberById(exam.marhalah_id as number);

    return {
      id: exam.id as number,
      marhalah: marhalahNumber,
      title: exam.title as string,
      description: (exam.description as string) || undefined,
      duration_minutes: Number(exam.duration_minutes),
      start_date: exam.start_date as string,
      end_date: exam.end_date as string,
      status: "open",
      is_locked: Boolean(exam.is_locked),
      question_count: questions.length,
      has_submitted: false,
      questions: questions.map(mapQuestionRow),
    };
  },

  addExamQuestion: async (
    examId: number,
    data: CreateQuestionData
  ): Promise<Question> => {
    const supabase = getSupabase();
    let order = data.order;
    if (order == null) {
      const last = (
        await supabase
          .from("questions")
          .select("order")
          .eq("exam_id", examId)
          .order("order", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data;
      order = last ? Number(last.order) + 1 : 1;
    }

    const row = throwIfError(
      await supabase
        .from("questions")
        .insert({
          exam_id: examId,
          type: data.type,
          text: data.text,
          arabic_text: data.arabic_text ?? "",
          options: data.options ?? [],
          correct_answer: data.correct_answer ?? "",
          order,
          max_score: normalizeQuestionMarks(data.max_score),
        })
        .select("*")
        .single()
    );
    await resetExamSubmissions(examId);
    return mapQuestionRow(row);
  },

  updateExamQuestion: async (
    examId: number,
    questionId: number,
    data: Partial<CreateQuestionData>
  ): Promise<Question> => {
    const payload: Record<string, unknown> = {};
    if (data.type != null) payload.type = data.type;
    if (data.text != null) payload.text = data.text;
    if (data.arabic_text != null) payload.arabic_text = data.arabic_text;
    if (data.options != null) payload.options = data.options;
    if (data.correct_answer != null) payload.correct_answer = data.correct_answer;
    if (data.order != null) payload.order = data.order;
    if (data.max_score !== undefined) {
      payload.max_score = normalizeQuestionMarks(data.max_score);
    }

    const row = throwIfError(
      await getSupabase()
        .from("questions")
        .update(payload)
        .eq("id", questionId)
        .eq("exam_id", examId)
        .select("*")
        .single()
    );
    await resetExamSubmissions(examId);
    return mapQuestionRow(row);
  },

  deleteExamQuestion: async (examId: number, questionId: number): Promise<void> => {
    throwIfError(
      await getSupabase()
        .from("questions")
        .delete()
        .eq("id", questionId)
        .eq("exam_id", examId)
    );
    await resetExamSubmissions(examId);
  },

  getExamSubmissions: async (
    examId: number,
    pendingOnly?: boolean
  ): Promise<ExamSubmissionAdmin[]> => {
    const supabase = getSupabase();
    let query = supabase
      .from("exam_submissions")
      .select(
        `
        *,
        profiles:student_id ( first_name, last_name, phone ),
        exam_answer_grades (
          id, question_id, answer_text, score, max_score, feedback, graded_at,
          questions:question_id ( text, type, correct_answer )
        )
      `
      )
      .eq("exam_id", examId)
      .eq("is_current", true)
      .not("submitted_at", "is", null)
      .order("submitted_at", { ascending: false });

    if (pendingOnly) {
      query = query.eq("grading_status", "pending_manual");
    }

    const rows = throwIfError(await query) as Record<string, unknown>[];

    return rows.map((row) => {
      const profile = row.profiles as {
        first_name: string;
        last_name: string;
        phone?: string | null;
      };
      const grades = (row.exam_answer_grades as Record<string, unknown>[]) ?? [];
      const phone = (profile?.phone ?? "").replace(/\D/g, "");
      return {
        id: row.id as number,
        student: row.student_id as string,
        student_name: phone || `${profile?.first_name ?? ""} ${profile?.last_name ?? ""}`.trim(),
        student_phone: phone,
        exam: row.exam_id as number,
        answers: row.answers as Record<string, string>,
        score: Number(row.score),
        max_score: Number(row.max_score),
        grading_status: row.grading_status as ExamSubmissionAdmin["grading_status"],
        submitted_at: row.submitted_at as string,
        answer_grades: grades.map((g) => {
          const question = g.questions as {
            text: string;
            type: string;
            correct_answer?: string;
          };
          return {
            id: g.id as number,
            question_id: g.question_id as number,
            question_text: question?.text ?? "",
            question_type: question?.type as ExamSubmissionAdmin["answer_grades"][0]["question_type"],
            answer_text: g.answer_text as string,
            correct_answer: question?.correct_answer || undefined,
            score: g.score != null ? Number(g.score) : null,
            max_score: Number(g.max_score),
            feedback: (g.feedback as string) || undefined,
            graded_at: (g.graded_at as string) ?? null,
          };
        }),
      };
    });
  },

  gradeExamAnswer: async (
    gradeId: number,
    data: { score: number; feedback?: string }
  ) => {
    const result = throwIfError(
      await getSupabase().rpc("grade_exam_answer", {
        p_grade_id: gradeId,
        p_score: data.score,
        p_feedback: data.feedback ?? "",
      })
    );
    return result;
  },

  getMarhalahResultsRoster: async (
    marhalahNumber: number
  ): Promise<MarhalahResultsRoster> => {
    const data = throwIfError(
      await getSupabase().rpc("get_marhalah_results_roster_with_manual_scores", {
        p_marhalah_number: marhalahNumber,
      })
    ) as MarhalahResultsRoster | null;

    if (!data || typeof data !== "object") {
      return {
        marhalah_number: marhalahNumber,
        marhalah_id: marhalahNumber,
        columns: [],
        rows: [],
      };
    }

    return {
      marhalah_number: Number(data.marhalah_number),
      marhalah_id: Number(data.marhalah_id),
      columns: (data.columns ?? []).map((col) => ({
        topic_id: Number(col.topic_id),
        order: Number(col.order),
        title: String(col.title ?? ""),
        exercise_id: Number(col.exercise_id),
      })),
      rows: (data.rows ?? []).map((row) => ({
        student_id: String(row.student_id),
        registration_number: row.registration_number ?? null,
        exercises_complete: Boolean(row.exercises_complete),
        lesson_scores: (row.lesson_scores ?? []).map((score) => ({
          exercise_id: Number(score.exercise_id),
          topic_id: Number(score.topic_id),
          score: score.score == null ? null : Number(score.score),
          max_score: score.max_score == null ? null : Number(score.max_score),
        })),
        exam_score: row.exam_score == null ? null : Number(row.exam_score),
        exam_max_score:
          row.exam_max_score == null ? null : Number(row.exam_max_score),
        halaqah_score:
          row.halaqah_score == null ? null : Number(row.halaqah_score),
        halaqah_max_score:
          row.halaqah_max_score == null ? null : Number(row.halaqah_max_score),
        tadreeb_score:
          row.tadreeb_score == null ? null : Number(row.tadreeb_score),
        tadreeb_max_score:
          row.tadreeb_max_score == null ? null : Number(row.tadreeb_max_score),
        overall_percent:
          row.overall_percent == null ? null : Number(row.overall_percent),
      })),
    };
  },

  getArchivedPhaseResults: async () => {
    const supabase = getSupabase();
    const history = throwIfError(
      await supabase
        .from("marhalah_attempt_history")
        .select("id, student_id, marhalah_id, registration_phase_number, attempt_number, exercise_pct, exam_pct, halaqah_pct, tadreeb_pct, final_score, passed, concluded_at, marhalahs(number)")
        .eq("is_phase_archive", true)
        .order("concluded_at", { ascending: false })
    ) as Array<{
      id: string; student_id: string; marhalah_id: number;
      registration_phase_number: number | null; attempt_number: number;
      exercise_pct: number | null; exam_pct: number | null;
      halaqah_pct: number | null; tadreeb_pct: number | null;
      final_score: number | null; passed: boolean; concluded_at: string;
      marhalahs: { number: number } | { number: number }[] | null;
    }>;
    if (!history.length) return [];

    const profiles = throwIfError(
      await supabase
        .from("profiles")
        .select("id, first_name, last_name, registration_number")
        .in("id", [...new Set(history.map((row) => row.student_id))])
    ) as Array<{ id: string; first_name: string; last_name: string; registration_number: string | null }>;
    const byId = new Map(profiles.map((profile) => [profile.id, profile]));

    return history.map((row) => {
      const student = byId.get(row.student_id);
      const marhalah = Array.isArray(row.marhalahs) ? row.marhalahs[0] : row.marhalahs;
      return {
        ...row,
        marhalah_number: marhalah?.number ?? row.marhalah_id,
        student_name: [student?.first_name, student?.last_name].filter(Boolean).join(" "),
        registration_number: student?.registration_number ?? null,
      };
    });
  },
};

export { getSupabaseUrl };
