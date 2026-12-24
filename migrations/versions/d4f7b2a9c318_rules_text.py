"""Keep each printing's rules text in a small lowercase column for faster searches.

Searching the collection for words like "dragon" read every card's whole catalog
record to find its rules text. Adding the column rewrites the card catalog once, so
this step can take a minute or two on a slow disk. Collections, decks and scans are
not touched.
"""

import sqlalchemy as sa
from alembic import op

revision = "d4f7b2a9c318"
down_revision = "c6e1a8d35f27"
branch_labels = None
depends_on = None

RULES_TEXT = (
    "lower(coalesce(source_json ->> 'oracle_text', '') || chr(10) || "
    "jsonb_path_query_array(source_json, '$.card_faces[*].oracle_text'::jsonpath)::text)"
)


def upgrade():
    op.add_column(
        "card_printings",
        sa.Column("rules_text", sa.Text(), sa.Computed(RULES_TEXT, persisted=True), nullable=False),
    )


def downgrade():
    op.drop_column("card_printings", "rules_text")
