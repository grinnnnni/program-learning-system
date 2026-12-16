from fastapi import FastAPI

from .routers import orders, users

app = FastAPI()
app.include_router(users.router, prefix="/api")
app.include_router(orders.router, prefix="/api")


@app.get("/health")
def health():
    return {"status": "ok"}
