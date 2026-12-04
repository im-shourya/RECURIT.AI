"""
Clients for the AI/ML services in ai-ml/. Communication only: no model, prompt
or inference code lives in the backend.

The request ID of the API call being served travels to every service call, so
one request can be followed across the backend's and the service's logs.
"""

from contextvars import ContextVar

request_id: ContextVar[str] = ContextVar("request_id", default="")


def request_id_header() -> dict[str, str]:
    rid = request_id.get()
    return {"X-Request-ID": rid} if rid else {}
