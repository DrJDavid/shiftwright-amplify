"""Lambda entry point. S3 calls it when the web app writes jobs/<owner>/<job>/request.json.

It writes, next to the request:
    status.json  {"state": "running", "started_at": .., "deadline_at": ..}  as soon as it starts (epoch s)
    result.json  the dict jobs.run returns, plus "finished_at"       when it is done

The web app polls for result.json. Only the web app's server code can write to the bucket, and it
puts the signed-in user's id in the key, so one store leader never reads another's results.
"""
from __future__ import annotations

import json
import re
import time
import urllib.parse

import boto3

from .jobs import run

KEY = re.compile(r"^jobs/(?P<owner>[A-Za-z0-9_-]{1,128})/(?P<job>[A-Za-z0-9_-]{1,64})/request\.json$")
HEADROOM_S = 15.0  # left for validating, writing the result and Lambda's own shutdown

s3 = boto3.client("s3")


def _put(bucket: str, key: str, body: dict) -> None:
    s3.put_object(Bucket=bucket, Key=key, Body=json.dumps(body).encode(), ContentType="application/json")


def lambda_handler(event: dict, context) -> dict:
    done = 0
    for record in event.get("Records", []):
        bucket = record["s3"]["bucket"]["name"]
        key = urllib.parse.unquote_plus(record["s3"]["object"]["key"])
        if not KEY.match(key):
            print(json.dumps({"skipped": key}))
            continue
        base = key.rsplit("/", 1)[0]
        now = time.time()
        # deadline_at: when Lambda will stop this run; past it with no result.json, the build failed.
        _put(bucket, f"{base}/status.json", {"state": "running", "started_at": now,
                                              "deadline_at": now + context.get_remaining_time_in_millis() / 1000})
        try:
            job = json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())
        except (ValueError, s3.exceptions.NoSuchKey) as e:
            result = {"ok": False, "op": None, "error": f"Could not read the job ({type(e).__name__})."}
        else:
            left_s = context.get_remaining_time_in_millis() / 1000 - HEADROOM_S
            result = run(job, max_s=left_s)
        result["finished_at"] = time.time()
        _put(bucket, f"{base}/result.json", result)
        print(json.dumps({"key": key, "op": result.get("op"), "ok": result["ok"], "elapsed_s": result.get("elapsed_s")}))
        done += 1
    return {"done": done}
