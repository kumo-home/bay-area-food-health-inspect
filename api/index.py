"""Vercel 的函数入口：把请求交给 webapp/server/cloud.py。"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "webapp/server"))

import cloud  # noqa: E402


# Vercel 只认写在这个文件里的 class，光 import 会报 unused_function
class handler(cloud.handler):
    pass
