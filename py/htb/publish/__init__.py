"""Publish pipeline (Task 11): build pending changes, check, swap releases/current."""

from .run import PublishResult, publish

__all__ = ["PublishResult", "publish"]
