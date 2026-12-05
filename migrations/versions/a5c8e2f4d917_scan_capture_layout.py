"""How a scan photo was laid out: continuous camera scanning sends card sheets."""

import sqlalchemy as sa
from alembic import op

revision = "a5c8e2f4d917"
down_revision = "e4b7c1d9a236"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("scans", sa.Column("capture_layout", sa.String(32)))
    op.create_check_constraint(
        "scan_capture_layout_valid",
        "scans",
        "capture_layout IS NULL OR capture_layout IN ('card-sheet-v1')",
    )


def downgrade():
    op.drop_constraint("scan_capture_layout_valid", "scans", type_="check")
    op.drop_column("scans", "capture_layout")
