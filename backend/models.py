from datetime import date, datetime, timezone
from hashlib import sha256
from unicodedata import normalize

from sqlalchemy import Date, DateTime, ForeignKey, Index, Integer, String, inspect, select
from sqlalchemy.orm import Mapped, mapped_column

from database import Base


def identity(company: str, role: str, location: str) -> str:
    parts = [" ".join(normalize("NFKC", s).casefold().split())
             for s in (company, role, location)]
    return sha256("\0".join(parts).encode()).hexdigest()


class Application(Base):
    __tablename__ = "applications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"))
    company: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(160))
    location: Mapped[str] = mapped_column(String(120), default="Not specified")
    status: Mapped[str] = mapped_column(String(50), default="Applied")
    date_added: Mapped[date] = mapped_column(Date, default=date.today)
    deadline: Mapped[date | None] = mapped_column(Date)
    source_url: Mapped[str | None] = mapped_column(String(2048))
    identity_key: Mapped[str | None] = mapped_column(String(64))


job_index = Index("uq_account_job", Application.user_id, Application.identity_key, unique=True)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=True
    )
    email: Mapped[str] = mapped_column(
        String(255), unique=True, index=True, nullable=False
    )
    hashed_password: Mapped[str] = mapped_column(
        String(255), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


def initialize_database(engine):
    """Upgrade the original four-stage schema without deleting existing rows."""
    table = Application.__table__
    with engine.begin() as conn:
        if conn.dialect.name == "postgresql":
            conn.exec_driver_sql("SELECT pg_advisory_xact_lock(73620521)")
        Base.metadata.create_all(bind=conn)
        columns = {c["name"] for c in inspect(conn).get_columns("applications")}
        for name, sql_type in (("deadline", "DATE"), ("source_url", "VARCHAR(2048)"),
                               ("identity_key", "VARCHAR(64)")):
            if name not in columns:
                conn.exec_driver_sql(f"ALTER TABLE applications ADD COLUMN {name} {sql_type}")

        # When previous versions allowed duplicates, index one representative
        # and keep the extra records editable until the owner resolves them.
        pending = conn.execute(select(table).where(
            table.c.identity_key.is_(None), table.c.user_id.is_not(None)
        ).order_by(table.c.id)).all()
        for row in pending:
            key = identity(row.company, row.role, row.location)
            exists = conn.scalar(select(table.c.id).where(
                table.c.user_id == row.user_id, table.c.identity_key == key
            ))
            if exists is None:
                conn.execute(table.update().where(table.c.id == row.id).values(identity_key=key))
        job_index.create(bind=conn, checkfirst=True)
