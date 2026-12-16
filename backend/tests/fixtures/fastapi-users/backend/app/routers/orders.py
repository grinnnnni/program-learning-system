from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Order, OrderItem

router = APIRouter(prefix="/orders")


@router.get("")
def list_orders(db: Session = Depends(get_db)):
    return db.scalars(select(Order).order_by(Order.id)).all()


@router.post("")
def create_order(title: str, db: Session = Depends(get_db)):
    order = Order(title=title)
    db.add(order)
    db.commit()
    return order


@router.delete("/{order_id}")
def delete_order(order_id: int, db: Session = Depends(get_db)):
    found = db.query(Order).filter(Order.id == order_id).first()
    if found is None:
        raise HTTPException(404, "no order")
    db.query(OrderItem).filter(OrderItem.order_id == order_id).delete()
    db.delete(found)
    db.commit()
    return {"ok": True}


@router.get("/stats")
def order_stats(db: Session = Depends(get_db)):
    sql = "SELECT o.id, count(*) FROM orders o JOIN order_items i ON i.order_id = o.id GROUP BY o.id"
    return db.execute(text(sql)).all()
