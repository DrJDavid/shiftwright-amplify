import { jobState } from "@/lib/job-state";
import { NotConfigured, signedIn } from "@/lib/server/session";
import { JobsNotConnected, isJobId, readJob } from "@/lib/server/jobs";

// GET /api/jobs/<jobId>: how the caller's week build is going.
// Answers { state: "queued" | "running" | "done" | "failed", ... } (see JobView in job-state.ts).
// The S3 key is built from the signed-in caller's own id, never from the request, so a job id
// that belongs to someone else simply isn't found. The first "done" saves the schedule.

const noStore = { "cache-control": "no-store" };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: noStore });

export async function GET(_request: Request, ctx: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await ctx.params;
  if (!isJobId(jobId)) return fail(404, "We couldn't find that build.");

  try {
    const me = await signedIn();
    if (!me) return fail(401, "Your sign-in has ended. Sign in again to see this build.");

    const job = await readJob(me.uid, jobId);
    if (!job) return fail(404, "We couldn't find that build.");

    const view = jobState({ ...job, now: Date.now() / 1000 });
    if (view.state !== "done") return Response.json(view, { headers: noStore });

    // Save it once: job_id is unique, and a repeat poll's insert is ignored.
    let saved = false;
    if (job.storeId) {
      const { error } = await me.db.from("schedules").upsert(
        { store_id: job.storeId, job_id: jobId, schedule: view.schedule, validation: view.validation },
        { onConflict: "job_id", ignoreDuplicates: true },
      );
      if (error) console.error("save schedule", error);
      else saved = true;
    }
    return Response.json(
      {
        ...view,
        saved,
        ...(saved ? {} : { saveError: "The week was built, but we couldn't save it. Build again to keep a copy." }),
      },
      { headers: noStore },
    );
  } catch (e) {
    if (e instanceof JobsNotConnected) {
      console.error(e.message);
      return fail(503, "The schedule engine isn't connected to this app yet, so this build can't be checked.");
    }
    if (e instanceof NotConfigured) {
      console.error(e.message);
      return fail(503, "The app isn't connected to its backend yet. Try again later.");
    }
    console.error("read build", e);
    return fail(500, "We couldn't check on this build just now. We'll keep trying.");
  }
}
