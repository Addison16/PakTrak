"""Keep existing Magic identities and remember the game and continuous guide per scan."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "e52a9d74f103"
down_revision = "d4f7b2a9c318"
branch_labels = None
depends_on = None


def upgrade():
    for table in ("card_printings", "catalog_snapshots", "scans"):
        op.add_column(table, sa.Column("game", sa.String(16), server_default="mtg", nullable=False))
    op.create_index("ix_card_printings_game", "card_printings", ["game"])
    op.add_column("scans", sa.Column("sheet_cards", sa.Integer()))
    op.add_column(
        "data_feeds", sa.Column("enabled", sa.Boolean(), server_default="true", nullable=False)
    )
    op.add_column("data_feeds", sa.Column("checkpoint", JSONB()))


def downgrade():
    # An older worker would mistake non-Magic catalog entries for Magic cards.
    for table in ("card_printings", "catalog_snapshots", "scans"):
        if op.get_bind().scalar(
            sa.text(f"SELECT EXISTS (SELECT FROM {table} WHERE game <> 'mtg')")
        ):
            raise RuntimeError("Restore the pre-upgrade backup to keep non-Magic data isolated.")
    op.drop_column("data_feeds", "checkpoint")
    op.drop_column("data_feeds", "enabled")
    op.drop_column("scans", "sheet_cards")
    op.drop_index("ix_card_printings_game", table_name="card_printings")
    for table in ("card_printings", "catalog_snapshots", "scans"):
        op.drop_column(table, "game")
