from logging.config import fileConfig

from alembic import context

from server import models  # noqa: F401  (registers the tables)
from server.db import Base, get_engine

if context.config.config_file_name:
    fileConfig(context.config.config_file_name)

target_metadata = Base.metadata


def run_migrations_online() -> None:
    engine = get_engine()  # reads DATABASE_URL from the environment / .env
    with engine.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=connection.dialect.name == "sqlite",
        )
        with context.begin_transaction():
            context.run_migrations()


run_migrations_online()
