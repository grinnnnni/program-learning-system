from fastapi import APIRouter, HTTPException

from ..schemas import UserCreate
from ..services.user_service import user_service

router = APIRouter(prefix="/users")


@router.post("")
def create_user(body: UserCreate):
    try:
        return user_service.create(body)
    except ValueError as e:
        raise HTTPException(409, str(e)) from e


@router.get("/{user_id}")
def get_user(user_id: int):
    user = user_service.get(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="no user")
    return user
