import { NotConfigured, signedIn } from "@/lib/server/session";
import { fail, noStore, ownStore, UUID } from "@/lib/server/team";
import { teamWeek } from "@/lib/team/week";
import type { Schedule, StoreConfig } from "@/lib/contracts";

// POST /api/stores/<id>/publish (the store's leader): post the newest built week to the team.
// Writes the team-safe copy (src/lib/team/week.ts) to public.published_weeks, which team members
// can read; they never read the schedule itself.   -> { published_at, week_start, shifts }

export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail(404, "We couldn't find that store.");
  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again.");
    const store = await ownStore(me, id);
    if (!store) return fail(404, "We couldn't find that store.");

    const { data: latest, error } = await me.db
      .from("schedules")
      .select("job_id, schedule")
      .eq("store_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!latest?.schedule) return fail(409, "Build the week before posting it to the team.");
    const schedule = latest.schedule as Schedule;
    if (!schedule.shifts?.length) return fail(409, "This week has no shifts to post.");

    const week = teamWeek(store.name, store.config as unknown as StoreConfig, schedule);
    const ins = await me.db
      .from("published_weeks")
      .insert({ store_id: id, week_start: week.week_start, source_job_id: latest.job_id ?? null, week })
      .select("published_at, week_start")
      .single();
    if (ins.error) throw ins.error;

    return Response.json({ ...ins.data, shifts: week.shifts.length }, { headers: noStore });
  } catch (e) {
    if (e instanceof NotConfigured) return fail(503, "The app isn't connected to its backend yet.");
    console.error("publish week", e);
    return fail(500, "We couldn't post the week just now. Try again.");
  }
}
