"""Price validation and provider backoff shared by the catalog importers."""

from decimal import Decimal, InvalidOperation

from scanner.models import now


class FeedError(Exception):
    def __init__(self, message, retry_seconds=3600):
        super().__init__(message)
        self.retry_seconds = retry_seconds


def check_response(response):
    if response.status_code in {429, 503}:
        retry = response.headers.get("Retry-After", "3600")
        try:
            seconds = int(retry)
        except ValueError:
            from email.utils import parsedate_to_datetime

            try:
                seconds = int((parsedate_to_datetime(retry) - now()).total_seconds())
            except (TypeError, ValueError, OverflowError):
                seconds = 3600
        raise FeedError(
            "Provider asked us to wait. The saved prices remain available.", max(60, seconds)
        )
    response.raise_for_status()


def amount(value, cents=False):
    if value is None or isinstance(value, bool):
        return None
    try:
        price = Decimal(str(value)) / (100 if cents else 1)
        return (
            price.quantize(Decimal("0.0001"))
            if price.is_finite() and 0 < price < 1_000_000_000
            else None
        )
    except InvalidOperation:
        return None
