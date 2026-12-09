"""The S3 side of the Lambda, with a fake bucket in memory."""
import io
import json
import os

# Never reach real AWS: dummy keys, no profile (the handler builds its client at import).
os.environ.pop("AWS_PROFILE", None)
os.environ.update(AWS_DEFAULT_REGION="us-east-2", AWS_ACCESS_KEY_ID="test", AWS_SECRET_ACCESS_KEY="test")

from shiftwright_solver import handler  # noqa: E402


class FakeS3:
    class exceptions:  # noqa: N801 - mirrors boto3's client.exceptions
        class NoSuchKey(Exception):
            pass

    def __init__(self, objects):
        self.objects = dict(objects)

    def get_object(self, Bucket, Key):  # noqa: N803
        if Key not in self.objects:
            raise self.exceptions.NoSuchKey(Key)
        return {"Body": io.BytesIO(self.objects[Key])}

    def put_object(self, Bucket, Key, Body, ContentType):  # noqa: N803
        self.objects[Key] = Body


class Ctx:
    def get_remaining_time_in_millis(self):
        return 120_000


def event(key):
    return {"Records": [{"s3": {"bucket": {"name": "b"}, "object": {"key": key}}}]}


def test_writes_status_then_result(monkeypatch):
    fake = FakeS3({"jobs/u1/j1/request.json": json.dumps({"op": "law", "jurisdiction": {"state": "TX"}}).encode()})
    monkeypatch.setattr(handler, "s3", fake)
    assert handler.lambda_handler(event("jobs/u1/j1/request.json"), Ctx()) == {"done": 1}
    assert json.loads(fake.objects["jobs/u1/j1/status.json"])["state"] == "running"
    result = json.loads(fake.objects["jobs/u1/j1/result.json"])
    assert result["ok"] is True and result["op"] == "law" and "finished_at" in result


def test_unreadable_job_still_gets_a_result(monkeypatch):
    fake = FakeS3({"jobs/u1/j2/request.json": b"{not json"})
    monkeypatch.setattr(handler, "s3", fake)
    handler.lambda_handler(event("jobs/u1/j2/request.json"), Ctx())
    assert json.loads(fake.objects["jobs/u1/j2/result.json"])["ok"] is False


def test_ignores_keys_outside_the_job_layout(monkeypatch):
    fake = FakeS3({})
    monkeypatch.setattr(handler, "s3", fake)
    for key in ["jobs/u1/j1/result.json", "jobs/../x/j/request.json", "other/u/j/request.json"]:
        assert handler.lambda_handler(event(key), Ctx()) == {"done": 0}
    assert fake.objects == {}
