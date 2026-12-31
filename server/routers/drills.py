import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import current_user
from ..models import Drill, User
from ..schemas import DrillIn, DrillOut, DrillSummary
from ..security import ratelimit

router = APIRouter(prefix="/api/drills", tags=["drills"])
MAX_PER_USER = 300


def _own(db: Session, user: User, drill_id: uuid.UUID) -> Drill:
    drill = db.get(Drill, drill_id)
    if not drill or drill.owner_id != user.id:  # same answer, so ids of other people leak nothing
        raise HTTPException(404, "Exercício não encontrado.")
    return drill


def _out(d: Drill) -> DrillOut:
    return DrillOut(**d.data, id=d.id, updated_at=d.updated_at)


@router.get("", response_model=list[DrillSummary])
def list_drills(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Drill).where(Drill.owner_id == user.id).order_by(Drill.updated_at.desc()))
    return [_out(d).model_dump() for d in rows]


@router.post("", response_model=DrillOut, status_code=201)
def create_drill(body: DrillIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ratelimit.hit(db, "drill-write", str(user.id), 60, 60)
    if db.scalar(select(func.count()).select_from(Drill).where(Drill.owner_id == user.id)) >= MAX_PER_USER:
        raise HTTPException(409, f"Limite de {MAX_PER_USER} exercícios. Exclua algum para criar outro.")
    drill = Drill(owner_id=user.id, data=body.model_dump())
    db.add(drill)
    db.commit()
    return _out(drill)


@router.get("/{drill_id}", response_model=DrillOut)
def get_drill(drill_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return _out(_own(db, user, drill_id))


@router.put("/{drill_id}", response_model=DrillOut)
def update_drill(drill_id: uuid.UUID, body: DrillIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    ratelimit.hit(db, "drill-write", str(user.id), 60, 60)
    drill = _own(db, user, drill_id)
    drill.data = body.model_dump()
    db.commit()
    return _out(drill)


@router.delete("/{drill_id}", status_code=204)
def delete_drill(drill_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(_own(db, user, drill_id))
    db.commit()
