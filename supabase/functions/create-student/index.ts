import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function adminClient() {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

async function requireStaff(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new AuthError("Missing authorization");
  }

  const supabase = adminClient();
  const token = authHeader.slice("Bearer ".length);
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);
  if (error || !user) {
    throw new AuthError("Session expired or invalid. Sign in again.");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, gender")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new AuthError("Could not verify staff access");
  }
  if (profile?.role !== "admin" && profile?.role !== "teacher") {
    throw new AuthError("Staff access required", 403);
  }

  return { supabase, profile };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { supabase, profile: staff } = await requireStaff(req);
    const {
      first_name,
      last_name,
      phone,
      gender,
      current_marhalah,
      password,
      registration_number,
    } = await req.json();

    if (!first_name?.trim() || !phone?.trim()) {
      return new Response(JSON.stringify({ error: "Name and phone are required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!password?.trim() || password.trim().length < 6) {
      return new Response(
        JSON.stringify({ error: "Password must be at least 6 characters" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    if (gender !== "male" && gender !== "female") {
      return new Response(JSON.stringify({ error: "Gender must be male or female" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (staff.role === "teacher" && staff.gender !== gender) {
      return new Response(
        JSON.stringify({ error: "Teachers can only create students of their own gender" }),
        {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const marhalah = Number(current_marhalah) || 1;
    if (marhalah < 1 || marhalah > 4) {
      return new Response(
        JSON.stringify({ error: "Marḥalah must be between 1 and 4" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const normalizedPhone = phone.replace(/\D/g, "");
    if (!normalizedPhone) {
      return new Response(JSON.stringify({ error: "Enter a valid phone number" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const customReg =
      typeof registration_number === "string"
        ? registration_number.trim()
        : "";

    if (customReg) {
      const { data: existingReg } = await supabase
        .from("profiles")
        .select("id")
        .eq("registration_number", customReg)
        .maybeSingle();

      if (existingReg) {
        return new Response(
          JSON.stringify({ error: "Registration number already in use" }),
          {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
    }

    const email = `${normalizedPhone}@students.tajweed.local`;

    const { data: authData, error: authError } =
      await supabase.auth.admin.createUser({
        email,
        password: password.trim(),
        email_confirm: true,
        user_metadata: {
          first_name: first_name.trim(),
          last_name: (last_name ?? "").trim(),
          phone: normalizedPhone,
          role: "student",
          gender,
        },
      });

    if (authError) {
      return new Response(JSON.stringify({ error: authError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const studentId = authData.user.id;

    const { error: profileError } = await supabase
      .from("profiles")
      .update({
        gender,
        current_marhalah: marhalah,
        email,
        phone: normalizedPhone,
        first_name: first_name.trim(),
        last_name: (last_name ?? "").trim(),
        ...(customReg ? { registration_number: customReg } : {}),
      })
      .eq("id", studentId);

    if (profileError) {
      await supabase.auth.admin.deleteUser(studentId);
      return new Response(JSON.stringify({ error: profileError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!customReg) {
      const { data: registrationNumber, error: regError } = await supabase.rpc(
        "assign_registration_number",
        { p_student_id: studentId }
      );

      if (regError || typeof registrationNumber !== "string") {
        console.error("assign_registration_number failed:", regError?.message);
        await supabase.auth.admin.deleteUser(studentId);
        return new Response(
          JSON.stringify({
            error: "Could not assign a registration number. Please retry after checking the database migration.",
          }),
          {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", studentId)
      .single();

    return new Response(
      JSON.stringify({
        profile,
        login_phone: normalizedPhone,
        temporary_password: password.trim(),
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 500;
    const message = err instanceof Error ? err.message : "Failed";
    return new Response(JSON.stringify({ error: message }), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
