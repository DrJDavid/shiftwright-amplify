"""Shiftwright solver Lambda: runs the schedule engine and rule checker on jobs dropped in S3."""
from .jobs import run

__all__ = ["run"]
