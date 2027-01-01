"""Exercise the packaged worker with real PyUNO exceptions and a simulated slow launcher."""
import os
from pathlib import Path
import sys
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(sys.argv[1]).parent))
import office
from com.sun.star.io import IOException


process = Mock()
process.poll.return_value = None
resolver = Mock()
unavailable = office.NoConnectException("starting", None)

with patch.object(office, "time") as clock:
    clock.monotonic.side_effect = [0, 12]
    resolver.resolve.side_effect = [unavailable, "ready"]
    assert office.connect(process, resolver, "test") == "ready"
    clock.monotonic.side_effect = [0, 46]
    resolver.resolve.side_effect = unavailable
    try:
        office.connect(process, resolver, "test")
    except RuntimeError as error:
        assert error.__cause__ is unavailable
    else:
        raise AssertionError("Startup deadline was ignored")

process.poll.return_value = 17
try:
    office.connect(process, resolver, "test")
except RuntimeError as error:
    assert "17" in str(error)
else:
    raise AssertionError("Exited process was ignored")

with patch.dict(os.environ, COGNIA_SOFFICE="test"), patch.object(office.subprocess, "Popen", return_value=process), \
        patch.object(office, "connect", return_value=Mock()):
    try:
        with office.office(Path.cwd()):
            raise IOException("export failed", None)
    except RuntimeError as error:
        assert "export failed" in str(error) and isinstance(error.__cause__, IOException)
    else:
        raise AssertionError("UNO export failure was swallowed")
    process.wait.assert_called_once()


class DisposedException(Exception):
    pass


calls = []


def flaky_once(args):
    calls.append(args)
    if len(calls) == 1:
        raise DisposedException("Binary URP bridge disposed during call")
    return {"ok": True}


with patch.object(office, "run_once", flaky_once), patch.object(office.time, "sleep"):
    assert office.run({"operation": "office_read", "extension": ".docx", "format": ".docx"}) == {"ok": True}
    assert len(calls) == 2

with patch.object(office, "run_once", side_effect=ValueError("invalid request")):
    try:
        office.run({"operation": "office_read", "extension": ".docx", "format": ".docx"})
    except ValueError:
        pass
    else:
        raise AssertionError("Validation errors must not be retried")
