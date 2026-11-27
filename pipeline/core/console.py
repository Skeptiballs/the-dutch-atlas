"""Console output that cannot crash on the platform's code page."""

import sys


def utf8_console() -> None:
    """Make stdout and stderr UTF-8, replacing what a stream still cannot encode.

    The pipeline prints arrows and other symbols ("→", "↓"); on a Windows console that defaults to cp1252 a plain
    print() of them raises UnicodeEncodeError. Streams without reconfigure() (captured by tests) are left alone.
    """
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (ValueError, OSError):
                pass
