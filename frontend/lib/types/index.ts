export type UserRole = "student" | "admin" | "teacher";

export type Gender = "male" | "female";

export type MarhalahStatus = "open" | "locked" | "completed";

export type TopicStatus = "completed" | "active" | "locked";

export type AssessmentStatus =
  | "open"
  | "upcoming"
  | "expired"
  | "completed"
  | "locked";

export type QuestionType =
  | "mcq"
  | "fill_blank"
  | "true_false"
  | "fill_gap"
  | "written";

export type GradingStatus = "complete" | "pending_manual";

export interface User {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone?: string;
  role: UserRole;
  gender?: Gender | null;
  registration_number?: string | null;
  is_graduated?: boolean;
  is_suspended: boolean;
  current_marhalah?: number;
  managed_marhalah?: number | null;
  date_joined: string;
}

export interface StudentProfile extends User {
  current_marhalah: number;
  current_marhalah_title?: string;
  progress_percent: number;
  topics_completed: number;
  total_topics: number;
  has_attempted_exercise: boolean;
}

export interface Marhalah {
  id: number;
  number: number;
  title: string;
  description?: string;
  unlock_threshold: number;
  status: MarhalahStatus;
  topics_count: number;
  topics_completed: number;
}

export interface MarhalahAdmin {
  id: number;
  number: number;
  title: string;
  description: string;
  unlock_threshold: number;
  order: number;
  topics_count: number;
}

export interface UpdateMarhalahData {
  title?: string;
  description?: string;
  unlock_threshold?: number;
  order?: number;
}

export interface Topic {
  id: number;
  marhalah: number;
  order: number;
  title: string;
  arabic_title?: string;
  content?: string;
  arabic_content: string;
  examples?: string;
  audio_url?: string;
  pdf_url?: string;
  is_completed: boolean;
  status: TopicStatus;
  /** Admin unlock flag (maps from is_published). */
  is_unlocked?: boolean;
  is_last_lesson?: boolean;
  exercise_id?: number;
  exercise_question_count?: number;
  exercise_submitted?: boolean;
}

export interface Exercise {
  id: number;
  marhalah: number;
  topic_id?: number;
  title: string;
  description?: string;
  start_date: string;
  end_date: string;
  status: AssessmentStatus;
  question_count: number;
  score?: number;
  max_score?: number;
  has_submitted: boolean;
  grading_status?: GradingStatus;
  submission_count?: number;
}

export interface Exam {
  id: number;
  marhalah: number;
  title: string;
  description?: string;
  duration_minutes: number;
  start_date: string;
  end_date: string;
  status: AssessmentStatus;
  is_locked: boolean;
  question_count: number;
  score?: number;
  max_score?: number;
  has_submitted: boolean;
  grading_status?: GradingStatus;
  submission_count?: number;
}

export interface Question {
  id: number;
  type: QuestionType;
  text: string;
  arabic_text?: string;
  options?: string[];
  order: number;
  correct_answer?: string;
  max_score?: number;
}

export interface QuestionAdmin extends Question {
  exercise?: number;
  exam?: number;
}

export interface ExerciseAnswerGrade {
  id: number;
  question_id: number;
  question_text: string;
  question_type: QuestionType;
  answer_text: string;
  correct_answer?: string;
  question_options?: string[];
  question_order?: number;
  score: number | null;
  max_score: number;
  feedback?: string;
  graded_at?: string | null;
  student_name?: string;
}

export interface ExerciseSubmissionAdmin {
  id: number;
  student: string;
  student_name: string;
  student_phone: string;
  exercise: number;
  answers: Record<string, string>;
  score: number;
  max_score: number;
  grading_status: GradingStatus;
  submitted_at: string;
  answer_grades: ExerciseAnswerGrade[];
}

export interface ExerciseDetail extends Exercise {
  questions?: QuestionAdmin[];
}

export interface ExamDetail extends Exam {
  questions?: QuestionAdmin[];
}

export interface ExamSubmissionAdmin {
  id: number;
  student: string;
  student_name: string;
  student_phone: string;
  exam: number;
  answers: Record<string, string>;
  score: number;
  max_score: number;
  grading_status: GradingStatus;
  submitted_at: string;
  answer_grades: ExerciseAnswerGrade[];
}

export interface AssessmentSubmissionResults {
  score: number;
  max_score: number;
  grading_status: GradingStatus;
  submitted_at: string;
  answer_grades: ExerciseAnswerGrade[];
}

export interface ManualScore {
  id: number;
  type: "halaqah" | "tadreeb";
  score: number;
  max_score: number;
  marhalah: number;
  notes?: string;
}

export interface DashboardData {
  greeting: string;
  registration_number: string | null;
  is_graduated: boolean;
  current_marhalah: Marhalah;
  progress_percent: number;
  topics_completed: number;
  total_topics: number;
  next_topic?: Topic;
  marhalahs: Marhalah[];
  exercises: Exercise[];
  exams: Exam[];
  halaqah?: ManualScore;
  tadreeb?: ManualScore;
  recent_results: {
    exercises: { title: string; score: number; max_score: number }[];
    exam?: { title: string; score: number; max_score: number };
  };
}

export interface ScoreWeights {
  exercises: number;
  exam: number;
  halaqah: number;
  tadreeb: number;
}

export interface AdminStats {
  total_students: number;
  total_marhalahs: number;
  total_topics: number;
  total_assessments: number;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
}

export interface StudentLoginCredentials {
  phone: string;
  password: string;
}

export interface AdminLoginCredentials {
  email: string;
  password: string;
}

export interface StudentRegisterCredentials {
  password: string;
  name: string;
  phone: string;
  gender: Gender;
}

export interface CreateStudentData {
  first_name: string;
  last_name: string;
  phone: string;
  gender: Gender;
  current_marhalah: number;
  password: string;
  /** Optional. If omitted, a number is auto-assigned. */
  registration_number?: string;
}

export interface CreateTeacherData {
  phone: string;
  password: string;
  first_name: string;
  last_name: string;
  gender: Gender;
  managed_marhalah: number;
}

export interface UpdateTeacherData {
  first_name?: string;
  last_name?: string;
  phone?: string;
  password?: string;
  change_password?: boolean;
  gender?: Gender;
  managed_marhalah?: number;
}

export interface StudentSubmissionSummary {
  id: number;
  kind: "exercise" | "exam";
  title: string;
  score: number;
  max_score: number;
  grading_status: GradingStatus;
  submitted_at: string;
  href: string;
  marhalah_number: number;
}

export interface TeacherOverallResultRow {
  student_id: string;
  phone: string;
  gender: Gender | null;
  registration_number: string | null;
  exercise_avg: number | null;
  exam_score: number | null;
  exam_max_score: number | null;
  overall_average: number | null;
}

export interface MarhalahResultsLessonColumn {
  topic_id: number;
  order: number;
  title: string;
  exercise_id: number;
}

export interface MarhalahResultsLessonScore {
  exercise_id: number;
  topic_id: number;
  score: number | null;
  max_score: number | null;
}

export interface MarhalahResultsRosterRow {
  student_id: string;
  registration_number: string | null;
  exercises_complete: boolean;
  lesson_scores: MarhalahResultsLessonScore[];
  exam_score: number | null;
  exam_max_score: number | null;
  halaqah_score: number | null;
  halaqah_max_score: number | null;
  tadreeb_score: number | null;
  tadreeb_max_score: number | null;
  overall_percent: number | null;
}

export interface MarhalahResultsRoster {
  marhalah_number: number;
  marhalah_id: number;
  columns: MarhalahResultsLessonColumn[];
  rows: MarhalahResultsRosterRow[];
}

export interface AttemptReviewAssessment {
  id: number;
  title: string;
  score: number | null;
  max_score: number | null;
  submitted_at: string | null;
  answer_grades: ExerciseAnswerGrade[];
}

export interface AttemptReview {
  marhalah_number: number;
  attempt_number: number;
  exercises: AttemptReviewAssessment[];
  exam: AttemptReviewAssessment | null;
  halaqah: { score: number; max_score: number } | null;
  tadreeb: { score: number; max_score: number } | null;
  topics_total: number;
  topics_completed: number;
}

export interface MarhalahAttemptHistoryRow {
  id: string;
  marhalah_id: number;
  marhalah_number: number;
  registration_phase_number: number | null;
  is_phase_archive: boolean;
  attempt_number: number;
  exercise_pct: number | null;
  exam_pct: number | null;
  halaqah_pct: number | null;
  tadreeb_pct: number | null;
  final_score: number | null;
  passed: boolean;
  exercises_complete: boolean | null;
  concluded_at: string;
}

export interface TeacherProfile extends User {
  managed_marhalah: number;
  gender: Gender;
}

export interface UpdateStudentData {
  first_name?: string;
  last_name?: string;
  phone?: string;
  password?: string;
  change_password?: boolean;
  gender?: Gender;
  is_suspended?: boolean;
  current_marhalah?: number;
  registration_number?: string | null;
}

export interface CreateExerciseData {
  marhalah: number;
  topic_id?: number;
  title: string;
  description?: string;
  start_date: string;
  end_date: string;
  question_type?: QuestionType;
  question_text?: string;
  question_options?: string[];
  correct_answer?: string;
  question_max_score?: number;
  questions?: CreateQuestionData[];
}

export interface CreateQuestionData {
  type: QuestionType;
  text: string;
  arabic_text?: string;
  options?: string[];
  correct_answer?: string;
  order?: number;
  max_score?: number;
}

export interface CreateExamData {
  marhalah: number;
  title: string;
  description?: string;
  duration_minutes?: number;
  start_date: string;
  end_date: string;
}
