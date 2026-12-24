"""Keep each printing's alternate names in a small column, and index lowercase names.

Adding the column rewrites the card catalog once, so this step can take a minute
or two on a slow disk. Collections, decks and scans are not touched.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "c6e1a8d35f27"
down_revision = "b9d12f340acd"
branch_labels = None
depends_on = None

ALIAS_NAMES = (
    "lower(("
    "jsonb_path_query_array(source_json, '$.printed_name'::jsonpath)"
    " || jsonb_path_query_array(source_json, '$.flavor_name'::jsonpath)"
    " || jsonb_path_query_array(source_json, '$.card_faces[*].name'::jsonpath)"
    " || jsonb_path_query_array(source_json, '$.card_faces[*].printed_name'::jsonpath)"
    " || jsonb_path_query_array(source_json, '$.card_faces[*].flavor_name'::jsonpath)"
    ")::text)::jsonb"
)


def upgrade():
    op.add_column(
        "card_printings",
        sa.Column(
            "alias_names",
            postgresql.JSONB(),
            sa.Computed(ALIAS_NAMES, persisted=True),
            nullable=False,
        ),
    )
    op.create_index("printing_lower_name", "card_printings", [sa.text("lower(name)")])


def downgrade():
    op.drop_index("printing_lower_name", table_name="card_printings")
    op.drop_column("card_printings", "alias_names")
