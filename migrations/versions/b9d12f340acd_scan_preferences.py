"""Optional scan defaults and physical positions of collection lots."""

import sqlalchemy as sa
from alembic import op

revision = "b9d12f340acd"
down_revision = "a5c8e2f4d917"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("scans", sa.Column("scan_binder", sa.String(255)))
    op.add_column("scans", sa.Column("copy_limit", sa.Integer()))
    op.add_column("inventory_lots", sa.Column("binder_page", sa.Integer()))
    op.add_column("inventory_lots", sa.Column("binder_pocket", sa.Integer()))


def downgrade():
    op.drop_column("inventory_lots", "binder_pocket")
    op.drop_column("inventory_lots", "binder_page")
    op.drop_column("scans", "copy_limit")
    op.drop_column("scans", "scan_binder")
