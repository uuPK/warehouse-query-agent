from fastapi import APIRouter
from sqlalchemy import text

from app.api.evaluation_routes import router as evaluation_router
from app.api.metadata_routes import router as metadata_router
from app.api.run_routes import router as run_router
from app.core.config import get_settings
from app.db.session import engine
from app.schemas.query import QueryRequest, QueryResponse
from app.services.llm_service import LLMService
from app.services.query_service import QueryService

router = APIRouter()
router.include_router(run_router)
router.include_router(evaluation_router)
router.include_router(metadata_router)


@router.get("/health")
def health() -> dict[str, str | None]:
    settings = get_settings()
    as_of_time: str | None = None
    try:
        with engine.connect() as connection:
            row = connection.execute(
                text("SELECT to_char(as_of_time, 'YYYY-MM-DD HH24:MI') AS t FROM mart.demo_clock")
            ).mappings().first()
            if row and row["t"]:
                as_of_time = str(row["t"])
    except Exception:
        as_of_time = None
    return {
        "status": "ok",
        "app": settings.app_name,
        "environment": settings.environment,
        "as_of_time": as_of_time,
    }


@router.get("/llm/status")
def llm_status() -> dict[str, str | bool | int]:
    return LLMService().status()


@router.post("/chat/query", response_model=QueryResponse)
async def query(request: QueryRequest) -> QueryResponse:
    service = QueryService()
    return await service.run(request)
