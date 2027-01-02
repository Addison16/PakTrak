"""Keep temporary price checks separate from collection and deck scans."""

import sqlalchemy as sa
from alembic import op

revision = "6f2031edbc84"
down_revision = "a73bc02f81d6"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "scans", sa.Column("price_only", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    op.create_check_constraint(
        "scan_price_only_destination",
        "scans",
        "NOT price_only OR (NOT add_to_collection AND target_deck_id IS NULL)",
    )


def downgrade():
    # Older versions interpret every non-collection photo as a saved deck batch.
    op.execute("UPDATE scans SET deleted_at = now() WHERE price_only AND deleted_at IS NULL")
    op.drop_constraint("scan_price_only_destination", "scans", type_="check")
    op.drop_column("scans", "price_only")
