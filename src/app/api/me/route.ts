import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, noStore } from "@/lib/server/team";
import type { TeamWeek } from "@/lib/team/week";

// GET /api/me: the signed-in team member's stores, each with who they are there, the latest
// posted week (team-safe copy) and their own requests.
//   { teams: [{ store_id, employee_id, week: TeamWeek | null, published_at, requests: [...] }] }

export async function GET() {
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");

    const { data: memberships, error } = await me.db
      .from("store_members")
      .select("store_id, employee_id, created_at")
      .eq("user_id", me.uid)
      .order("created_at", { ascending: true });
    if (error) throw error;

    const teams = await Promise.all(
      (memberships ?? []).map(async (m) => {
        const [week, requests] = await Promise.all([
          me.db
            .from("published_weeks")
            .select("week, published_at")
            .eq("store_id", m.store_id)
            .order("published_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
          me.db
            .from("team_requests")
            .select("id, kind, details, note, state, decided_note, created_at, decided_at")
            .eq("store_id", m.store_id)
            .eq("user_id", me.uid)
            .order("created_at", { ascending: false })
            .limit(30),
        ]);
        if (week.error) throw week.error;
        if (requests.error) throw requests.error;
        return {
          store_id: m.store_id as string,
          employee_id: m.employee_id as string,
          week: (week.data?.week as TeamWeek | undefined) ?? null,
          published_at: (week.data?.published_at as string | undefined) ?? null,
          requests: requests.data ?? [],
        };
      }),
    );
    return Response.json({ teams }, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("load me", e);
    return fail(500, "We couldn't load your schedule just now. Try again.");
  }
}
