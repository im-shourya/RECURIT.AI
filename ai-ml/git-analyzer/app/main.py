"""
Production FastAPI Application - Final Hardened Version
Features:
- Proper async status flow
- Split table architecture
- Guaranteed persistence
- Single Gemini call per repo
- Rate limiting
- Structured logging
"""
import asyncio
import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from dotenv import load_dotenv
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.db.database import init_db
from app.db.retention import retention_days, run_daily
from app.db.migration import add_diagram_column
from app.routes.api import router
from app.services.gemini_service import resolve_model_name
from app.utils.rate_limiter import get_limiter
from app.utils.logger import get_logger

# Load environment variables
load_dotenv()

# Initialize logger
logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Lifecycle manager with proper database initialization."""
    # Startup
    print("=" * 80)
    print("🚀 GitHub Repository Analyzer - Production")
    print("=" * 80)
    
    print("\n📊 Initializing database...")
    await init_db()
    await add_diagram_column()   # safe no-op if column already exists
    print("✅ Database initialized successfully")
    
    # Print configuration
    api_key = os.getenv("GEMINI_API_KEY")
    model = os.getenv("GEMINI_MODEL", "flash")
    
    print("\n🤖 AI Configuration:")
    if api_key:
        print(f"  ✅ {resolve_model_name(model)} configured")
    else:
        print("  ⚠️  No GEMINI_API_KEY - using mock mode")
        print("  💡 Set GEMINI_API_KEY in .env for AI analysis")
    
    print("\n⚡ Architecture:")
    print("  ✅ Status-based async flow (Option A)")
    print("  ✅ Split table storage (normalized)")
    print("  ✅ Single Gemini call per repository")
    print("  ✅ Proper SQLite persistence")
    print("  ✅ Idempotent Q&A operations")
    
    print("\n🌐 Endpoints:")
    print("  POST   /api/analyze-repo     - Start analysis")
    print("  GET    /api/status/{id}      - Check status")
    print("  GET    /api/analysis/{id}    - Get results")
    print("  POST   /api/ask              - Ask questions")
    print("  GET    /api/health           - Health check")
    
    print("\n" + "=" * 80)
    print("✅ Application started successfully")
    print("=" * 80 + "\n")
    
    retention = asyncio.create_task(run_daily())
    print(f"🧹 Analyses are deleted after {retention_days()} days")

    yield

    retention.cancel()
    # Shutdown
    print("\n👋 Application shutting down...")


# Create FastAPI app
app = FastAPI(
    title="GitHub Repository Analyzer - Production",
    description="Hardened system with proper async flow and guaranteed persistence",
    version="3.0.0-final",
    lifespan=lifespan
)

# Add rate limiter
limiter = get_limiter()
app.state.limiter = limiter
# Without this middleware the default limits are never applied.
app.add_middleware(SlowAPIMiddleware)

# Add rate limit exception handler
@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={"detail": "Rate limit exceeded. Please try again later."}
    )

def parse_allowed_origins(raw: str) -> list[str]:
    """
    Every endpoint here spends Gemini quota on an arbitrary repository URL,
    so any page on the internet being able to call it is a cost exposure.
    The bundled index.html is same-origin and needs no entry; list only the
    other browser origins that call this service, comma-separated.
    """
    origins = [o.strip() for o in raw.split(",") if o.strip()]
    if "*" in origins:
        raise RuntimeError(
            "CORS_ALLOWED_ORIGINS cannot be '*': it lets any website spend this "
            "service's Gemini quota. List the exact origins, comma-separated."
        )
    return origins


# No credentials: the service has no cookies or auth headers to protect, and
# a wildcard combined with credentials is invalid CORS in any case.
app.add_middleware(
    CORSMiddleware,
    allow_origins=parse_allowed_origins(os.getenv("CORS_ALLOWED_ORIGINS", "")),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

# Include API routes
app.include_router(router, prefix="/api", tags=["analysis"])

# Include WebSocket routes
from app.routes.websocket import router as ws_router
app.include_router(ws_router, tags=["websocket"])

# Serve index.html at root and for SPA routing (all non-API routes)
@app.get("/")
async def serve_root():
    """Serve index.html at root."""
    import os
    index_path = os.path.join(os.path.dirname(__file__), "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path, media_type="text/html")
    return {"error": "index.html not found"}


@app.get("/{path:path}")
async def serve_spa(path: str):
    """Serve index.html for SPA routing (catch-all for non-API, non-static routes)."""
    # Skip if it looks like an API call or static asset with extension
    if path.startswith("api") or "." in path.split("/")[-1]:
        return JSONResponse({"error": "Not found"}, status_code=404)
    
    import os
    index_path = os.path.join(os.path.dirname(__file__), "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path, media_type="text/html")
    return JSONResponse({"error": "index.html not found"}, status_code=404)


if __name__ == "__main__":
    import uvicorn
    
    # Use PORT from the host (Render) or default to 8000 for local dev
    port = int(os.getenv("PORT", 8000))
    
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=port,
        reload=True,
        reload_dirs=["routes", "services", "models", "utils", "db"],
        log_level="info"
    )
