import "server-only";

import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";

// The solver Lambda's S3 job folder: jobs/<owner>/<jobId>/{request,status,result}.json
// (solver/src/shiftwright_solver/handler.py). Only this server code writes requests, and every
// key it builds uses the signed-in caller's own id, so one user never reads another's job.

const OWNER = /^[A-Za-z0-9_-]{1,128}$/;
const JOB = /^[A-Za-z0-9_-]{1,64}$/;

export const isJobId = (id: string) => JOB.test(id);

/** The bucket isn't connected to this environment (its integration variables are missing). */
export class JobsNotConnected extends Error {
  constructor() {
    super("BUCKET_NAME and BUCKET_REGION are not set: connect the S3 integration to this environment.");
  }
}

let cached: { s3: S3Client; bucket: string } | undefined;

// Read at request time, never at module load, so the app builds and runs without the bucket.
function jobsBucket() {
  const bucket = process.env.BUCKET_NAME;
  const region = process.env.BUCKET_REGION;
  if (!bucket || !region) throw new JobsNotConnected();
  if (!cached || cached.bucket !== bucket) cached = { s3: new S3Client({ region }), bucket };
  return cached;
}

function folder(owner: string, jobId: string) {
  if (!OWNER.test(owner)) throw new Error(`Owner id doesn't fit the job key pattern.`);
  if (!JOB.test(jobId)) throw new Error(`Job id doesn't fit the job key pattern.`);
  return `jobs/${owner}/${jobId}`;
}

function status(e: unknown) {
  return e instanceof S3ServiceException ? e.$metadata.httpStatusCode : undefined;
}

/** Write request.json. The store's id rides along as object metadata, not in the request. */
export async function putRequest(owner: string, jobId: string, request: unknown, storeId: string) {
  const { s3, bucket } = jobsBucket();
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: `${folder(owner, jobId)}/request.json`,
      Body: JSON.stringify(request),
      ContentType: "application/json",
      Metadata: { "store-id": storeId },
    }),
  );
}

export type JobObjects = {
  requestedAt: number | null;
  storeId: string | null;
  status: unknown;
  result: unknown;
};

/** The caller's job as S3 has it now, or null when there is no such job for this owner. */
export async function readJob(owner: string, jobId: string): Promise<JobObjects | null> {
  const { s3, bucket } = jobsBucket();
  const base = folder(owner, jobId);

  let head;
  try {
    head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: `${base}/request.json` }));
  } catch (e) {
    if (status(e) === 404) return null;
    throw e;
  }

  // Without s3:ListBucket, S3 answers 403 rather than 404 for a key that doesn't exist yet. We
  // just read request.json in the same folder, so a 403 here means "not written yet".
  async function readJson(name: string): Promise<unknown> {
    try {
      const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: `${base}/${name}` }));
      const text = await out.Body?.transformToString();
      return text ? JSON.parse(text) : null;
    } catch (e) {
      const code = status(e);
      if (code === 404 || code === 403) return null;
      throw e;
    }
  }

  const [statusJson, resultJson] = await Promise.all([readJson("status.json"), readJson("result.json")]);
  return {
    requestedAt: head.LastModified ? head.LastModified.getTime() / 1000 : null,
    storeId: head.Metadata?.["store-id"] ?? null,
    status: statusJson,
    result: resultJson,
  };
}
