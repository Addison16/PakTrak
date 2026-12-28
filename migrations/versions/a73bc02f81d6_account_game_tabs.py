"""Keep explicitly enabled and scanned game tabs private to the collector."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "a73bc02f81d6"
down_revision = "e52a9d74f103"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "users", sa.Column("collection_games", JSONB(), server_default="[]", nullable=False)
    )
    op.execute("""
        UPDATE users SET collection_games = seen.games
        FROM (
            SELECT owner_id, jsonb_agg(DISTINCT game ORDER BY game) AS games
            FROM scans
            WHERE accepted_at IS NOT NULL AND deleted_at IS NULL AND add_to_collection
            GROUP BY owner_id
        ) AS seen WHERE seen.owner_id = users.id
    """)


def downgrade():
    op.drop_column("users", "collection_games")
