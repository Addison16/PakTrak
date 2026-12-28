FROM python:3.13-slim-bookworm@sha256:f0fa218d5b06f9b9235024fa061cde2cb141f726de52134471053d2d9b5324a3 AS toolchain
COPY --from=ghcr.io/astral-sh/uv:0.12.16@sha256:adc68cd785ca65ea25c0611043b0a00b4ea3a22e1b54102fc084406d888082ee /uv /uvx /usr/local/bin/
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

FROM toolchain AS runtime
LABEL org.opencontainers.image.description="PakTrak server for MTG, Pokémon TCG and Yu-Gi-Oh! card recognition, pricing and collection management."
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr=5.3.0-2 tesseract-ocr-eng=1:4.1.0-2 \
    && rm -rf /var/lib/apt/lists/*
ENV OMP_THREAD_LIMIT=1
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
ENV PATH="/app/.venv/bin:$PATH" PYTHONPATH="/app/services/backend"
# Fail the build if the advertised native photo decoders/color support are absent.
RUN python -c "from PIL import features; from pi_heif import libheif_info; assert all(features.check(f) for f in ('avif', 'webp', 'libtiff', 'littlecms2')); assert 'libde265' in libheif_info()['decoders']"
COPY services/backend services/backend
COPY migrations migrations
COPY alembic.ini ./
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.md /usr/share/doc/paktrak/
COPY docs/DEPENDENCIES.md /usr/share/doc/paktrak/DEPENDENCIES.md
RUN groupadd -g 10001 scanner && useradd -u 10001 -g scanner -m scanner
USER scanner
# Check source access as the runtime user before replacing a running installation.
RUN python -c "from scanner import bootstrap; from pathlib import Path; [path.read_bytes() for path in Path('migrations').rglob('*.py')]"
CMD ["uvicorn", "scanner.api:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM runtime AS test
USER root
RUN uv sync --frozen
COPY tests tests
COPY scripts/setup.py scripts/setup.py
COPY scripts/release.py scripts/release.py
USER scanner
ENV PYTEST_ADDOPTS="-p no:cacheprovider"
CMD ["pytest", "-q"]
