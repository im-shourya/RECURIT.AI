"""
Production API Routes - Hardened with proper async flow and persistence.
Implements Option A: Status-based async flow.
"""
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks, Request
from sqlalchemy.ext.asyncio import AsyncSession
from typing import List
from pydantic import BaseModel

from app.db.database import get_db, async_session_maker
from app.models.pydantic_models import (
    AnalyzeRepoRequest, AnalyzeRepoResponse,
    AskQuestionRequest, AskQuestionResponse
)
from app.services.analysis_service import AnalysisServiceFinal
from app.services.comparative_service import ComparativeAnalysisService
from app.services.code_quality_service import CodeQualityAnalyzer
from app.utils.auth import require_api_key
from app.utils.logger import get_logger
from app.utils.rate_limiter import get_limiter

router = APIRouter()
analysis_service = AnalysisServiceFinal()
comparative_service = ComparativeAnalysisService()
code_quality_analyzer = CodeQualityAnalyzer()
limiter = get_limiter()
logger = get_logger(__name__)


@router.post("/analyze-repo", response_model=AnalyzeRepoResponse, dependencies=[Depends(require_api_key)])
@limiter.limit("5/minute")
async def analyze_repo(
    request: Request,
    payload: AnalyzeRepoRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    """
    Start repository analysis (returns immediately with status='processing').
    
    Flow:
    1. Validate URL
    2. Create repo + analysis_session with status='processing'
    3. Commit to database
    4. Return immediately with repo_id and status
    5. Background task does actual analysis
    """
    try:
        # Validate URL
        parsed = urlparse(payload.repo_url if '://' in payload.repo_url else f'https://{payload.repo_url}')
        if parsed.hostname not in ('github.com', 'www.github.com'):
            raise HTTPException(
                status_code=400,
                detail="Invalid GitHub repository URL"
            )
        
        # Start analysis (synchronous setup)
        result = await analysis_service.start_analysis(payload.repo_url, db)
        
        repo_id = result['repo_id']
        
        # Background task for actual analysis (with NEW session)
        async def background_analysis():
            """
            Runs in background with its OWN database session.
            This is critical for SQLite persistence.
            """
            async with async_session_maker() as bg_db:
                try:
                    await analysis_service.execute_analysis(repo_id, bg_db)
                except Exception as e:
                    logger.error("Background analysis error", error=str(e))
        
        background_tasks.add_task(background_analysis)
        
        return AnalyzeRepoResponse(
            repo_id=repo_id,
            status="processing",
            message="Analysis started. Use GET /api/status/{repo_id} to check progress."
        )
        
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to start analysis", error=str(e))
        raise HTTPException(
            status_code=500,
            detail="Failed to start analysis"
        )


@router.get("/status/{repo_id}", dependencies=[Depends(require_api_key)])
async def get_analysis_status(
    repo_id: str,
    db: AsyncSession = Depends(get_db)
):
    """
    Get analysis status for a repository.
    
    Returns:
        {
            "repo_id": "...",
            "status": "processing|completed|failed|not_found",
            "started_at": "...",
            "completed_at": "...",
            "error_message": "..."
        }
    """
    try:
        status = await analysis_service.get_status(repo_id, db)
        return status
    except Exception as e:
        logger.error("Failed to get status", error=str(e))
        raise HTTPException(
            status_code=500,
            detail="Failed to get status"
        )


@router.get("/analysis/{repo_id}", dependencies=[Depends(require_api_key)])
async def get_analysis(
    repo_id: str,
    db: AsyncSession = Depends(get_db)
):
    """
    Get complete analysis for a repository.
    
    Requirements:
    - Analysis must be completed (status='completed')
    - Returns frontend-ready structured JSON
    - ZERO Gemini calls (reads from database only)
    """
    try:
        analysis = await analysis_service.get_analysis(repo_id, db)
        return analysis
    except ValueError as e:
        # Analysis not completed or not found
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error("Failed to retrieve analysis", error=str(e))
        raise HTTPException(
            status_code=500,
            detail="Failed to retrieve analysis"
        )


@router.post("/ask", response_model=AskQuestionResponse, dependencies=[Depends(require_api_key)])
@limiter.limit("20/minute")
async def ask_question(
    request: Request,
    payload: AskQuestionRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    Answer question about analyzed repository.
    
    Requirements:
    - Analysis MUST be completed first
    - Returns 400 if analysis not completed
    - Makes one Gemini call per question (falls back to keyword answers if unavailable)
    - Idempotent and deterministic
    """
    try:
        # Check status first
        status = await analysis_service.get_status(payload.repo_id, db)
        
        if status['status'] == 'not_found':
            raise HTTPException(
                status_code=404,
                detail=f"Repository not found: {payload.repo_id}"
            )
        
        if status['status'] == 'processing':
            raise HTTPException(
                status_code=400,
                detail="Analysis still in progress. Please wait for completion."
            )
        
        if status['status'] == 'failed':
            raise HTTPException(
                status_code=400,
                detail=f"Analysis failed: {status.get('error_message', 'Unknown error')}"
            )
        
        # Status is 'completed' - safe to answer
        result = await analysis_service.answer_question(
            payload.repo_id,
            payload.question,
            db
        )
        
        return AskQuestionResponse(
            repo_id=result['repo_id'],
            question=result['question'],
            answer=result['answer'],
            created_at=result['created_at']
        )
        
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error("Failed to answer question", error=str(e))
        raise HTTPException(
            status_code=500,
            detail="Failed to answer question"
        )


@router.get("/health")
async def health_check():
    """Health check endpoint with system info."""
    return {
        "status": "healthy",
        "service": "repo-analyzer-final",
        "architecture": "production",
        "features": {
            "single_gemini_call": True,
            "split_table_storage": True,
            "status_based_async": True,
            "proper_persistence": True,
            "idempotent_qa": True,
            "websocket_support": True,
            "code_quality_analysis": True,
            "comparative_analysis": True,
            "rate_limiting": True,
            "caching": True
        }
    }


# Pydantic models for new endpoints
class CompareRequest(BaseModel):
    """Request model for repository comparison."""
    repo_ids: List[str]
    comparison_type: str = "tech_stack"  # tech_stack, architecture, complexity


@router.post("/compare", dependencies=[Depends(require_api_key)])
@limiter.limit("5/minute")
async def compare_repositories(
    request: Request,
    compare_request: CompareRequest,
    db: AsyncSession = Depends(get_db)
):
    """
    Compare multiple repositories.
    
    Supports comparison types:
    - tech_stack: Compare technologies used
    - architecture: Compare architectural patterns
    - complexity: Compare complexity metrics
    """
    try:
        result = await comparative_service.compare_repositories(
            compare_request.repo_ids,
            db,
            compare_request.comparison_type
        )
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error("Comparison failed", error=str(e))
        raise HTTPException(
            status_code=500,
            detail="Comparison failed"
        )


@router.get("/code-quality/{repo_id}", dependencies=[Depends(require_api_key)])
async def get_code_quality(
    repo_id: str,
    db: AsyncSession = Depends(get_db)
):
    """
    Get code quality metrics for a repository.
    
    Returns scores for:
    - Documentation quality
    - Test coverage estimate
    - Code organization
    - Dependency health
    """
    try:
        # Get repository data
        from sqlalchemy import select
        from app.models.schemas import Repository, TechStack
        
        repo_result = await db.execute(
            select(Repository).where(Repository.id == repo_id)
        )
        repo = repo_result.scalar_one_or_none()
        
        if not repo:
            raise HTTPException(status_code=404, detail="Repository not found")
        
        # Get tech stack
        tech_result = await db.execute(
            select(TechStack).where(TechStack.repo_id == repo_id)
        )
        tech_stack = [
            {"name": t.name, "category": t.category}
            for t in tech_result.scalars()
        ]
        
        # Analyze code quality
        # Note: This is a simplified version. In production, you'd fetch actual file data
        quality_metrics = await code_quality_analyzer.analyze(
            files=[],  # Would need to fetch from analysis
            readme=None,  # Would fetch from GitHub
            tech_stack=tech_stack
        )
        
        return {
            "repo_id": repo_id,
            "repo_name": f"{repo.owner}/{repo.name}",
            "metrics": quality_metrics
        }
    
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Failed to analyze code quality", error=str(e))
        raise HTTPException(
            status_code=500,
            detail="Failed to analyze code quality"
        )